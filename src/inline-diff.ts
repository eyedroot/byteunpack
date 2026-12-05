import { RangeSetBuilder } from "@codemirror/state";
import { Decoration, EditorView, gutter, GutterMarker } from "@codemirror/view";
import "./inline-diff.css";

export type DiffLines = { original: number[]; changed: number[] };

export function parseDiffLines(diff: string): DiffLines {
  const lines: DiffLines = { original: [], changed: [] };
  let original = 0;
  let changed = 0;
  let inHunk = false;
  for (const line of diff.split("\n")) {
    const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (header) {
      original = Number(header[1]);
      changed = Number(header[2]);
      inHunk = true;
      continue;
    }
    if (!inHunk || line.startsWith("\\")) continue;
    switch (line[0]) {
      case " ":
        original++;
        changed++;
        break;
      case "-":
        lines.original.push(original++);
        break;
      case "+":
        lines.changed.push(changed++);
        break;
    }
  }
  return lines;
}

class DiffMarker extends GutterMarker {
  constructor(private readonly kind: "removed" | "added") {
    super();
  }

  eq(other: GutterMarker) {
    return other instanceof DiffMarker && this.kind === other.kind;
  }

  toDOM() {
    const marker = document.createElement("span");
    marker.className = `diff-marker diff-marker--${this.kind}`;
    marker.textContent = this.kind === "added" ? "+" : "−";
    marker.setAttribute(
      "aria-label",
      this.kind === "added" ? "Added line" : "Removed line",
    );
    return marker;
  }
}

export function diffLineDecorations(
  lines: readonly number[],
  kind: "removed" | "added",
) {
  if (!lines.length) return [];
  const selected = new Set(lines);
  const sorted = [...selected].sort((a, b) => a - b);
  const decoration = Decoration.line({ class: `cm-diff-line cm-diff-${kind}` });
  const marker = new DiffMarker(kind);
  return [
    EditorView.decorations.compute(["doc"], (state) => {
      const builder = new RangeSetBuilder<Decoration>();
      for (const number of sorted) {
        if (number < 1 || number > state.doc.lines) continue;
        const from = state.doc.line(number).from;
        builder.add(from, from, decoration);
      }
      return builder.finish();
    }),
    gutter({
      class: "cm-diff-markers",
      lineMarker: (view, line) =>
        selected.has(view.state.doc.lineAt(line.from).number) ? marker : null,
    }),
  ];
}
