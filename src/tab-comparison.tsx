import { useEffect, useRef, useState, type Ref } from "react";
import { useI18n } from "./i18n";
import { invoke } from "@tauri-apps/api/core";
import { EditorView } from "@codemirror/view";
import CodeMirror from "@uiw/react-codemirror";
import { ArrowLeftRight, X } from "lucide-react";
import { editorThemes } from "./editor-theme";
import { editorSearchKeys, useEditorLocalization } from "./editor-search";
import { editorLanguage } from "./editor-language";
import { diffLineDecorations, parseDiffLines } from "./inline-diff";
import type { WorkspaceTab } from "./workspace-tabs";
import "./tab-comparison.css";

type Source = "input" | "output";
type Selection = { tabId: string; source: Source };

export function resolveComparison(
  tabs: WorkspaceTab[],
  activeId: string,
  leftSelection: Selection,
  rightSelection: Selection,
): { left: Selection; right: Selection } | null {
  if (tabs.length === 0) return null;
  const active = tabs.find((tab) => tab.id === activeId) ?? tabs[0];
  const left = tabs.some((tab) => tab.id === leftSelection.tabId)
    ? leftSelection
    : { ...leftSelection, tabId: active.id };
  const other = tabs.find((tab) => tab.id !== left.tabId) ?? active;
  const right = tabs.some((tab) => tab.id === rightSelection.tabId)
    ? rightSelection
    : { ...rightSelection, tabId: other.id };
  return { left, right };
}

export function comparisonValue(
  tab: WorkspaceTab | undefined,
  source: Source,
): string | undefined {
  if (!tab || tab.unloaded) return undefined;
  return source === "input" ? tab.input : tab.output;
}

