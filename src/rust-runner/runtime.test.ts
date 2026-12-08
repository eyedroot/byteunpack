import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { RunnerExecutionError } from "../runner-diagnostics";
import { runRust } from "./runtime";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

describe("Rust compiler diagnostics", () => {
  beforeEach(() => vi.mocked(invoke).mockReset());

  it("preserves compiler messages and source locations", async () => {
    const diagnostics = [{ message: "mismatched types", line: 2, column: 8, endLine: 2, endColumn: 14 }];
    vi.mocked(invoke).mockRejectedValueOnce({ message: "Rust failed: mismatched types", diagnostics });

    try {
      await runRust("stable", "2024", "fn main() {}", { install: false });
      expect.fail("Compilation should fail");
    } catch (reason) {
      expect(reason).toBeInstanceOf(RunnerExecutionError);
      expect(reason).toMatchObject({ message: "Rust failed: mismatched types", diagnostics });
    }
  });

  it("preserves failures that have no compiler source location", async () => {
    vi.mocked(invoke).mockRejectedValueOnce("Rust operation timed out");
    await expect(runRust("stable", "2024", "fn main() {}", { install: false }))
      .rejects.toBe("Rust operation timed out");
  });
});
