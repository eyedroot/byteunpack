import { invoke } from "@tauri-apps/api/core";
import { RunnerExecutionError, type RunnerDiagnostic } from "../runner-diagnostics";

type RustPreparation = { version: string | null; canInstall: boolean };
type RustArtifact = { wasm: string; version: string };
type RustWorkerResult = { output: string } | { error: string; diagnostics: RunnerDiagnostic[] };
type RustRunOptions = {
  install: boolean;
  signal?: AbortSignal;
  onStatus?: (status: "installing" | "compiling" | "running") => void;
};

const executionTimeout = 10_000;

export function checkRust(version: string): Promise<RustPreparation> {
  return invoke("rust_runner_status", { version });
}

function cancellationError(): DOMException {
  return new DOMException("Rust run canceled.", "AbortError");
}

function execute(bytes: Uint8Array<ArrayBuffer>, signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(cancellationError());
      return;
    }
    const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    function finish() {
      window.clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      worker.terminate();
    }
    function cancel() {
      finish();
      reject(cancellationError());
    }
    const timer = window.setTimeout(() => {
      finish();
      reject(new Error("Rust exceeded the 10-second execution limit."));
    }, executionTimeout);
    signal?.addEventListener("abort", cancel, { once: true });
    worker.onmessage = (event: MessageEvent<RustWorkerResult>) => {
      finish();
      if ("error" in event.data) {
        const { error, diagnostics } = event.data;
        reject(diagnostics.length ? new RunnerExecutionError(error, diagnostics) : new Error(error));
      } else {
        resolve(event.data.output);
      }
    };
    worker.onerror = (event) => {
      finish();
      reject(new Error(event.message || "The Rust worker could not start."));
    };
    try {
      worker.postMessage(bytes.buffer, [bytes.buffer]);
    } catch (error) {
      finish();
      reject(error);
    }
  });
}

export async function runRust(
  version: string,
  edition: string,
  source: string,
  { install, signal, onStatus }: RustRunOptions,
): Promise<{ output: string; version: string }> {
  if (signal?.aborted) throw cancellationError();
  const requestId = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  onStatus?.(install ? "installing" : "compiling");
  if (signal?.aborted) throw cancellationError();
  const artifact = await new Promise<RustArtifact>((resolve, reject) => {
    const cancel = () => {
      void invoke("rust_runner_cancel", { requestId }).catch(() => {});
      reject(cancellationError());
    };
    signal?.addEventListener("abort", cancel, { once: true });
    void invoke<RustArtifact>("rust_runner_compile", {
      requestId, version, edition, source, install,
    }).then(resolve, (error: unknown) => {
      if (error && typeof error === "object" && "message" in error &&
          typeof error.message === "string" && "diagnostics" in error && Array.isArray(error.diagnostics)) {
        reject(new RunnerExecutionError(error.message, error.diagnostics as RunnerDiagnostic[]));
      } else {
        reject(error);
      }
    }).finally(() => signal?.removeEventListener("abort", cancel));
  });
  if (signal?.aborted) throw cancellationError();
  onStatus?.("running");
  const binary = atob(artifact.wasm);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return { output: await execute(bytes, signal), version: artifact.version };
}
