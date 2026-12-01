import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager";
import CodeMirror from "@uiw/react-codemirror";
import { json } from "@codemirror/lang-json";
import { findNext, findPrevious, openSearchPanel } from "@codemirror/search";
import { EditorView } from "@codemirror/view";
import {
  Check,
  ChevronRight,
  ClipboardPaste,
  Copy,
  CornerDownLeft,
  FileDiff,
  Menu,
  Moon,
  Play,
  Search,
  Settings,
  Sun,
  X,
} from "lucide-react";
import { suggestedTools, tools, type Tool } from "./tools";
import {
  defaultPreferences,
  paletteForTheme,
  PreferencesWindow,
  useAutomaticUpdates,
  usePreferences,
  useResolvedTheme,
} from "./preferences";
import { editorThemes } from "./editor-theme";
import { editorSearchKeys, focusedWorkspaceEditor } from "./editor-search";
import {
  displayShortcut,
  findShortcutAction,
  shortcutDefinitions,
  type ShortcutAction,
} from "./shortcuts";
import { secondaryInput, ToolOptions, type Parameters } from "./tool-options";
import { TabComparison } from "./tab-comparison";
import {
  useWorkspaceTabs,
  WorkspaceTabBar,
  type WorkspaceTab,
} from "./workspace-tabs";
import "./styles.css";

const imageTypes: Record<string, string> = {
  png: "png",
  jpeg: "jpg",
  gif: "gif",
  webp: "webp",
};
const editorFonts = {
  system: '"SFMono-Regular", Menlo, monospace',
  menlo: "Menlo, monospace",
  monaco: "Monaco, monospace",
  courier: '"Courier New", monospace',
};
const previewHeader = `<!doctype html><meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
  <style>body{font:16px/1.6 system-ui;margin:20px;overflow-wrap:anywhere}img{max-width:100%}
  pre{overflow:auto}table{border-collapse:collapse}td,th{border:1px solid #999;padding:.3rem}</style>`;