export function TabComparison({
  tabs,
  loadTab,
  persistenceError,
  activeId,
  layout,
  theme,
  onExit,
  onLayoutChange,
  swapButtonRef,
  diffButtonRef,
  swapHint,
  diffHint,
}: {
  tabs: WorkspaceTab[];
  loadTab: (id: string) => Promise<void>;
  persistenceError: string;
  activeId: string;
  layout: "horizontal" | "vertical";
  theme: "light" | "dark";
  onExit: () => void;
  onLayoutChange: (layout: "horizontal" | "vertical") => void;
  swapButtonRef?: Ref<HTMLButtonElement>;
  diffButtonRef?: Ref<HTMLButtonElement>;
  swapHint?: string;
  diffHint?: string;
}) {
  const { t, direction: textDirection, formatNumber } = useI18n();
  const editorLocalization = useEditorLocalization();
  const activeIndex = tabs.findIndex((tab) => tab.id === activeId);
  const [leftSelection, setLeftSelection] = useState<Selection>({
    tabId: tabs[activeIndex > 0 ? activeIndex - 1 : 0]?.id ?? activeId,
    source: "input",
  });
  const [rightSelection, setRightSelection] = useState<Selection>({
    tabId: tabs[Math.max(1, activeIndex)]?.id ?? activeId,
    source: "input",
  });
  const [split, setSplit] = useState(50);
  const [showDiff, setShowDiff] = useState(false);
  const [result, setResult] = useState<{
    patch: string;
    left: string;
    right: string;
  } | null>(null);
  const [error, setError] = useState("");
  const [running, setRunning] = useState(false);
  const generation = useRef(0);
  const panes = useRef<HTMLDivElement>(null);
  const resolved = resolveComparison(
    tabs,
    activeId,
    leftSelection,
    rightSelection,
  );
  const leftTab = tabs.find((tab) => tab.id === resolved?.left.tabId);
  const rightTab = tabs.find((tab) => tab.id === resolved?.right.tabId);
  useEffect(() => {
    if (leftTab?.unloaded) void loadTab(leftTab.id).catch(() => {});
    if (rightTab?.unloaded) void loadTab(rightTab.id).catch(() => {});
  }, [leftTab?.id, leftTab?.unloaded, rightTab?.id, rightTab?.unloaded, loadTab]);

  const leftValue = comparisonValue(leftTab, resolved?.left.source ?? "input");
  const rightValue = comparisonValue(
    rightTab,
    resolved?.right.source ?? "input",
  );

  const patch =
    result && result.left === leftValue && result.right === rightValue
      ? result.patch
      : undefined;
  const diffLines =
    showDiff && patch !== undefined ? parseDiffLines(patch) : null;

  useEffect(() => {
    if (!resolved) return;
    setLeftSelection((current) =>
      current.tabId === resolved.left.tabId ? current : resolved.left,
    );
    setRightSelection((current) =>
      current.tabId === resolved.right.tabId ? current : resolved.right,
    );
  }, [resolved?.left.tabId, resolved?.right.tabId]);

  useEffect(() => {
    const request = ++generation.current;
    if (!showDiff || leftValue === undefined || rightValue === undefined) {
      setResult(null);
      setError("");
      setRunning(false);
      return;
    }
    setRunning(true);
    setError("");
    const timer = window.setTimeout(() => {
      void invoke<string>("run_tool", {
        tool: "diff",
        input: leftValue,
        options: { mode: "compare", secondary: rightValue },
      })
        .then((result) => {
          if (request === generation.current)
            setResult({ patch: result, left: leftValue, right: rightValue });
        })
        .catch((reason) => {
          if (request === generation.current) {
            setResult(null);
            setError(String(reason));
          }
        })
        .finally(() => {
          if (request === generation.current) setRunning(false);
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      generation.current += 1;
    };
  }, [leftValue, rightValue, showDiff]);

  if (!resolved || !leftTab || !rightTab) return null;

  function swap() {
    if (!resolved) return;
    setLeftSelection(resolved.right);
    setRightSelection(resolved.left);
  }

  function moveSplit(event: React.PointerEvent<HTMLDivElement>) {
    if (
      !event.currentTarget.hasPointerCapture(event.pointerId) ||
      !panes.current
    )
      return;
    const bounds = panes.current.getBoundingClientRect();
    const position =
      layout === "vertical"
        ? (event.clientY - bounds.top) / bounds.height
        : textDirection === "rtl"
          ? (bounds.right - event.clientX) / bounds.width
          : (event.clientX - bounds.left) / bounds.width;
    setSplit(Math.max(20, Math.min(80, position * 100)));
  }

  function pane(
    side: "Left" | "Right",
    selection: Selection,
    tab: WorkspaceTab,
    value: string | undefined,
    setSelection: (selection: Selection) => void,
  ) {
    const labelSide = layout === "horizontal" && textDirection === "rtl"
      ? (side === "Left" ? "Right" : "Left")
      : side;
    return (
      <div className="pane comparison-pane">
        <div className="comparison-pane-controls">
          <label>
            <span>{t(labelSide === "Left" ? "Left tab" : "Right tab")}</span>
            <select
              aria-label={t(labelSide === "Left" ? "Left tab" : "Right tab")}
              value={selection.tabId}
              onChange={(event) =>
                setSelection({ ...selection, tabId: event.target.value })
              }
            >
              {tabs.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>{t(labelSide === "Left" ? "Left content" : "Right content")}</span>
            <select
              aria-label={t(labelSide === "Left" ? "Left content" : "Right content")}
              value={selection.source}
              onChange={(event) =>
                setSelection({
                  ...selection,
                  source: event.target.value as Source,
                })
              }
            >
              <option value="input">{t("Input")}</option>
              <option value="output">{t("Output")}</option>
            </select>
          </label>
        </div>
        <div className="editor comparison-editor" dir="ltr">
          {value === undefined ? (
            <p className="comparison-empty">
              {tab.unloaded ? (
                <>
                  {persistenceError || t("Loading saved tab…")}
                  {persistenceError && (
                    <button onClick={() => void loadTab(tab.id).catch(() => {})}>{t("Retry")}</button>
                  )}
                </>
              ) : t("No output yet. Run this tab to compare its result.")}
            </p>
          ) : (
            <CodeMirror
              value={value}
              height="100%"
              theme={editorThemes[theme]}
              extensions={[
                ...editorLanguage(tab.toolId, selection.source === "output" ? (tab.outputMode ?? tab.mode) : tab.mode, selection.source),
                EditorView.lineWrapping,
                editorSearchKeys,
                ...editorLocalization,
                EditorView.contentAttributes.of({ tabindex: "0", "aria-label": t(labelSide === "Left" ? "Left comparison" : "Right comparison") }),
                ...(diffLines
                  ? diffLineDecorations(
                      side === "Left" ? diffLines.original : diffLines.changed,
                      side === "Left" ? "removed" : "added",
                    )
                  : []),
              ]}
              editable={false}
              readOnly
              placeholder={t("Empty input")}
              basicSetup={{
                foldGutter: false,
                searchKeymap: false,
                highlightActiveLine: false,
                highlightActiveLineGutter: false,
              }}
            />
          )}
        </div>
        {value !== undefined && (
          <div className="pane-bottom">
            {t("{count} characters", { count: formatNumber(value.length) })}
          </div>
        )}
      </div>
    );
  }

  return (
    <section className="workbench tab-comparison" aria-label={t("Compare tabs")}>
      <div className="comparison-toolbar">
        <div className="comparison-toolbar-title">{t("Compare tabs")}</div>
        <div className="comparison-actions">
          <label>
            <span className="visually-hidden">{t("Comparison layout")}</span>
            <select
              aria-label={t("Comparison layout")}
              value={layout}
              onChange={(event) =>
                onLayoutChange(event.target.value as "horizontal" | "vertical")
              }
            >
              <option value="horizontal">{t("Side by side")}</option>
              <option value="vertical">{t("Top and bottom")}</option>
            </select>
          </label>
          <button
            type="button"
            ref={swapButtonRef}
            onClick={swap}
            title={
              swapHint
                ? `${t("Swap left and right")} (${swapHint})`
                : t("Swap left and right")
            }
          >
            <ArrowLeftRight size={15} /> {t("Swap")}
          </button>
          <button
            type="button"
            ref={diffButtonRef}
            title={diffHint ? `${t("Toggle diff")} (${diffHint})` : undefined}
            onClick={() => setShowDiff((show) => !show)}
            aria-pressed={showDiff}
          >
            {t(showDiff ? "Hide diff" : "Show diff")}
          </button>
          <button
            type="button"
            onClick={onExit}
            aria-label={t("Close comparison")}
            title={t("Close comparison")}
          >
            <X size={16} />
          </button>
        </div>
      </div>
      <div
        ref={panes}
        className={`panes layout-${layout}`}
        style={
          {
            "--split-first": `${split}fr`,
            "--split-second": `${100 - split}fr`,
          } as React.CSSProperties
        }
      >
        {pane("Left", resolved.left, leftTab, leftValue, setLeftSelection)}
        <div
          className="split-handle"
          role="separator"
          tabIndex={0}
          aria-label={t("Resize comparison panes")}
          aria-orientation={layout === "vertical" ? "horizontal" : "vertical"}
          aria-valuemin={20}
          aria-valuemax={80}
          aria-valuenow={Math.round(split)}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            moveSplit(event);
          }}
          onPointerMove={moveSplit}
          onKeyDown={(event) => {
            const direction =
              layout === "vertical"
                ? ["ArrowUp", "ArrowDown"]
                : textDirection === "rtl" ? ["ArrowRight", "ArrowLeft"] : ["ArrowLeft", "ArrowRight"];
            const index = direction.indexOf(event.key);
            if (index < 0) return;
            event.preventDefault();
            setSplit((current) =>
              Math.max(20, Math.min(80, current + (index === 0 ? -5 : 5))),
            );
          }}
        />
        {pane("Right", resolved.right, rightTab, rightValue, setRightSelection)}
      </div>
      {showDiff && (
        <div className="diff-result comparison-diff">
          <div className="diff-head">
            <span>{t("DIFF RESULT")}</span>
          </div>
          {leftValue === undefined || rightValue === undefined ? (
            <p>{t("Run the selected tab to produce its output.")}</p>
          ) : error ? (
            <p className="error" role="alert">
              {error}
            </p>
          ) : running || patch === undefined ? (
            <p>{t("Comparing…")}</p>
          ) : (
            <pre dir="ltr">{patch || t("No differences")}</pre>
          )}
        </div>
      )}
    </section>
  );
}
