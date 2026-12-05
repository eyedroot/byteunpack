import { describe, expect, it } from "vitest";
import { parseDiffLines } from "./inline-diff";

describe("unified diff line positions", () => {
  it("maps unchanged, removed and added lines across multiple hunks", () => {
    const diff = "--- Input\n+++ Compare\n@@ -1,3 +1,4 @@\n same\n-old\n+new\n+extra\n end\n@@ -10 +11 @@\n-before\n+after\n";
    expect(parseDiffLines(diff)).toEqual({ original: [2, 10], changed: [2, 3, 11] });
  });
  it("handles empty sides, carriage returns and missing trailing newline markers", () => {
    expect(parseDiffLines("--- Input\n+++ Compare\n@@ -0,0 +1,2 @@\n+a\r\n+b\n\\ No newline at end of file\n")).toEqual({ original: [], changed: [1, 2] });
    expect(parseDiffLines("@@ -1,1 +0,0 @@\n-old\n")).toEqual({ original: [1], changed: [] });
    expect(parseDiffLines("")).toEqual({ original: [], changed: [] });
  });
});
