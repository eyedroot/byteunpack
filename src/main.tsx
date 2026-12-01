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
import { EditorView } from "@codemirror/view";
import {
  Check,
  ChevronRight,
  ClipboardPaste,
  Copy,
  CornerDownLeft,
  Menu,
  Moon,
  Play,
  Search,
  Sun,
  X,
} from "lucide-react";
import { suggestedTools, tools, type Tool } from "./tools";
import "./styles.css";

function App() {
  const [selectedId, setSelectedId] = useState("json");
  const [mode, setMode] = useState("format");
  const [input, setInput] = useState("");
  const [secondary, setSecondary] = useState("");
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [palette, setPalette] = useState(false);
  const [query, setQuery] = useState("");
  const [copied, setCopied] = useState(false);
  const [sidebar, setSidebar] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">(() =>
    localStorage.getItem("byteunpack-theme") === "light" ? "light" : "dark",
  );
  const [autoRun, setAutoRun] = useState(true);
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
  const generating = selected.id === "ids" && mode !== "decode";
  const language =
    selected.id === "json"
      ? [json(), EditorView.lineWrapping]
      : [EditorView.lineWrapping];

  const choose = useCallback((tool: Tool, preferredMode?: string) => {
    sequence.current += 1;
    setSelectedId(tool.id);
    setMode(preferredMode ?? tool.modes[0].value);
    setOutput("");
    setError("");
    setPalette(false);
    setQuery("");
    setSidebar(false);
    setSuggestions([]);
  }, []);

  const run = useCallback(async () => {
    const current = ++sequence.current;
    setError("");
    try {
      const result = await invoke<string>("run_tool", {
        tool: selectedId,
        input,
        options: { mode, secondary },
      });
      if (current === sequence.current) setOutput(result);
    } catch (reason) {
      if (current === sequence.current) {
        setOutput("");
        setError(String(reason));
      }
    }
  }, [selectedId, input, secondary, mode]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("byteunpack-theme", theme);
  }, [theme]);

  useEffect(() => {
    if (
      !autoRun ||
      generating ||
      (!input && (selectedId !== "diff" || !secondary)) ||
      input.length + secondary.length > 100_000
    ) {
      sequence.current += 1;
      if (!input && (selectedId !== "diff" || !secondary) && !generating) {
        setOutput("");
        setError("");
      }
      return;
    }
    const timer = window.setTimeout(() => {
      void run();
    }, 300);
    return () => {
      clearTimeout(timer);
      sequence.current += 1;
    };
  }, [run, autoRun, generating, input, secondary, selectedId]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.isComposing) return;

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        event.stopPropagation();
        setPalette((open) => !open);
        setQuery("");
      } else if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        void run();
      } else if (event.key === "Escape") {
        setPalette(false);
        setSidebar(false);
      }
    }
    // Handle app shortcuts before CodeMirror processes Enter.
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [run]);
  useEffect(() => {
    if (palette) search.current?.focus();
  }, [palette]);

  async function paste() {
    try {
      const value = await readText();
      sequence.current += 1;
      setInput(value);
      setOutput("");
      setSuggestions(suggestedTools(value));
      setError("");
    } catch (reason) {
      setError(`Could not read clipboard: ${String(reason)}`);
    }
  }
  async function copy() {
    try {
      await writeText(output);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch (reason) {
      setError(`Could not copy result: ${String(reason)}`);
    }
  }
  function changeMode(value: string) {
    sequence.current += 1;
    setMode(value);
    setOutput("");
    setError("");
  }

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
            <kbd>⌘ K</kbd>
          </button>
          <button
            className="icon-button"
            aria-label={theme === "dark" ? "Use light theme" : "Use dark theme"}
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          >
            {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
          </button>
        </div>
      </header>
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
        <main className="main">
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
          </div>
          <section className="workbench">
            <div className="toolbar">
              <div className="modes" role="group" aria-label="Operation">
                {selected.modes.map((item) => (
                  <button
                    key={item.value}
                    className={mode === item.value ? "selected" : ""}
                    onClick={() => changeMode(item.value)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <label className="auto-toggle">
                <input
                  type="checkbox"
                  checked={autoRun}
                  onChange={(event) => setAutoRun(event.target.checked)}
                />
                <span className="switch" /> Auto run
              </label>
            </div>
            {suggestions.length > 0 && (
              <div className="suggestions">
                <span>Looks like</span>
                {suggestions.map((id) => (
                  <button
                    key={id}
                    onClick={() =>
                      choose(
                        tools.find((tool) => tool.id === id)!,
                        id === "base64" ? "decode" : undefined,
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
            <div className="panes">
              <div className="pane">
                <div className="pane-title">
                  <div>
                    <span className="pane-dot input-dot" />
                    {selected.id === "diff" ? "ORIGINAL" : "INPUT"}
                  </div>
                  <div className="pane-actions">
                    <button onClick={() => void paste()}>
                      <ClipboardPaste size={14} /> Paste
                    </button>
                    <button
                      onClick={() => {
                        sequence.current += 1;
                        setInput("");
                        setOutput("");
                        setError("");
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
                    value={input}
                    height="100%"
                    theme={theme}
                    extensions={language}
                    onChange={(value) => {
                      sequence.current += 1;
                      setInput(value);
                      setOutput("");
                      setError("");
                    }}
                    placeholder={selected.placeholder}
                    basicSetup={{
                      foldGutter: false,
                      highlightActiveLine: false,
                      highlightActiveLineGutter: false,
                    }}
                  />
                </div>
                <div className="pane-bottom">
                  {input.length.toLocaleString()} characters
                </div>
              </div>
              <div className="pane">
                <div className="pane-title">
                  <div>
                    <span className="pane-dot output-dot" />
                    {selected.id === "diff" ? "CHANGED" : "OUTPUT"}
                  </div>
                  <div className="pane-actions">
                    {selected.id === "diff" ? (
                      <button
                        onClick={() => {
                          sequence.current += 1;
                          setSecondary("");
                          setOutput("");
                          setError("");
                        }}
                      >
                        <X size={14} /> Clear
                      </button>
                    ) : (
                      <button onClick={() => void copy()} disabled={!output}>
                        {copied ? <Check size={14} /> : <Copy size={14} />}{" "}
                        {copied ? "Copied" : "Copy"}
                      </button>
                    )}
                  </div>
                </div>
                <div className="editor">
                  {selected.id === "diff" ? (
                    <CodeMirror
                      value={secondary}
                      height="100%"
                      theme={theme}
                      extensions={language}
                      onChange={(value) => {
                        sequence.current += 1;
                        setSecondary(value);
                        setOutput("");
                        setError("");
                      }}
                      placeholder="Paste changed text"
                      basicSetup={{
                        foldGutter: false,
                        highlightActiveLine: false,
                        highlightActiveLineGutter: false,
                      }}
                    />
                  ) : (
                    <CodeMirror
                      value={output}
                      height="100%"
                      theme={theme}
                      extensions={language}
                      editable={false}
                      placeholder="Your result appears here"
                      basicSetup={{
                        foldGutter: false,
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
                  : input.length + secondary.length > 100_000
                    ? "Large input. Press Run to process."
                    : "All processing stays on this device"}
              </div>
              <button className="run-button" onClick={() => void run()}>
                <Play size={14} fill="currentColor" />{" "}
                {generating ? "Generate" : "Run"} <kbd>⌘ ↵</kbd>
              </button>
            </div>
          </section>
        </main>
      </div>
      {palette && (
        <div className="overlay" onMouseDown={() => setPalette(false)}>
          <div
            className="palette"
            role="dialog"
            aria-modal="true"
            aria-label="Find a tool"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="palette-search">
              <Search size={19} />
              <input
                ref={search}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && filtered[0]) choose(filtered[0]);
                }}
                placeholder="Search tools..."
              />
              <kbd>ESC</kbd>
            </div>
            <div className="palette-label">TOOLS</div>
            <div className="palette-list">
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
              {!filtered.length && (
                <div className="no-results">No tools found</div>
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
    <App />
  </React.StrictMode>,
);
