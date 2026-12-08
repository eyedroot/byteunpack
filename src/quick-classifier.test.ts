import { describe, expect, it } from "vitest";
import { detectQuickTool, quickTools } from "./quick-classifier";

describe("quick panel detection", () => {
  it.each([
    ['{"hello":"world"}', "json"],
    ["select id from events", "sql-format"],
    ["with ids as ( select id from events ) select * from ids", "sql-format"],
    ["with this note, please update the spreadsheet", null],
    ["select the item you want", null],
    ["<section><p>Hello</p></section>", "html-format"],
    ["---\nname: example", "yaml-json"],
    ["Notes\n---\nname: example", null],
    ['const name = "ByteUnpack";', "js-format"],
    ["#7a8b6c", "color"],
    ["rgb(122 139 108 / 0.5)", "color"],
    ["#1234567", null],
    ["https://example.com", "url"],
    ["https://example.com\nThis is a note", null],
    ["ordinary text", null],
    ["aGVsbG8=", null],
    ["{bad}", null],
  ])("detects %s", (input, expected) => {
    expect(detectQuickTool(input)).toBe(expected);
  });

  it("does not automatically process oversized input", () => {
    expect(detectQuickTool('{"x":"' + "a".repeat(100_001) + '"}')).toBeNull();
  });

  it("offers only modes that can run using the panel input alone", () => {
    expect(quickTools.find(({ id }) => id === "json")?.modes.map(({ value }) => value))
      .not.toContain("path");
    expect(quickTools.find(({ id }) => id === "jwt")?.modes.map(({ value }) => value))
      .toEqual(["inspect"]);
  });
});
