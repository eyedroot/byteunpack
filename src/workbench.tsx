import React, { useEffect, useState } from "react";
import CodeMirror from "@uiw/react-codemirror";
import { EditorView } from "@codemirror/view";
import { Check, ChevronRight, ClipboardPaste, Copy, Play, X } from "lucide-react";
import { tools, type Tool } from "./tools";
import { editorThemes } from "./editor-theme";
import type { EditorSessions } from "./editor-session";
import { DiffReview } from "./diff-review";
import { diffLineDecorations, parseDiffLines } from "./inline-diff";
import { WorkspaceEditor } from "./workspace-editor";
import { ToolIcon } from "./tool-icon";
import { ColorPreview } from "./color-preview";
import { editorSearchKeys } from "./editor-search";
import { editorLanguage } from "./editor-language";
import { runnerEditorExtensions } from "./runner-editor";
import type { ShortcutAction } from "./shortcuts";
import { ToolOptions } from "./tool-options";
import { Button, IconButton, SegmentedControl } from "./design-system/components";
import { checkRust } from "./rust-runner/runtime";
import { checkNode, type NodePreparation } from "./node-runner/runtime";
import type { WorkspaceTab, WorkspaceGroup, useWorkspaceTabs } from "./workspace-tabs";

export type PaneView = "input" | "output" | "both";
type Layout = "horizontal" | "vertical" | "single";
type TabActions = ReturnType<typeof useWorkspaceTabs>;
type WorkbenchProps = {
  tab: WorkspaceTab;
  groupId: string;
  context: {
    groups: WorkspaceGroup[];
    groupViews: Record<string, PaneView>;
    layout: Layout;
    visiblePane: "input" | "output";
    paneRatios: Record<string, number>;
    editTab: (id: string, patch: Partial<WorkspaceTab>) => void;
    runManually: (id: string, groupId: string, installRunner?: boolean) => Promise<void>;
    pasteTab: (id: string, groupId: string) => Promise<void>;
    copyTab: (tab: WorkspaceTab) => Promise<void>;
    saveTab: (tab: WorkspaceTab) => Promise<void>;
    savedTab: string | null;
    copiedTab: string | null;
    phpStatus: Record<string, string>;
    cancelPhp: (id: string) => void;
    rustStatus: Record<string, string>;
    rustVersions: Record<string, string>;
    cancelRust: (id: string) => void;
    nodeBusy: ReadonlySet<string>;
    setSuggestions: React.Dispatch<React.SetStateAction<{tabId: string; toolIds: string[]} | null>>;
    addTab: TabActions["addTab"];
    revealPane: (id: string, groupId: string, pane: "input" | "output") => void;
    switchTool: TabActions["switchTool"];
    hint: (action: ShortcutAction) => string | undefined;
    setGroupViews: React.Dispatch<React.SetStateAction<Record<string, PaneView>>>;
    setVisiblePane: React.Dispatch<React.SetStateAction<"input" | "output">>;
    changeLayout: (layout: Layout) => void;
    suggestions: {tabId: string; toolIds: string[]} | null;
    editorSessions: EditorSessions;
    theme: "light" | "dark";
    setPaneRatios: React.Dispatch<React.SetStateAction<Record<string, number>>>;
  };
};

export const maxAutoRunCharacters = 100_000;
const textEditorExtensions = [EditorView.lineWrapping, editorSearchKeys];
const noRunnerDiagnostics = [] as const;
const outputAccessibility = EditorView.contentAttributes.of({ "aria-label": "Output", tabindex: "0" });
const textOutputExtensions = [...textEditorExtensions, outputAccessibility];
const outputEditorSetup = {
  lineNumbers: true,
  foldGutter: false,
  searchKeymap: false,
  highlightActiveLine: false,
  highlightActiveLineGutter: false,
};
const emptyOutputEditorSetup = { ...outputEditorSetup, lineNumbers: false };
const previewHeader = `<!doctype html><meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
  <style>body{font:16px/1.6 system-ui;margin:20px;overflow-wrap:anywhere}img{max-width:100%}
  pre{overflow:auto}table{border-collapse:collapse}td,th{border:1px solid #999;padding:.3rem}</style>`;

