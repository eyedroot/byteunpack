import { describe, expect, it } from "vitest";
import { rustPanicDiagnostic } from "./diagnostics";

describe("Rust Runner WASI panic diagnostics", () => {
  it.each(["thread 'main'", "thread 'main' (1)"])("returns the original source line from %s", (thread) => {
    expect(rustPanicDiagnostic(`${thread} panicked at main.rs:2:5:\nexample failure\nnote: use a backtrace\n`))
      .toEqual({ line: 2, message: "Rust panic: example failure" });
  });

  it("leaves errors without a location in the input file in the footer", () => {
    expect(rustPanicDiagnostic("thread 'main' panicked at /rust/library/core/src/panicking.rs:3:1:\nfailed\n"))
      .toBeUndefined();
    expect(rustPanicDiagnostic("Rust exited with status 1.")).toBeUndefined();
  });
});
