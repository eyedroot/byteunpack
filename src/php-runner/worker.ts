import { PHP, loadPHPRuntime } from "@php-wasm/universal";
import { phpFailure } from "./diagnostics";

const MAX_STREAM_BYTES = 1024 * 1024;

async function readLimited(stream: ReadableStream<Uint8Array>): Promise<string> {
  const decoder = new TextDecoder();
  const reader = stream.getReader();
  let output = "";
  let consumed = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return output + decoder.decode();
      consumed += value.length;
      if (consumed > MAX_STREAM_BYTES) throw new Error("PHP output exceeded the 1 MiB stream limit.");
      output += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

self.onmessage = async (event: MessageEvent<{ loader: string; bytes: ArrayBuffer; input: string }>) => {
  try {
    const { loader, bytes, input } = event.data;
    const module = await import(/* @vite-ignore */ loader) as Parameters<typeof loadPHPRuntime>[0];
    const php = new PHP(await loadPHPRuntime(module, { wasmBinary: new Uint8Array(bytes) }));
    // Runtime downloads happen outside this worker. PHP code runs without network APIs.
    self.fetch = () => Promise.reject(new Error("Network access is disabled in PHP Runner."));
    Object.defineProperty(self, "WebSocket", { value: undefined });
    Object.defineProperty(self, "XMLHttpRequest", { value: undefined });
    const prependedOpeningTag = !input.trimStart().startsWith("<");
    const code = prependedOpeningTag ? `<?php\n${input}` : input;
    const response = await php.runStream({ code });
    const [stdout, stderr, exitCode] = await Promise.all([
      readLimited(response.stdout),
      readLimited(response.stderr),
      response.exitCode,
    ]);
    const output = [stdout, stderr].filter(Boolean).join(stdout.endsWith("\n") ? "" : "\n");
    if (exitCode !== 0) {
      const failure = phpFailure(stdout, stderr, exitCode, prependedOpeningTag);
      self.postMessage({ error: failure.message, diagnostics: failure.diagnostics });
      return;
    }
    self.postMessage({ output });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
