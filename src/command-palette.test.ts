import { describe, expect, it } from "vitest";
import { nextPaletteIndex } from "./command-palette";

describe("command palette navigation", () => {
  it("moves through and wraps a combined list of tools and commands", () => {
    expect(nextPaletteIndex(0, 3, "ArrowDown")).toBe(1);
    expect(nextPaletteIndex(1, 3, "ArrowDown")).toBe(2);
    expect(nextPaletteIndex(2, 3, "ArrowDown")).toBe(0);
    expect(nextPaletteIndex(0, 3, "ArrowUp")).toBe(2);
  });
  it("handles an empty or shortened result list", () => {
    expect(nextPaletteIndex(0, 0, "ArrowDown")).toBe(-1);
    expect(nextPaletteIndex(8, 2, "other")).toBe(1);
  });
});
