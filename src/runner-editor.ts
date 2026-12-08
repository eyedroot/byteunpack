import { syntaxTree } from "@codemirror/language";
import { linter, lintGutter, type Diagnostic } from "@codemirror/lint";
import type { EditorState, Extension } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import type { RunnerDiagnostic } from "./runner-diagnostics";

const functionMark = Decoration.mark({ class: "cm-runner-function" });
const methodMark = Decoration.mark({ class: "cm-runner-method" });
const macroMark = Decoration.mark({ class: "cm-runner-macro" });

function runnerSymbols(view: EditorView): DecorationSet {
  const marks: { from: number; to: number; value: Decoration }[] = [];
  for (const range of view.visibleRanges) {
    syntaxTree(view.state).iterate({
      from: range.from,
      to: range.to,
      enter(node) {
        const parent = node.node.parent;
        let mark: Decoration | undefined;
        if (node.name === "Name") {
          if (parent?.name === "CallExpression" || parent?.name === "FunctionDefinition") mark = functionMark;
          if (parent?.name === "MethodDeclaration" ||
            (parent?.name === "MemberExpression" && parent.parent?.name === "CallExpression") ||
            (parent?.name === "ClassMemberName" && parent.parent?.parent?.name === "CallExpression")) mark = methodMark;
        } else if (node.name === "BoundIdentifier" && parent?.name === "FunctionItem") {
          mark = parent.parent?.name === "DeclarationList" &&
            ["ImplItem", "TraitItem"].includes(parent.parent.parent?.name ?? "") ? methodMark : functionMark;
        } else if (node.name === "Identifier" && parent?.name === "CallExpression" && parent.firstChild?.from === node.from) {
          mark = functionMark;
        } else if (node.name === "Identifier" && parent?.name === "ScopedIdentifier" && parent.parent?.name === "CallExpression") {
          mark = functionMark;
        } else if (node.name === "Identifier" && parent?.name === "MacroInvocation") {
          mark = macroMark;
        } else if (node.name === "FieldIdentifier" && parent?.name === "FieldExpression" && parent.parent?.name === "CallExpression") {
          mark = methodMark;
        }
        if (mark && node.to > node.from) marks.push({ from: node.from, to: node.to, value: mark });
      },
    });
  }
  return Decoration.set(marks, true);
}

const symbolColors = ViewPlugin.fromClass(class {
  decorations: DecorationSet;
  constructor(view: EditorView) { this.decorations = runnerSymbols(view); }
  update(update: ViewUpdate) {
    if (update.docChanged || update.viewportChanged || syntaxTree(update.startState) !== syntaxTree(update.state)) {
      this.decorations = runnerSymbols(update.view);
    }
  }
}, { decorations: (plugin) => plugin.decorations });

const runnerStyles = EditorView.theme({
  ".cm-runner-function, .cm-runner-function *": { color: "var(--code-key)" },
  ".cm-runner-method, .cm-runner-method *": { color: "var(--code-keyword)" },
  ".cm-runner-macro, .cm-runner-macro *": { color: "var(--code-number)" },
  ".cm-lintRange-error": { textDecorationColor: "var(--error)" },
  ".cm-tooltip-lint": { backgroundColor: "var(--surface)", color: "var(--text)", borderColor: "var(--line)" },
});

export const runnerEditorExtensions: Extension = [symbolColors, linter(null), lintGutter(), runnerStyles];

function columnOffset(text: string, column: number): number {
  return Array.from(text).slice(0, Math.max(0, column - 1)).join("").length;
}

export function editorDiagnostics(state: EditorState, diagnostics: readonly RunnerDiagnostic[]): Diagnostic[] {
  return diagnostics.flatMap((diagnostic) => {
    if (!Number.isInteger(diagnostic.line) || diagnostic.line < 1 || diagnostic.line > state.doc.lines) return [];
    const line = state.doc.line(diagnostic.line);
    const endLineNumber = diagnostic.endLine ?? diagnostic.line;
    if (!Number.isInteger(endLineNumber) || endLineNumber < diagnostic.line || endLineNumber > state.doc.lines) return [];
    const endLine = state.doc.line(endLineNumber);
    const contentStart = line.text.search(/\S/);
    let from = diagnostic.column === undefined
      ? line.from + (contentStart < 0 ? 0 : contentStart)
      : line.from + columnOffset(line.text, diagnostic.column);
    let to = diagnostic.column === undefined
      ? line.from + line.text.trimEnd().length
      : endLine.from + columnOffset(endLine.text, diagnostic.endColumn ?? diagnostic.column);
    from = Math.min(line.to, from);
    to = Math.min(endLine.to, to);
    if (to <= from) {
      if (from < line.to) to = from + (line.text.codePointAt(from - line.from)! > 0xffff ? 2 : 1);
      else if (from > line.from) {
        const before = Array.from(line.text).at(-1)!;
        from -= before.length;
        to = from + before.length;
      }
    }
    return [{ from, to: Math.max(from, to), severity: "error" as const, message: diagnostic.message }];
  });
}