function App() {
  const { tabs, activeTab, addTab, selectTab, closeTab, renameTab, patchTab } =
    useWorkspaceTabs();
  const {
    id: activeId,
    toolId: selectedId,
    mode,
    input,
    secondary,
    parameters,
    error,
  } = activeTab;
  const output = activeTab.output ?? "";
  const [comparing, setComparing] = useState(false);
  const comparisonVisible = comparing && tabs.length > 1;
  const [split, setSplit] = useState(50);
  const [visiblePane, setVisiblePane] = useState<"input" | "output">("input");
  const [saved, setSaved] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [palette, setPalette] = useState(false);
  const [query, setQuery] = useState("");
  const [copied, setCopied] = useState(false);
  const [sidebar, setSidebar] = useState(false);
  const { preferences, updatePreferences } = usePreferences();
  const theme = useResolvedTheme(preferences.theme);
  const activePalette = paletteForTheme(preferences, theme);
  const update = useAutomaticUpdates(preferences.autoUpdate);
  const { autoRun, layout } = preferences;
  const filePicker = useRef<HTMLInputElement>(null);
  const renameButton = useRef<HTMLButtonElement>(null);
  const swapButton = useRef<HTMLButtonElement>(null);
  const diffButton = useRef<HTMLButtonElement>(null);
  const panes = useRef<HTMLDivElement>(null);
  const sequence = useRef(0);
  const search = useRef<HTMLInputElement>(null);
  const selected = tools.find((tool) => tool.id === selectedId)!;
  const filtered = useMemo(
    () =>
      tools.filter((tool) =>
        `${tool.name} ${tool.description} ${tool.group}`
          .toLowerCase()
          .includes(query.toLowerCase()),
      ),
    [query],
  );
  const generating =
    ["random", "lorem"].includes(selected.id) ||
    (selected.id === "ids" && mode !== "decode");
  const supportsImage =
    selected.id === "base64-image" ||
    (selected.id === "qr" && mode === "decode") ||
    selected.id === "x509";
  const isPreview =
    selected.id === "html-preview" || selected.id === "markdown-preview";
  const imageType = ["base64-image", "qr"].includes(selected.id)
    ? /^data:image\/(png|jpeg|gif|webp);base64,/.exec(output)?.[1]
    : undefined;
  const auxiliary = secondaryInput(selectedId, mode, parameters, secondary);
  const missingRequiredOption =
    (selectedId === "regex" && !parameters.pattern) ||
    (selectedId === "json" && mode === "path" && !parameters.path) ||
    (selectedId === "jwt" && mode !== "inspect" && !parameters.key);

  const language =
    selected.id === "json"
      ? [json(), EditorView.lineWrapping, editorSearchKeys]
      : [EditorView.lineWrapping, editorSearchKeys];

  const editTab = useCallback(
    (
      patch: Partial<
        Pick<
          WorkspaceTab,
          "toolId" | "mode" | "input" | "secondary" | "parameters"
        >
      >,
    ) => {
      sequence.current += 1;
      patchTab(activeId, { ...patch, output: undefined, error: "" });
      setSaved(false);
      setCopied(false);
    },
    [activeId, patchTab],
  );

  const resetWorkspaceView = useCallback(() => {
    sequence.current += 1;
    setComparing(false);
    setVisiblePane("input");
    setSaved(false);
    setCopied(false);
    setSuggestions([]);
    setPalette(false);
    setQuery("");
  }, []);

  const newWorkspaceTab = useCallback(() => {
    resetWorkspaceView();
    addTab(selectedId, mode);
  }, [addTab, resetWorkspaceView, selectedId, mode]);

  const switchWorkspaceTab = useCallback(
    (id: string) => {
      if (id === activeId && !comparisonVisible) return;
      resetWorkspaceView();
      selectTab(id);
    },
    [activeId, comparisonVisible, resetWorkspaceView, selectTab],
  );

  const closeWorkspaceTab = useCallback(
    (id: string) => {
      if (tabs.length === 1) return;
      if (activeId === id) resetWorkspaceView();
      if (tabs.length === 2) setComparing(false);
      closeTab(id);
    },
    [activeId, closeTab, resetWorkspaceView, tabs.length],
  );

  const showComparison = useCallback(() => {
    if (tabs.length < 2) return;
    setComparing(true);
    setPalette(false);
    setQuery("");
  }, [tabs.length]);

  const choose = useCallback(
    (tool: Tool, preferredMode?: string) => {
      editTab({
        toolId: tool.id,
        mode: preferredMode ?? tool.modes[0].value,
        parameters: {},
      });
      setComparing(false);
      setVisiblePane("input");
      setPalette(false);
      setQuery("");
      setSidebar(false);
      setSuggestions([]);
    },
    [editTab],
  );

  const run = useCallback(async () => {
    const current = ++sequence.current;
    patchTab(activeId, { error: "" });
    try {
      const result = await invoke<string>("run_tool", {
        tool: selectedId,
        input,
        options: { mode, secondary: auxiliary },
      });
      if (current === sequence.current) {
        patchTab(activeId, { output: result });
      }
    } catch (reason) {
      if (current === sequence.current) {
        patchTab(activeId, { output: undefined, error: String(reason) });
      }
    }
  }, [activeId, patchTab, selectedId, input, auxiliary, mode]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.palette = activePalette;
    document.documentElement.style.setProperty(
      "--editor-font",
      editorFonts[preferences.fontFamily],
    );
    document.documentElement.style.setProperty(
      "--editor-font-size",
      `${preferences.fontSize}px`,
    );
  }, [theme, activePalette, preferences.fontFamily, preferences.fontSize]);

  useEffect(() => {
    if (
      comparisonVisible ||
      activeTab.output !== undefined ||
      !autoRun ||
      generating ||
      missingRequiredOption ||
      (!input && (selectedId !== "diff" || !secondary)) ||
      input.length + secondary.length > 100_000
    )
      return;

    const scheduled = sequence.current;
    const timer = window.setTimeout(() => {
      if (scheduled === sequence.current) void run();
    }, 300);
    return () => clearTimeout(timer);
  }, [
    run,
    activeTab.output,
    comparisonVisible,
    autoRun,
    generating,
    missingRequiredOption,
    input,
    secondary,
    selectedId,
  ]);

  useEffect(() => {
    if (palette) search.current?.focus();
  }, [palette]);

  const paste = useCallback(async () => {
    const current = ++sequence.current;
    try {
      const value = await readText();
      if (current !== sequence.current) return;
      editTab({ input: value });
      setSuggestions(suggestedTools(value));
    } catch (reason) {
      if (current === sequence.current) {
        patchTab(activeId, {
          error: `Could not read clipboard: ${String(reason)}`,
        });
      }
    }
  }, [activeId, editTab, patchTab]);

  const copy = useCallback(async () => {
    const current = sequence.current;
    try {
      await writeText(output);
      if (current !== sequence.current) return;
      setCopied(true);
      window.setTimeout(() => {
        if (current === sequence.current) setCopied(false);
      }, 1600);
    } catch (reason) {
      if (current === sequence.current) {
        patchTab(activeId, {
          error: `Could not copy result: ${String(reason)}`,
        });
      }
    }
  }, [activeId, output, patchTab]);

  function changeMode(value: string) {
    editTab(
      selectedId === "jwt" ? { mode: value, parameters: {} } : { mode: value },
    );
  }

  const openSettings = useCallback(() => {
    void invoke("open_settings").catch((reason) =>
      patchTab(activeId, { error: String(reason) }),
    );
  }, [activeId, patchTab]);

  const save = useCallback(async () => {
    if (!output) return;
    const current = sequence.current;
    const extension = imageType
      ? imageTypes[imageType]
      : isPreview
        ? "html"
        : "txt";
    try {
      const didSave = await invoke<boolean>("save_output", {
        content: output,
        filename: `byteunpack-${selectedId}.${extension}`,
        encoding: imageType ? "base64" : "utf8",
      });
      if (current === sequence.current) setSaved(didSave);
    } catch (reason) {
      if (current === sequence.current)
        patchTab(activeId, { error: String(reason) });
    }
  }, [activeId, patchTab, output, imageType, isPreview, selectedId]);

  const changeLayout = useCallback(
    (value: typeof layout) => {
      if (value === "single") setComparing(false);
      updatePreferences({ layout: value });
    },
    [updatePreferences],
  );

  function togglePalette() {
    setPalette((open) => !open);
    setQuery("");
  }

  function moveTab(step: number) {
    const index = tabs.findIndex((tab) => tab.id === activeId);
    switchWorkspaceTab(tabs[(index + step + tabs.length) % tabs.length].id);
  }

  function editorCommand(command: (editor: EditorView) => boolean) {
    const editor = focusedWorkspaceEditor();
    if (editor) command(editor);
  }

  const actions: Partial<Record<ShortcutAction, () => void>> = {
    toolSearch: togglePalette,
    settings: openSettings,
    newTab: newWorkspaceTab,
    closeTab: tabs.length > 1 ? () => closeWorkspaceTab(activeId) : undefined,
    nextTab: tabs.length > 1 ? () => moveTab(1) : undefined,
    previousTab: tabs.length > 1 ? () => moveTab(-1) : undefined,
    renameTab: () => renameButton.current?.click(),
    findInEditor: () => editorCommand(openSearchPanel),
    findNext: () => editorCommand(findNext),
    findPrevious: () => editorCommand(findPrevious),
    runTool: !comparisonVisible ? () => void run() : undefined,
    pasteInput: !comparisonVisible ? () => void paste() : undefined,
    copyOutput: !comparisonVisible && output ? () => void copy() : undefined,
    saveOutput: !comparisonVisible && output ? () => void save() : undefined,
    openFile: !comparisonVisible
      ? () => filePicker.current?.click()
      : undefined,
    singlePane: () => changeLayout("single"),
    splitHorizontal: () => changeLayout("horizontal"),
    splitVertical: () => changeLayout("vertical"),
    compareTabs:
      !comparisonVisible && tabs.length > 1 ? showComparison : undefined,
    swapComparison: comparisonVisible
      ? () => swapButton.current?.click()
      : undefined,
    toggleDiff: comparisonVisible
      ? () => diffButton.current?.click()
      : undefined,
    increaseFont: () =>
      updatePreferences({ fontSize: preferences.fontSize + 1 }),
    decreaseFont: () =>
      updatePreferences({ fontSize: preferences.fontSize - 1 }),
    resetFont: () =>
      updatePreferences({ fontSize: defaultPreferences.fontSize }),
  };
  const hint = (action: ShortcutAction) =>
    displayShortcut(preferences.shortcuts[action]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.isComposing) return;
      if (event.key === "Escape") {
        setPalette(false);
        setSidebar(false);
        return;
      }
      const id = findShortcutAction(preferences.shortcuts, event);
      const action = id && actions[id];
      if (!action) return;
      event.preventDefault();
      event.stopPropagation();
      if (
        !event.repeat ||
        id === "increaseFont" ||
        id === "decreaseFont" ||
        id === "findNext" ||
        id === "findPrevious"
      ) {
        action();
      }
    }
    // Take app shortcuts before the focused editor processes the key.
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [actions, preferences.shortcuts]);

  function applyInput(value: string) {
    editTab({ input: value });
  }

  function readInputFile(file: File) {
    if (file.size > 12 * 1024 * 1024) {
      patchTab(activeId, { error: "Choose a file under 12 MB" });
      return;
    }
    const selectedAt = ++sequence.current;
    const reader = new FileReader();
    reader.onload = () => {
      if (sequence.current !== selectedAt || typeof reader.result !== "string")
        return;
      applyInput(reader.result);
    };
    reader.onerror = () => {
      if (sequence.current === selectedAt)
        patchTab(activeId, { error: "Could not read the file" });
    };
    if (selectedId === "x509" && /\.(pem|crt|cer)$/i.test(file.name)) {
      reader.readAsArrayBuffer(file);
      reader.onload = () => {
        if (
          sequence.current !== selectedAt ||
          !(reader.result instanceof ArrayBuffer)
        )
          return;
        const bytes = new Uint8Array(reader.result);
        const text = new TextDecoder().decode(bytes);
        if (text.trimStart().startsWith("-----BEGIN CERTIFICATE-----")) {
          applyInput(text);
        } else {
          const binary = [];
          for (let offset = 0; offset < bytes.length; offset += 8192) {
            binary.push(
              String.fromCharCode(...bytes.subarray(offset, offset + 8192)),
            );
          }
          applyInput(btoa(binary.join("")));
        }
      };
    } else if (selectedId === "x509") {
      reader.readAsDataURL(file);
      reader.onload = () => {
        if (
          sequence.current === selectedAt &&
          typeof reader.result === "string"
        )
          applyInput(reader.result.split(",")[1] ?? "");
      };
    } else if (supportsImage) {
      reader.readAsDataURL(file);
    } else {
      reader.readAsText(file);
    }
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
        : (event.clientX - bounds.left) / bounds.width;
    setSplit(Math.max(20, Math.min(80, position * 100)));
  }

  const commandQuery = query.trim().toLowerCase();
  const commands = shortcutDefinitions
    .filter(
      ({ id, label, scope }) =>
        scope === "app" &&
        actions[id] &&
        label.toLowerCase().includes(commandQuery),
    )
    .map(({ id, label }) => ({
      name: label,
      shortcut: hint(id),
      action: actions[id]!,
    }));

  return (
    <div className="app-shell">
      <header className="titlebar" data-tauri-drag-region>
        <div className="brand" data-tauri-drag-region>
          <div className="brand-mark">
            <span>⌁</span>
          </div>
          <span>ByteUnpack</span>
        </div>
        <div className="title-actions">
          <button
            className="icon-button mobile-menu"
            aria-label="Toggle tool menu"
            onClick={() => setSidebar(!sidebar)}
          >
            <Menu size={17} />
          </button>
          <button className="search-trigger" onClick={() => setPalette(true)}>
            <Search size={15} />
            <span>Find a tool</span>
            {hint("toolSearch") && <kbd>{hint("toolSearch")}</kbd>}
          </button>
          <button
            className="icon-button"
            aria-label={theme === "dark" ? "Use light theme" : "Use dark theme"}
            onClick={() =>
              updatePreferences({ theme: theme === "dark" ? "light" : "dark" })
            }
          >
            {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
          </button>
          <button
            className="icon-button"
            aria-label="Settings"
            title={
              hint("settings") ? `Settings (${hint("settings")})` : "Settings"
            }
            onClick={openSettings}
          >
            <Settings size={17} />
          </button>
        </div>
      </header>
      <WorkspaceTabBar
        tabs={tabs}
        activeId={activeId}
        onAdd={newWorkspaceTab}
        onSelect={switchWorkspaceTab}
        onClose={closeWorkspaceTab}
        onRename={renameTab}
        renameButtonRef={renameButton}
        newTabHint={hint("newTab")}
        closeTabHint={hint("closeTab")}
        renameTabHint={hint("renameTab")}
      />
      <div className="body">
        <aside className={`sidebar ${sidebar ? "open" : ""}`}>
          {[...new Set(tools.map((tool) => tool.group))].map((group) => (
            <div className="tool-group" key={group}>
              <div className="group-name">{group}</div>
              {tools
                .filter((tool) => tool.group === group)
                .map((tool) => (
                  <button
                    className={`tool-item ${selectedId === tool.id ? "active" : ""}`}
                    key={tool.id}
                    onClick={() => choose(tool)}
                  >
                    <tool.icon size={16} strokeWidth={1.7} />
                    <span>{tool.name}</span>
                    {selectedId === tool.id && (
                      <ChevronRight className="active-arrow" size={14} />
                    )}
                  </button>
                ))}
            </div>
          ))}
          <div className="sidebar-footer">
            <span className="online-dot" />
            Runs locally <span className="version">v0.1</span>
          </div>
        </aside>
        <main
          className="main"
          id="workspace-panel"
          role="tabpanel"
          aria-label={activeTab.name}
        >
          {comparisonVisible ? (
            <TabComparison
              tabs={tabs}
              activeId={activeId}
              theme={theme}
              layout={layout === "vertical" ? "vertical" : "horizontal"}
              onExit={() => setComparing(false)}
              onLayoutChange={changeLayout}
              swapButtonRef={swapButton}
              diffButtonRef={diffButton}
              swapHint={hint("swapComparison")}
              diffHint={hint("toggleDiff")}
            />
          ) : (
            <>
              <div className="page-head">
                <div>
                  <div className="heading-line">
                    <div className="tool-icon">
                      <selected.icon size={23} />
                    </div>
                    <div>
                      <h1>{selected.name}</h1>
                      <p>{selected.description}</p>
                    </div>
                  </div>
                </div>
                <button
                  className="compare-tabs-button"
                  disabled={tabs.length < 2}
                  title={
                    tabs.length < 2 ? "Open another tab to compare" : undefined
                  }
                  onClick={showComparison}
                >
                  <FileDiff size={16} /> Compare tabs
                </button>
              </div>
              <section className="workbench">
                <div className="toolbar">
                  {selected.modes.length > 5 ? (
                    <select
                      className="mode-select"
                      aria-label="Operation"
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
                    <div className="modes" role="group" aria-label="Operation">
                      {selected.modes.map((item) => (
                        <button
                          key={item.value}
                          className={mode === item.value ? "selected" : ""}
                          aria-pressed={mode === item.value}
                          onClick={() => changeMode(item.value)}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  )}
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
                  <label className="auto-toggle">
                    <input
                      type="checkbox"
                      checked={autoRun}
                      onChange={(event) =>
                        updatePreferences({ autoRun: event.target.checked })
                      }
                    />
                    <span className="switch" /> Auto run
                  </label>
                </div>
                <ToolOptions
                  tool={selectedId}
                  mode={mode}
                  values={parameters}
                  update={(key, value) => {
                    editTab({ parameters: { ...parameters, [key]: value } });
                  }}
                />
                {suggestions.length > 0 && (
                  <div className="suggestions">
                    <span>Looks like</span>
                    {suggestions.map((id) => (
                      <button
                        key={id}
                        onClick={() =>
                          choose(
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
                      onClick={() => setSuggestions([])}
                    >
                      <X size={14} />
                    </button>
                  </div>
                )}
                {layout === "single" && (
                  <div
                    className="single-pane-tabs"
                    role="group"
                    aria-label="Visible pane"
                  >
                    <button
                      aria-pressed={visiblePane === "input"}
                      onClick={() => setVisiblePane("input")}
                    >
                      Input
                    </button>
                    <button
                      aria-pressed={visiblePane === "output"}
                      onClick={() => setVisiblePane("output")}
                    >
                      {selected.id === "diff" ? "Changed" : "Output"}
                    </button>
                  </div>
                )}
                <div
                  className={`panes layout-${layout}`}
                  data-visible={visiblePane}
                  ref={panes}
                  style={
                    {
                      "--split-first": `${split}fr`,
                      "--split-second": `${100 - split}fr`,
                    } as React.CSSProperties
                  }
                >
                  <div className="pane input-pane">
                    <div className="pane-title">
                      <div>
                        <span className="pane-dot input-dot" />
                        {selected.id === "diff" ? "ORIGINAL" : "INPUT"}
                      </div>
                      <div className="pane-actions">
                        <input
                          ref={filePicker}
                          type="file"
                          hidden
                          accept={
                            selectedId === "x509"
                              ? ".pem,.cer,.crt,.der"
                              : supportsImage
                                ? "image/png,image/jpeg,image/gif,image/webp"
                                : undefined
                          }
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file) readInputFile(file);
                            event.target.value = "";
                          }}
                        />
                        <button
                          onClick={() => filePicker.current?.click()}
                          title={
                            hint("openFile")
                              ? `Open file (${hint("openFile")})`
                              : "Open file"
                          }
                        >
                          Open file
                        </button>
                        <button onClick={() => void paste()}>
                          <ClipboardPaste size={14} /> Paste
                        </button>
                        <button
                          onClick={() => {
                            editTab({ input: "" });
                            setSuggestions([]);
                          }}
                          aria-label="Clear input"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    </div>
                    <div className="editor">
                      <CodeMirror
                        key={`input-${activeId}`}
                        value={input}
                        height="100%"
                        theme={editorThemes[theme]}
                        extensions={language}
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
                  {layout !== "single" && (
                    <div
                      className="split-handle"
                      role="separator"
                      tabIndex={0}
                      aria-label="Resize editor panes"
                      aria-orientation={
                        layout === "vertical" ? "horizontal" : "vertical"
                      }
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
                            : ["ArrowLeft", "ArrowRight"];
                        const index = direction.indexOf(event.key);
                        if (index < 0) return;
                        event.preventDefault();
                        setSplit((current) =>
                          Math.max(
                            20,
                            Math.min(80, current + (index === 0 ? -5 : 5)),
                          ),
                        );
                      }}
                    />
                  )}
                  <div className="pane output-pane">
                    <div className="pane-title">
                      <div>
                        <span className="pane-dot output-dot" />
                        {selected.id === "diff" ? "CHANGED" : "OUTPUT"}
                      </div>
                      <div className="pane-actions">
                        {selected.id === "diff" ? (
                          <button onClick={() => editTab({ secondary: "" })}>
                            <X size={14} /> Clear
                          </button>
                        ) : (
                          <>
                            {output && (
                              <button onClick={() => void save()}>
                                {saved ? "Saved" : "Save"}
                              </button>
                            )}
                            <button
                              onClick={() => void copy()}
                              disabled={!output}
                            >
                              {copied ? (
                                <Check size={14} />
                              ) : (
                                <Copy size={14} />
                              )}{" "}
                              {copied ? "Copied" : "Copy"}
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    <div className="editor">
                      {selected.id === "diff" ? (
                        <CodeMirror
                          key={`changed-${activeId}`}
                          value={secondary}
                          height="100%"
                          theme={editorThemes[theme]}
                          extensions={language}
                          onChange={(value) => {
                            editTab({ secondary: value });
                          }}
                          placeholder="Paste changed text"
                          basicSetup={{
                            foldGutter: false,
                            searchKeymap: false,
                            highlightActiveLine: false,
                            highlightActiveLineGutter: false,
                          }}
                        />
                      ) : isPreview && output ? (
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
                          key={`output-${activeId}`}
                          value={output}
                          height="100%"
                          theme={editorThemes[theme]}
                          extensions={language}
                          editable={false}
                          placeholder="Your result appears here"
                          basicSetup={{
                            foldGutter: false,
                            searchKeymap: false,
                            highlightActiveLine: false,
                            highlightActiveLineGutter: false,
                          }}
                        />
                      )}
                    </div>
                    <div className="pane-bottom">
                      {selected.id === "diff"
                        ? `${secondary.length.toLocaleString()} characters`
                        : output
                          ? `${output.length.toLocaleString()} characters`
                          : "Ready when you are"}
                    </div>
                  </div>
                </div>
                {selected.id === "diff" && output && (
                  <div className="diff-result">
                    <div className="diff-head">
                      <span>DIFF RESULT</span>
                      <button onClick={() => void copy()}>
                        <Copy size={14} /> Copy
                      </button>
                    </div>
                    <pre>{output}</pre>
                  </div>
                )}
                {error && (
                  <div className="error" role="alert">
                    {error}
                  </div>
                )}
                <div className="workbench-footer">
                  <div>
                    <span className="status-indicator" />{" "}
                    {error
                      ? "Check your input"
                      : saved
                        ? "Output saved"
                        : input.length + secondary.length > 100_000
                          ? "Large input. Press Run to process."
                          : "All processing stays on this device"}
                  </div>
                  <button className="run-button" onClick={() => void run()}>
                    <Play size={14} fill="currentColor" />{" "}
                    {generating ? "Generate" : "Run"}{" "}
                    {hint("runTool") && <kbd>{hint("runTool")}</kbd>}
                  </button>
                </div>
              </section>
            </>
          )}
        </main>
      </div>
      {update?.updateAvailable && (
        <button
          className="update-pill"
          onClick={() =>
            void invoke("open_releases").catch((reason) =>
              patchTab(activeId, { error: String(reason) }),
            )
          }
        >
          ByteUnpack {update.latest} is available
        </button>
      )}
      {palette && (
        <div className="overlay" onMouseDown={() => setPalette(false)}>
          <div
            className="palette"
            role="dialog"
            aria-modal="true"
            aria-label="Search tools and commands"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="palette-search">
              <Search size={19} />
              <input
                ref={search}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== "Enter") return;
                  if (filtered[0]) choose(filtered[0]);
                  else if (commands[0]) {
                    setPalette(false);
                    commands[0].action();
                  }
                }}
                placeholder="Search tools and commands..."
              />
              <kbd>ESC</kbd>
            </div>
            <div className="palette-list">
              {filtered.length > 0 && (
                <div className="palette-label">Tools</div>
              )}
              {filtered.map((tool) => (
                <button key={tool.id} onClick={() => choose(tool)}>
                  <tool.icon size={17} />
                  <span>
                    <strong>{tool.name}</strong>
                    <small>{tool.description}</small>
                  </span>
                  <CornerDownLeft size={15} />
                </button>
              ))}
              {commands.length > 0 && (
                <div className="palette-label">Commands</div>
              )}
              {commands.map((command) => (
                <button
                  key={command.name}
                  onClick={() => {
                    setPalette(false);
                    command.action();
                  }}
                >
                  <CornerDownLeft size={16} />
                  <strong>{command.name}</strong>
                  {command.shortcut && <kbd>{command.shortcut}</kbd>}
                </button>
              ))}
              {!filtered.length && !commands.length && (
                <div className="no-results">No results</div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {window.location.hash === "#settings" ? <PreferencesWindow /> : <App />}
  </React.StrictMode>,
);
