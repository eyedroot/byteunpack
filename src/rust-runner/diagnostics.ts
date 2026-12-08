import type { RunnerDiagnostic } from "../runner-diagnostics";

export function rustPanicDiagnostic(stderr: string): RunnerDiagnostic | undefined {
  const panic = /^thread '[^\r\n]*?'(?: \(\d+\))? panicked at main\.rs:(\d+):\d+:\r?\n([^\r\n]*)/m.exec(stderr);
  if (!panic) return undefined;
  const line = Number(panic[1]);
  if (!Number.isSafeInteger(line) || line < 1) return undefined;
  const detail = panic[2].trim();
  return { line, message: detail ? `Rust panic: ${detail}` : "Rust panic" };
}
