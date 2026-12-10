import { useState } from "react";
import { useI18n } from "./i18n";
import { ArrowDownToLine, ChevronDown, Copy } from "lucide-react";
import { EditorView } from "@codemirror/view";
import { Button } from "./design-system/components";
import type { DiffLines } from "./inline-diff";

export function DiffReview({
  lines,
  patch,
  canJump,
  onCopy,
}: {
  lines: DiffLines;
  patch: string;
  canJump: boolean;
  onCopy: () => void;
}) {
  const { t, formatNumber } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const hasChanges = lines.changed.length > 0 || lines.original.length > 0;

  function showFirstChange(button: HTMLElement) {
    const workbench = button.closest(".workbench");
    const targets = [
      [".input-pane", lines.original[0] ?? lines.changed[0]],
      [".output-pane", lines.changed[0] ?? lines.original[0]],
    ] as const;
    for (const [selector, number] of targets) {
      const pane = workbench?.querySelector<HTMLElement>(selector);
      const editor = pane?.querySelector<HTMLElement>(".cm-editor");
      if (!pane?.getClientRects().length || !editor || !number) continue;
      const view = EditorView.findFromDOM(editor);
      if (!view) continue;
      const line = view.state.doc.line(Math.min(number, view.state.doc.lines));
      view.dispatch({
        effects: EditorView.scrollIntoView(line.from, { y: "center" }),
      });
    }
  }

  return (
    <section className="diff-result" aria-label={t("Text diff result")}>
      <div className="diff-head">
        <div className="diff-summary" role="status">
          {hasChanges ? (
            <>
              <span className="diff-summary-added">
                {t("+{count} added", { count: formatNumber(lines.changed.length) })}
              </span>
              <span className="diff-summary-removed">
                {t("−{count} removed", { count: formatNumber(lines.original.length) })}
              </span>
            </>
          ) : (
            t("No differences")
          )}
        </div>
        <div className="diff-actions">
          {hasChanges && (
            <Button
              disabled={!canJump}
              onClick={(event) => showFirstChange(event.currentTarget)}
            >
              <ArrowDownToLine /> {t("First change")}
            </Button>
          )}
          <Button
            aria-expanded={expanded}
            onClick={() => setExpanded((open) => !open)}
          >
            {t("Patch")} <ChevronDown />
          </Button>
          <Button onClick={onCopy}>
            <Copy /> {t("Copy")}
          </Button>
        </div>
      </div>
      <pre dir="ltr" hidden={!expanded}>{patch}</pre>
    </section>
  );
}
