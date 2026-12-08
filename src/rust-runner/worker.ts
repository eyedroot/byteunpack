import { ConsoleStdout, File, OpenFile, WASI } from "@bjorn3/browser_wasi_shim";
import { rustPanicDiagnostic } from "./diagnostics";

const maxOutputBytes = 1024 * 1024;

self.onmessage = async (event: MessageEvent<ArrayBuffer>) => {
  const buffer = new Uint8Array(maxOutputBytes);
  const stderrDecoder = new TextDecoder();
  let stderr = "";
  let outputSize = 0;
  const write = (bytes: Uint8Array) => {
    if (bytes.byteLength > buffer.byteLength - outputSize) {
      throw new Error("Rust output exceeded the 1 MiB limit.");
    }
    buffer.set(bytes, outputSize);
    outputSize += bytes.byteLength;
  };
  const output = () => new TextDecoder().decode(buffer.subarray(0, outputSize));
  try {
    const wasi = new WASI(["snippet.wasm"], [], [
      new OpenFile(new File([], { readonly: true })),
      new ConsoleStdout(write),
      new ConsoleStdout((bytes) => {
        write(bytes);
        stderr += stderrDecoder.decode(bytes, { stream: true });
      }),
    ]);
    const module = await WebAssembly.compile(event.data);
    const instance = await WebAssembly.instantiate(module, {
      wasi_snapshot_preview1: wasi.wasiImport as WebAssembly.ModuleImports,
    });
    const { memory, _start } = instance.exports;
    if (!(memory instanceof WebAssembly.Memory) || typeof _start !== "function") {
      throw new Error("The compiled Rust program is missing its WASI entry point.");
    }
    const exit = wasi.start({ exports: { memory, _start: () => _start() } });
    if (exit) throw new Error(`Rust exited with status ${exit}.`);
    self.postMessage({ output: output() });
  } catch (reason) {
    const error = reason instanceof Error ? reason.message : String(reason);
    const diagnostic = rustPanicDiagnostic(stderr + stderrDecoder.decode());
    self.postMessage({
      error: [error, output()].filter(Boolean).join("\n"),
      diagnostics: diagnostic ? [diagnostic] : [],
    });
  }
};
