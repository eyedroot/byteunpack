import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { editorDiagnostics } from "./runner-editor";

describe("runner error positions", () => {
  it("marks the compiler-reported PHP line and ignores an invalid line", () => {
    const state = EditorState.create({ doc: '<?php\necho "hello"\n    }' });
    expect(editorDiagnostics(state, [
      { line: 3, message: "unexpected }" },
      { line: 5, message: "outside file" },
    ])).toEqual([{ from: 23, to: 24, severity: "error", message: "unexpected }" }]);
  });

  it("maps Rust Unicode scalar columns to UTF-16 offsets", () => {
    const state = EditorState.create({ doc: 'let text = "🦀";\nlet n: i32 = "한글🦀";' });
    const diagnostics = editorDiagnostics(state, [{
      line: 2, column: 14, endLine: 2, endColumn: 19, message: "mismatched types",
    }]);
    expect(state.doc.sliceString(diagnostics[0].from, diagnostics[0].to)).toBe('"한글🦀"');
  });

  it("makes zero-width Rust diagnostics visible on the reported line", () => {
    const state = EditorState.create({ doc: "let x = 1\nprintln!(\"{x}\");" });
    const result = editorDiagnostics(state, [{
      line: 1, column: 10, endColumn: 10, message: "expected semicolon",
    }]);
    expect(state.doc.sliceString(result[0].from, result[0].to)).toBe("1");
    expect(result[0].message).toBe("expected semicolon");
  });
});
