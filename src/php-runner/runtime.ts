import { sha256 } from "@noble/hashes/sha2.js";
import { RunnerExecutionError, type RunnerDiagnostic } from "../runner-diagnostics";

import type { PhpRunnerVersion } from "./versions";
export type { PhpRunnerVersion } from "./versions";
export type PhpRunnerStatus = "loading" | "downloading" | "running";

type RunOptions = {
  signal?: AbortSignal;
  onStatus?: (status: PhpRunnerStatus) => void;
};

type Runtime = {
  version: string;
  bundled: boolean;
  loader: string;
  wasm: string;
  size: number;
  sha256: string;
};

const MAX_WASM_BYTES = 32 * 1024 * 1024;
const DOWNLOAD_TIMEOUT = 60_000;
const EXECUTION_TIMEOUT = 10_000;
const LEGACY_RUNTIME_ORIGIN = "https://cdn.jsdelivr.net";
const databaseName = "byteunpack-php-runtimes";

function cancellationError(): DOMException {
  return new DOMException("PHP run canceled.", "AbortError");
}

function ensureActive(signal?: AbortSignal) {
  if (signal?.aborted) throw cancellationError();
}

function cacheDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("binaries");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readCache(version: PhpRunnerVersion): Promise<ArrayBuffer | undefined> {
  const database = await cacheDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = database.transaction("binaries", "readonly").objectStore("binaries").get(version);
      request.onsuccess = () => resolve(request.result instanceof ArrayBuffer ? request.result : undefined);
      request.onerror = () => reject(request.error);
    });
  } finally {
    database.close();
  }
}

async function writeCache(version: PhpRunnerVersion, bytes: ArrayBuffer): Promise<void> {
  const database = await cacheDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction("binaries", "readwrite");
      transaction.objectStore("binaries").put(bytes, version);
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

async function matchesRuntime(bytes: ArrayBuffer | undefined, runtime: Runtime): Promise<boolean> {
  if (bytes?.byteLength !== runtime.size) return false;
  const hash = globalThis.crypto?.subtle
    ? new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))
    : sha256(new Uint8Array(bytes));
  return Array.from(hash, (value) =>
    value.toString(16).padStart(2, "0")).join("") === runtime.sha256;
}

async function download(url: URL, runtime: Runtime, signal?: AbortSignal): Promise<ArrayBuffer> {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const timer = window.setTimeout(cancel, DOWNLOAD_TIMEOUT);
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    ensureActive(signal);
    const response = await fetch(url.href, {
      signal: controller.signal,
      credentials: "omit",
      redirect: "error",
    });
    if (!response.ok || !response.body) {
      throw new Error(`PHP runtime download failed (HTTP ${response.status}).`);
    }
    const result = new Uint8Array(runtime.size);
    const reader = response.body.getReader();
    let received = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (received + value.length > result.length) {
          await reader.cancel();
          throw new Error("PHP runtime binary exceeded the expected size.");
        }
        result.set(value, received);
        received += value.length;
      }
    } finally {
      reader.releaseLock();
    }
    if (received !== result.length || !(await matchesRuntime(result.buffer, runtime))) {
      throw new Error("PHP runtime binary failed its integrity check.");
    }
    return result.buffer;
  } catch (error) {
    ensureActive(signal);
    if (controller.signal.aborted) throw new Error("PHP runtime download timed out.");
    throw error;
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}

function execute(loader: string, bytes: ArrayBuffer, input: string, signal?: AbortSignal) {
  return new Promise<string>((resolve, reject) => {
    ensureActive(signal);
    const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    const finish = () => {
      window.clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      worker.terminate();
    };
    const cancel = () => {
      finish();
      reject(cancellationError());
    };
    const timer = window.setTimeout(() => {
      finish();
      reject(new Error("PHP exceeded the 10-second execution limit."));
    }, EXECUTION_TIMEOUT);
    signal?.addEventListener("abort", cancel, { once: true });
    worker.onmessage = (event: MessageEvent<{ output?: string; error?: string; diagnostics?: RunnerDiagnostic[] }>) => {
      finish();
      if (event.data.error) reject(new RunnerExecutionError(event.data.error, event.data.diagnostics ?? []));
      else resolve(event.data.output ?? "");
    };
    worker.onerror = (event) => {
      finish();
      reject(new Error(event.message || "The PHP worker could not start."));
    };
    worker.postMessage({ loader, bytes, input }, [bytes]);
  });
}

export async function runPhp(
  version: PhpRunnerVersion,
  input: string,
  { signal, onStatus }: RunOptions = {},
): Promise<string> {
  ensureActive(signal);
  onStatus?.("loading");
  const manifestUrl = new URL("./php-runtimes/manifest.json", window.location.href);
  const response = await fetch(manifestUrl.href, { signal });
  if (!response.ok) throw new Error("The bundled PHP runtime index is unavailable.");
  const runtime = ((await response.json()) as Partial<Record<PhpRunnerVersion, Runtime>>)[version];
  if (!runtime || !Number.isSafeInteger(runtime.size) || runtime.size <= 0 ||
      runtime.size > MAX_WASM_BYTES || !/^[a-f0-9]{64}$/.test(runtime.sha256)) {
    throw new Error(`PHP ${version} is unavailable in this build.`);
  }
  const loader = new URL(runtime.loader, manifestUrl);
  if (!loader.href.startsWith(new URL(".", manifestUrl).href)) {
    throw new Error("Unexpected PHP loader location.");
  }
  const wasmUrl = new URL(runtime.wasm, manifestUrl);

  let bytes: ArrayBuffer;
  if (runtime.bundled) {
    if (!wasmUrl.href.startsWith(new URL(".", manifestUrl).href)) {
      throw new Error("Unexpected bundled PHP runtime location.");
    }
    bytes = await download(wasmUrl, runtime, signal);
  } else {
    if (wasmUrl.origin !== LEGACY_RUNTIME_ORIGIN) {
      throw new Error("Unexpected PHP runtime download origin.");
    }
    const cached = await readCache(version);
    if (cached && await matchesRuntime(cached, runtime)) {
      bytes = cached;
    } else {
      ensureActive(signal);
      onStatus?.("downloading");
      bytes = await download(wasmUrl, runtime, signal);
      ensureActive(signal);
      await writeCache(version, bytes);
    }
  }
  ensureActive(signal);
  onStatus?.("running");
  return execute(loader.href, bytes, input, signal);
}
