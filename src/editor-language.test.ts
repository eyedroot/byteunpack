import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import { classHighlighter, highlightTree } from "@lezer/highlight";
import { editorLanguage } from "./editor-language";

function highlighted(tool: string, mode: string, source: "input" | "output", text: string) {
  const state = EditorState.create({
    doc: text,
    extensions: editorLanguage(tool, mode, source),
  });
  const tree = ensureSyntaxTree(state, text.length, 1000);
  const tokens: { text: string; classes: string }[] = [];
  if (tree) {
    highlightTree(tree, classHighlighter, (from, to, classes) => {
      tokens.push({ text: text.slice(from, to), classes });
    });
  }
  return tokens;
}

describe("editor syntax highlighting", () => {
  it.each(["generic", "mysql", "mariadb", "postgres", "plsql"])(
    "highlights SQL keywords and literals in both panes with %s dialect",
    (mode) => {
      for (const source of ["input", "output"] as const) {
        const tokens = highlighted("sql-format", mode, source, "SELECT 'hello' FROM events");
        expect(tokens.some((token) => token.text === "SELECT" && token.classes.includes("keyword"))).toBe(true);
        expect(tokens.some((token) => token.text === "'hello'" && token.classes.includes("string"))).toBe(true);
      }
    },
  );

  it.each([
    ["html-format", "format", "input", '<p class="a">Hi</p>', "p"],
    ["css-format", "format", "input", "body { color: red; }", "color"],
    ["js-format", "format", "input", "const name = 'test';", "const"],
    ["less-format", "format", "output", "@color: red;", "@color"],
    ["scss-format", "format", "output", "$color: red;", "$color"],
    ["xml-format", "format", "input", "<root>text</root>", "root"],
    ["erb-format", "format", "input", "<p><%= true %></p>", "true"],
    ["yaml-json", "format", "input", "name: value", "name"],
    ["yaml-json", "format", "output", '{"name":"value"}', '"name"'],
    ["json-yaml", "", "output", "name: value", "name"],
    ["json-php", "", "output", "['name' => true]", "true"],
    ["html-preview", "", "input", "<h1>Hello</h1>", "h1"],
    ["html-preview", "", "output", "<h1>Hello</h1>", "h1"],
    ["markdown-preview", "", "output", "<h1>Hello</h1>", "h1"],
    ["svg-css", "url", "output", 'background-image: url("data:image/svg+xml,test");', "background-image"],
    ["markdown-preview", "", "input", "# Heading", "#"],
    ["curl-code", "python", "output", "import requests", "import"],
    ["json-code", "rust", "output", "struct Item {}", "struct"],
    ["regex", "find", "output", '[{"text":"x"}]', '"text"'],
  ] as const)("highlights %s %s %s", (tool, mode, source, text, expected) => {
    expect(highlighted(tool, mode, source, text).some((token) => token.text.includes(expected))).toBe(true);
  });

  it("does not parse plain text and text-only results as code", () => {
    expect(highlighted("regex", "replace", "output", "true")).toEqual([]);
    expect(highlighted("json", "validate", "output", "Valid JSON")).toEqual([]);
    expect(highlighted("lines", "sort", "input", "SELECT true")).toEqual([]);
  });
});