export function Workbench({ tab, groupId, context }: WorkbenchProps) {
  const {
    groups, groupViews, layout, visiblePane, paneRatios, editTab, runManually, phpStatus, cancelPhp,
    rustStatus, rustVersions, cancelRust, nodeBusy,
    pasteTab, copyTab, saveTab, savedTab, copiedTab, setSuggestions, addTab,
    revealPane, switchTool, hint, setGroupViews, setVisiblePane, changeLayout,
    suggestions, editorSessions, theme, setPaneRatios,
  } = context;

  const [rustAvailability, setRustAvailability] = useState<{
    selection: string;
    version: string | null;
    canInstall: boolean;
    error?: string;
  } | null>(null);
  const isRust = tab.toolId === "rust-runner";
  const rustVersionValid = tab.mode === "stable" || /^1\.(?:8[5-9]|9\d|[1-9]\d{2,})\.\d+$/.test(tab.mode);
  const rustBusy = rustStatus[tab.id];
  const isNode = tab.toolId === "node-runner";
  const runningNode = isNode && nodeBusy.has(tab.id);
  const [nodeAvailability, setNodeAvailability] = useState<(NodePreparation & { error?: string }) | null>(null);
  const [nodeStatusAttempt, setNodeStatusAttempt] = useState(0);
  useEffect(() => {
    if (!isRust || !rustVersionValid || rustBusy) return;
    let active = true;
    setRustAvailability(null);
    void checkRust(tab.mode).then(
      (status) => { if (active) setRustAvailability({ selection: tab.mode, ...status }); },
      (reason) => { if (active) setRustAvailability({ selection: tab.mode, version: null, canInstall: false, error: String(reason) }); },
    );
    return () => { active = false; };
  }, [isRust, rustVersionValid, rustBusy, tab.mode]);

  useEffect(() => {
    if (!isNode || runningNode) return;
    let active = true;
    setNodeAvailability(null);
    void checkNode().then(
      (status) => { if (active) setNodeAvailability(status); },
      (reason) => { if (active) setNodeAvailability({ version: null, installVersion: null, error: String(reason) }); },
    );
    return () => { active = false; };
  }, [isNode, runningNode, nodeBusy.size, nodeStatusAttempt]);

  function moveSplit(
    event: React.PointerEvent<HTMLDivElement>,
    groupId: string,
    direction: "horizontal" | "vertical",
  ) {
    if (
      !event.currentTarget.hasPointerCapture(event.pointerId) ||
      !event.currentTarget.parentElement
    )
      return;
    const bounds = event.currentTarget.parentElement.getBoundingClientRect();
    const position =
      direction === "vertical"
        ? (event.clientY - bounds.top) / bounds.height
        : (event.clientX - bounds.left) / bounds.width;
    setPaneRatios((ratios) => ({
      ...ratios,
      [groupId]: Math.max(20, Math.min(80, position * 100)),
    }));
  }

  const splitWorkspace = groups.length > 1;
  const groupView =
    groupViews[groupId] ?? (tab.toolId === "diff" ? "both" : "input");
  const paneLayout = splitWorkspace
    ? groupView === "both"
      ? layout === "single"
        ? "horizontal"
        : layout
      : "single"
    : layout;
  const activePane = splitWorkspace ? groupView : visiblePane;
  const paneChoices: { value: PaneView; label: string }[] = [
    { value: "input", label: tab.toolId === "diff" ? "Original" : "Input" },
    { value: "output", label: tab.toolId === "diff" ? "Changed" : "Output" },
  ];
  if (splitWorkspace) paneChoices.push({ value: "both", label: "Both" });
  const split = paneRatios[groupId] ?? 50;
  const {
    id: activeId,
    toolId: selectedId,
    mode,
    input,
    secondary,
    parameters,
    error,
  } = tab;
  const hasOutput = tab.output !== undefined;
  const modified = tab.modified === true;
  const largeInputPending =
    (modified || !hasOutput) &&
    input.length + secondary.length > maxAutoRunCharacters;
  const output = tab.output ?? "";
  const diffLines =
    selectedId === "diff" && hasOutput ? parseDiffLines(output) : null;
  const selected = tools.find((tool) => tool.id === selectedId)!;
  const generating =
    ["random", "lorem"].includes(selected.id) ||
    (selected.id === "ids" && mode !== "decode");
  const isPreview =
    selected.id === "html-preview" || selected.id === "markdown-preview";
  const imageType = ["base64-image", "qr"].includes(selected.id)
    ? /^data:image\/(png|jpeg|gif|webp);base64,/.exec(output)?.[1]
    : undefined;
  const runner = selectedId === "php-runner" || isRust || isNode;
  const language = [...editorLanguage(selectedId, mode, "input", input), ...textEditorExtensions];
  const inputSessionKey = `${groupId}/${activeId}/${selectedId}/input`;
  const changedSessionKey = `${groupId}/${activeId}/${selectedId}/changed`;
  const applyInput = (value: string) => editTab(activeId, { input: value });
  const changeMode = (value: string) =>
    editTab(
      activeId,
      selectedId === "jwt"
        ? { mode: value, parameters: {} }
        : { mode: value },
    );
  const rustReady = rustAvailability?.selection === mode ? rustAvailability : null;
  const installRust = isRust && rustReady !== null && !rustReady.version && rustReady.canInstall;
  const installNode = isNode && nodeAvailability !== null && !nodeAvailability.version && Boolean(nodeAvailability.installVersion);
  const displayedRustVersion = tab.outputMode === mode
    ? rustVersions[activeId] ?? rustReady?.version
    : rustReady?.version;
  const run = () => runManually(activeId, groupId, installRust || installNode);
  const paste = () => pasteTab(activeId, groupId);
  const copy = () => copyTab(tab);
  const save = () => saveTab(tab);
  const saved = savedTab === activeId;
  const copied = copiedTab === activeId;
  const useSuggestion = (tool: Tool, preferredMode?: string) => {
    const destination =
      tool.id === selectedId ? undefined : tab.drafts?.[tool.id];
    const nextMode =
      preferredMode ?? destination?.mode ?? tool.modes[0].value;
    setSuggestions(null);
    if (destination?.input || destination?.secondary) {
      addTab(tool.id, nextMode, groupId, input);
      revealPane(activeId, groupId, "input");
      return;
    }
    if (tool.id !== selectedId) switchTool(activeId, tool.id, nextMode);
    editTab(activeId, { input, mode: nextMode });
    revealPane(activeId, groupId, "input");
  };
  return (
    <section className="workbench">
      <header className="workbench-heading">
        <div className="heading-line">
          <div className="tool-icon">
            <ToolIcon toolId={selected.id} />
          </div>
          <div className="tool-title">
            <h1>{selected.name}</h1>
            {!splitWorkspace && <p>{selected.description}</p>}
          </div>
        </div>
        <div className="run-actions">
          {modified && (
            <span
              className="run-status"
              role="status"
              title={
                hasOutput ? "Showing the previous output" : "Changes are ready to run"
              }
            >
              Modified
            </span>
          )}
          {selectedId === "php-runner" && phpStatus[activeId] && (
            <span role="status">{phpStatus[activeId]} PHP…</span>
          )}
          {selectedId === "php-runner" && phpStatus[activeId] && (
            <Button onClick={() => cancelPhp(activeId)}>Cancel</Button>
          )}
          {isRust && rustBusy && <span role="status">{rustBusy} Rust…</span>}
          {isRust && rustBusy && <Button onClick={() => cancelRust(activeId)}>Cancel</Button>}
          {runningNode && <span role="status">{installNode ? "Installing and running" : "Running"} Node.js…</span>}
          <Button
            variant="primary"
            className="run-button"
            disabled={runningNode || (isNode && (!nodeAvailability || (!nodeAvailability.version && !nodeAvailability.installVersion))) || (selectedId === "php-runner" && !!phpStatus[activeId]) ||
              (isRust && (!!rustBusy || !rustVersionValid || !rustReady || (!rustReady.version && !rustReady.canInstall)))}
            onClick={() => void run()}
          >
            <Play size={13} fill="currentColor" />
            {installRust || installNode ? "Install & Run" : generating ? "Generate" : "Run"}
            {!installRust && !installNode && hint("runTool") && <kbd>{hint("runTool")}</kbd>}
          </Button>
        </div>
      </header>
      <div className="toolbar">
        {isNode && nodeAvailability?.version && <span className="rust-toolchain-status" role="status">Node {nodeAvailability.version}</span>}
        {installNode && <span className="rust-toolchain-status" role="status">Downloads Node {nodeAvailability?.installVersion} for ByteUnpack</span>}
        {isNode && nodeAvailability?.error && (
          <>
            <span className="rust-toolchain-status" role="status">{nodeAvailability.error}</span>
            <Button onClick={() => setNodeStatusAttempt((attempt) => attempt + 1)}>Retry Node check</Button>
          </>
        )}
        {isNode && nodeAvailability && !nodeAvailability.version && !nodeAvailability.installVersion && !nodeAvailability.error && <span className="rust-toolchain-status" role="status">Node.js installation is unavailable for this platform</span>}
        {isRust ? (
          <>
            <select
              className="mode-select"
              aria-label="Rust version"
              value={mode === "stable" ? "stable" : "specific"}
              onChange={(event) => changeMode(event.target.value === "stable" ? "stable" : "1.85.1")}
            >
              <option value="stable">Stable</option>
              <option value="specific">Specific version</option>
            </select>
            {mode !== "stable" && (
              <input
                className="mode-select rust-version-input"
                aria-label="Rust version number"
                placeholder="1.85.1"
                value={mode}
                onChange={(event) => changeMode(event.target.value)}
              />
            )}
            <select
              className="mode-select"
              aria-label="Rust edition"
              value={String(parameters.edition ?? "2024")}
              onChange={(event) => editTab(activeId, { parameters: { ...parameters, edition: event.target.value } })}
            >
              <option value="2024">Edition 2024</option>
              <option value="2021">Edition 2021</option>
            </select>
            {displayedRustVersion && <span className="rust-toolchain-status" role="status">Rust {displayedRustVersion}</span>}
            {installRust && <span className="rust-toolchain-status" role="status">Downloads Rust for ByteUnpack</span>}
            {!rustVersionValid && <span className="rust-toolchain-status" role="status">Enter a version from 1.85.0 onward</span>}
            {rustReady?.error && <span className="rust-toolchain-status" role="status">{rustReady.error}</span>}
          </>
        ) : selected.modes.length > 5 ? (
          <select
            className="mode-select"
            aria-label={selectedId === "php-runner" ? "PHP version" : "Operation"}
            value={mode}
            onChange={(event) => changeMode(event.target.value)}
          >
            {selected.modes.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        ) : (
          <SegmentedControl
            label="Operation"
            className="modes"
            value={mode}
            options={selected.modes}
            onChange={changeMode}
          />
        )}
        {!splitWorkspace && (
          <select
            className="mode-select layout-select"
            aria-label="Editor layout"
            value={layout}
            onChange={(event) =>
              changeLayout(event.target.value as typeof layout)
            }
          >
            <option value="horizontal">Side by side</option>
            <option value="vertical">Stacked</option>
            <option value="single">Single pane</option>
          </select>
        )}
        {(splitWorkspace || layout === "single") && (
          <SegmentedControl
            className="single-pane-tabs"
            label="Visible pane"
            value={activePane}
            options={paneChoices}
            onChange={(view) => {
              if (splitWorkspace) {
                setGroupViews((views) => ({ ...views, [groupId]: view }));
              } else if (view !== "both") {
                setVisiblePane(view);
              }
            }}
          />
        )}
      </div>
      <ToolOptions
        tool={selectedId}
        mode={mode}
        values={parameters}
        update={(key, value) => {
          editTab(activeId, { parameters: { ...parameters, [key]: value } });
        }}
      />
      {suggestions?.tabId === activeId && (
        <div className="suggestions">
          <span>Looks like</span>
          {suggestions.toolIds.map((id) => (
            <button
              key={id}
              onClick={() =>
                useSuggestion(
                  tools.find((tool) => tool.id === id)!,
                  ["base64", "base64-image", "qr"].includes(id)
                    ? "decode"
                    : undefined,
                )
              }
            >
              {tools.find((tool) => tool.id === id)?.name}
              <ChevronRight size={12} />
            </button>
          ))}
          <button
            className="suggest-close"
            aria-label="Dismiss suggestions"
            onClick={() => setSuggestions(null)}
          >
            <X size={14} />
          </button>
        </div>
      )}
      <div
        className={`panes layout-${paneLayout}`}
        data-visible={activePane}
        style={
          {
            "--split-first": `${split}fr`,
            "--split-second": `${100 - split}fr`,
          } as React.CSSProperties
        }
      >
        <div className="pane input-pane">
          <div className="pane-title">
            <div>{selected.id === "diff" ? "Original" : "Input"}</div>
            <div className="pane-actions">
              <Button
                onClick={(event) =>
                  event.currentTarget
                    .closest(".workspace-group")
                    ?.querySelector<HTMLInputElement>('input[type="file"]')
                    ?.click()
                }
                title={
                  hint("openFile")
                    ? `Open file (${hint("openFile")})`
                    : "Open file"
                }
              >
                Open file
              </Button>
              <Button onClick={() => void paste()}>
                <ClipboardPaste size={14} /> Paste
              </Button>
              <IconButton
                className="clear-input"
                onClick={() => {
                  editTab(activeId, { input: "" });
                  setSuggestions(null);
                }}
                aria-label="Clear input"
              >
                <X />
              </IconButton>
            </div>
          </div>
          <div className="editor">
            <WorkspaceEditor
              key={inputSessionKey}
              sessionKey={inputSessionKey}
              sessions={editorSessions}
              value={input}
              height="100%"
              theme={editorThemes[theme]}
              diagnostics={runner ? (tab.diagnostics ?? noRunnerDiagnostics) : undefined}
              extensions={[
                ...language,
                ...(runner ? [runnerEditorExtensions] : []),
                ...(diffLines && !modified
                  ? diffLineDecorations(diffLines.original, "removed")
                  : []),
                EditorView.contentAttributes.of({
                  "aria-label":
                    selected.id === "diff" ? "Original input" : "Input",
                }),
              ]}
              onChange={applyInput}
              placeholder={selected.placeholder}
              basicSetup={{
                foldGutter: false,
                searchKeymap: false,
                highlightActiveLine: false,
                highlightActiveLineGutter: false,
              }}
            />
          </div>
          <div className="pane-bottom">
            {input.length.toLocaleString()} characters
          </div>
        </div>
        {paneLayout !== "single" && (
          <div
            className="split-handle"
            role="separator"
            tabIndex={0}
            aria-label="Resize editor panes"
            aria-orientation={
              paneLayout === "vertical" ? "horizontal" : "vertical"
            }
            aria-valuemin={20}
            aria-valuemax={80}
            aria-valuenow={Math.round(split)}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              moveSplit(event, groupId, paneLayout);
            }}
            onPointerMove={(event) => moveSplit(event, groupId, paneLayout)}
            onKeyDown={(event) => {
              const direction =
                paneLayout === "vertical"
                  ? ["ArrowUp", "ArrowDown"]
                  : ["ArrowLeft", "ArrowRight"];
              const index = direction.indexOf(event.key);
              if (index < 0) return;
              event.preventDefault();
              setPaneRatios((ratios) => ({
                ...ratios,
                [groupId]: Math.max(
                  20,
                  Math.min(
                    80,
                    (ratios[groupId] ?? 50) + (index === 0 ? -5 : 5),
                  ),
                ),
              }));
            }}
          />
        )}
        <div
          className="pane output-pane"
          data-empty={!hasOutput && selected.id !== "diff"}
        >
          <div className="pane-title">
            <div>{selected.id === "diff" ? "Changed" : "Output"}</div>
            <div className="pane-actions">
              {selected.id === "diff" ? (
                <Button onClick={() => editTab(activeId, { secondary: "" })}>
                  <X size={14} /> Clear
                </Button>
              ) : (
                <>
                  {hasOutput && (
                    <Button onClick={() => void save()}>
                      {saved ? "Saved" : "Save"}
                    </Button>
                  )}
                  <Button onClick={() => void copy()} disabled={!hasOutput}>
                    {copied ? <Check size={14} /> : <Copy size={14} />}{" "}
                    {copied ? "Copied" : "Copy"}
                  </Button>
                </>
              )}
            </div>
          </div>
          {selected.id === "color" && hasOutput && <ColorPreview output={output} />}
          <div className="editor">
            {selected.id === "diff" ? (
              <WorkspaceEditor
                key={changedSessionKey}
                sessionKey={changedSessionKey}
                sessions={editorSessions}
                value={secondary}
                height="100%"
                theme={editorThemes[theme]}
                extensions={[
                  ...language,
                  ...(diffLines && !modified
                    ? diffLineDecorations(diffLines.changed, "added")
                    : []),
                  EditorView.contentAttributes.of({
                    "aria-label": "Changed input",
                  }),
                ]}
                onChange={(value) => {
                  editTab(activeId, { secondary: value });
                }}
                placeholder="Paste changed text"
                basicSetup={{
                  foldGutter: false,
                  searchKeymap: false,
                  highlightActiveLine: false,
                  highlightActiveLineGutter: false,
                }}
              />
            ) : isPreview && hasOutput ? (
              <iframe
                className="tool-preview"
                title={selected.name}
                sandbox=""
                srcDoc={previewHeader + output}
              />
            ) : imageType ? (
              <div className="image-result">
                <img src={output} alt={selected.name + " result"} />
              </div>
            ) : (
              <CodeMirror
                key={`output-${activeId}-${selectedId}`}
                value={output}
                height="100%"
                theme={editorThemes[theme]}
                extensions={
                  [...editorLanguage(selectedId, tab.outputMode ?? mode, "output"), ...textOutputExtensions]
                }
                editable={false}
                readOnly
                placeholder={
                  hasOutput
                    ? ""
                    : "Output appears here after you run the tool"
                }
                basicSetup={
                  hasOutput ? outputEditorSetup : emptyOutputEditorSetup
                }
              />
            )}
          </div>
          <div className="pane-bottom">
            {selected.id === "diff"
              ? `${secondary.length.toLocaleString()} characters`
              : hasOutput
                ? `${output.length.toLocaleString()} characters`
                : "No result"}
          </div>
        </div>
      </div>
      {diffLines && (
        <DiffReview
          lines={diffLines}
          patch={output}
          canJump={!modified}
          onCopy={() => void copy()}
        />
      )}
      {error && (
        <div className={isRust ? "error error--compiler" : "error"} role="alert">
          {error}
        </div>
      )}
      {(copied || saved || largeInputPending) && (
        <div className="workbench-footer" role="status">
          {copied
            ? "Output copied"
            : saved
              ? "Output saved"
              : "Large input. Press Run to process."}
        </div>
      )}
    </section>
  );
}
