import { describe, expect, it } from "vitest";
import { suggestedTools, tools } from "./tools";
import { secondaryInput } from "./tool-options";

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

describe("tool catalog", () => {
  it("has 54 unique entries with at least one operation each", () => {
    expect(new Set(tools.map((tool) => tool.id)).size).toBe(54);
    expect(tools).toHaveLength(54);
    expect(tools.every((tool) => tool.modes.length > 0)).toBe(true);
  });

  it("places Rust Runner after PHP Runner with Stable selected by default", () => {
    const phpIndex = tools.findIndex(({ id }) => id === "php-runner");
    expect(tools[phpIndex + 1]).toMatchObject({
      id: "rust-runner", group: "Run Code", modes: [{ value: "stable", label: "Stable" }],
    });
  });

  it("offers PHP runner versions in descending order", () => {
    expect(tools.find((tool) => tool.id === "php-runner")?.modes.map(({ value }) => value))
      .toEqual(["8.6.0", "8.5", "8.4", "8.3", "8.2", "8.1", "8.0", "7.4"]);
  });

  it("assigns a distinct icon to every tool", () => {
    expect(new Set(tools.map((tool) => tool.icon)).size).toBe(tools.length);
  });

  it("serializes options with the types the Rust tools expect", () => {
    expect(JSON.parse(secondaryInput("json-csv", "", {}, "")!)).toEqual({
      delimiter: ",",
      header: true,
      flatten: false,
    });
    expect(JSON.parse(secondaryInput("string-inspect", "", {}, "")!)).toEqual({
      filter: "",
      case_sensitive: false,
    });
    expect(
      secondaryInput("jwt", "inspect", { key: "test" }, ""),
    ).toBeUndefined();
    expect(secondaryInput("diff", "", { key: "test" }, "after")).toBe("after");
  });
});
