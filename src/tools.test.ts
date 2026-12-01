import { describe, expect, it } from "vitest";
import { suggestedTools } from "./tools";

describe("clipboard suggestions", () => {
  it("offers relevant tools without choosing one", () => {
    expect(suggestedTools('{"a":1}')).toContain("json");
    expect(suggestedTools("https://example.com")).toContain("url");
    expect(suggestedTools("1704067200")).toContain("time");
    expect(suggestedTools("aGVsbG8=")).toContain("base64");
  });
  it("does not suggest JSON for malformed or empty input", () => {
    expect(suggestedTools("{bad}")).not.toContain("json");
    expect(suggestedTools("")).toEqual([]);
  });
});
