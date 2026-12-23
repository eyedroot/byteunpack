import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { EditorView } from "@codemirror/view";
import CodeMirror from "@uiw/react-codemirror";
import { Check, Copy, Play, X } from "lucide-react";
import { Button, IconButton } from "./design-system/components";
import { editorLanguage } from "./editor-language";
import { editorThemes } from "./editor-theme";
import { editorFontCss, paletteForTheme, usePreferences, useResolvedTheme } from "./preferences";
import { detectQuickTool, quickAutoRunLimit, quickTools } from "./quick-classifier";
import { secondaryInput } from "./tool-options";
import { useI18n } from "./i18n";
import { useEditorLocalization } from "./editor-search";
import "./quick-panel.css";

const editorSetup = {
  foldGutter: false,
  highlightActiveLine: false,
  highlightActiveLineGutter: false,
};

const minPaneShare = 30;
const maxPaneShare = 100 - minPaneShare;

function clampPaneShare(value: number) {
  return Math.min(maxPaneShare, Math.max(minPaneShare, value));
}

export function QuickPanel() {
  const { t, direction, formatNumber } = useI18n();
  const localizedEditor = useEditorLocalization();
  const { preferences } = usePreferences();
  const theme = useResolvedTheme(preferences.theme);
  const [input, setInput] = useState("");
  const [choice, setChoice] = useState("auto");
  const [mode, setMode] = useState("");
  const [output, setOutput] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const narrowWindow = useMemo(() => window.matchMedia("(max-width: 520px)"), []);
  const [stacked, setStacked] = useState(narrowWindow.matches);
  const widthShare = useState(50);
  const heightShare = useState(50);
  const [inputPaneShare, setInputPaneShare] = stacked ? heightShare : widthShare;
  useEffect(() => {
    const updateLayout = () => setStacked(narrowWindow.matches);
    narrowWindow.addEventListener("change", updateLayout);
    updateLayout();
    return () => narrowWindow.removeEventListener("change", updateLayout);
  }, [narrowWindow]);

  const panes = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView | null>(null);
  const generation = useRef(0);
  const copiedTimer = useRef<number | undefined>(undefined);
  const detected = useMemo(() => detectQuickTool(input), [input]);
  const tool = quickTools.find((item) => item.id === (choice === "auto" ? detected : choice));
  const actualMode = tool?.modes.some((item) => item.value === mode)
    ? mode
    : tool?.modes[0].value ?? "";
  const inputExtensions = useMemo(() => [
    EditorView.lineWrapping,
    EditorView.contentAttributes.of({ "aria-label": t("Quick Panel input") }),
    ...localizedEditor,
    ...(tool ? editorLanguage(tool.id, actualMode, "input") : []),
  ], [tool, actualMode, t, localizedEditor]);
  const outputExtensions = useMemo(() => [
    EditorView.lineWrapping,
    EditorView.contentAttributes.of({ "aria-label": t("Quick Panel output") }),
    ...localizedEditor,
    ...(tool ? editorLanguage(tool.id, actualMode, "output") : []),
  ], [tool, actualMode, t, localizedEditor]);
  const detectedTool = quickTools.find((item) => item.id === detected);
  const detectionLabel = detectedTool ? ` · ${t(detectedTool.name)}` : "";
  const canRun = Boolean(tool && input.trim());
  const largeInput = input.length > quickAutoRunLimit;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.palette = paletteForTheme(preferences, theme);
  }, [preferences, theme]);

  const changeInput = useCallback((value: string) => {
    generation.current++;
    setInput(value);
  }, []);

  const accept = useCallback((value: string) => {
    changeInput(value);
    setChoice("auto");
    setMode("");
    setOutput(null);
    setError("");
    editor.current?.focus();
  }, [changeInput]);

  useEffect(() => {
    let active = true;
    let dispose: (() => void) | undefined;
    const takeInput = async () => {
      const value = await invoke<string | null>("take_quick_panel_input");
      if (active && value !== null) accept(value);
    };
    const reportError = (reason: unknown) => {
      if (active) setError(String(reason));
    };

    void listen("quick-panel-input", () => void takeInput().catch(reportError))
      .then((unlisten) => {
        if (!active) {
          unlisten();
          return;
        }
        dispose = unlisten;
        return takeInput();
      })
      .catch(reportError);

    return () => {
      active = false;
      dispose?.();
    };
  }, [accept]);

  const hide = useCallback(() => {
    void invoke("hide_quick_panel").catch((reason) => setError(String(reason)));
  }, []);

  useEffect(() => {
    const focusInput = () => editor.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      hide();
    };
    window.addEventListener("focus", focusInput);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("focus", focusInput);
      window.removeEventListener("keydown", onKeyDown);
      window.clearTimeout(copiedTimer.current);
    };
  }, [hide]);

  const run = useCallback(async () => {
    if (!tool || !canRun) return;
    const request = ++generation.current;
    setError("");
    try {
      const result = await invoke<string>("run_tool", {
        tool: tool.id,
        input,
        options: {
          mode: actualMode,
          secondary: secondaryInput(tool.id, actualMode, {}, ""),
        },
      });
      if (generation.current === request) setOutput(result);
    } catch (reason) {
      if (generation.current !== request) return;
      setOutput(null);
      setError(String(reason));
    }
  }, [actualMode, input, tool, canRun]);

  useEffect(() => {
    generation.current++;
    setOutput(null);
    setError("");
    setCopied(false);
    if (!canRun || largeInput) return;
    const timer = window.setTimeout(() => void run(), 250);
    return () => window.clearTimeout(timer);
  }, [run, canRun, largeInput]);

  async function copy() {
    if (output === null) return;
    try {
      await writeText(output);
      setCopied(true);
      window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setCopied(false), 1500);
    } catch (reason) {
      setError(String(reason));
    }
  }

  function moveDivider(event: PointerEvent<HTMLDivElement>) {
    if (!panes.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const bounds = panes.current.getBoundingClientRect();
    const divider = event.currentTarget.getBoundingClientRect();
    const thickness = stacked ? divider.height : divider.width;
    const available = (stacked ? bounds.height : bounds.width) - thickness;
    if (available <= 0) return;
    const offset = stacked ? event.clientY - bounds.top
      : direction === "rtl" ? bounds.right - event.clientX : event.clientX - bounds.left;
    setInputPaneShare(clampPaneShare(100 * (offset - thickness / 2) / available));
  }

  return (
    <main
      className="quick-panel"
      style={{
        "--editor-font": editorFontCss(preferences.fontFamily),
        "--editor-font-size": `${preferences.fontSize}px`,
      } as CSSProperties}
    >
      <header className="quick-header" data-tauri-drag-region>
        <div className="quick-title" data-tauri-drag-region>
          <img src="/update-icon.png" alt="" draggable={false} data-tauri-drag-region />
          <h1 data-tauri-drag-region>{t("Quick Panel")}</h1>
        </div>
        <IconButton aria-label={t("Close Quick Panel")} onClick={hide}><X /></IconButton>
      </header>
      <div className="quick-toolbar">
        <label>
          <span>{t("Tool")}</span>
          <select value={choice} onChange={(event) => {
            generation.current++;
            setChoice(event.target.value);
            setMode("");
          }}>
            <option value="auto">{t("Auto detect")}{detectionLabel}</option>
            {quickTools.map((item) => (
              <option key={item.id} value={item.id}>{t(item.name)}</option>
            ))}
          </select>
        </label>
        {tool && tool.modes.length > 1 && (
          <label>
            <span>{t("Operation")}</span>
            <select value={actualMode} onChange={(event) => {
              generation.current++;
              setMode(event.target.value);
            }}>
              {tool.modes.map((item) => (
                <option key={item.value} value={item.value}>{t(item.label)}</option>
              ))}
            </select>
          </label>
        )}
        <Button variant="primary" onClick={() => void run()} disabled={!canRun}>
          <Play /> {t("Run")}
        </Button>
      </div>
      <div
        ref={panes}
        className="quick-editors"
        data-stacked={stacked}
        style={{
          "--quick-input-share": `${inputPaneShare}fr`,
          "--quick-output-share": `${100 - inputPaneShare}fr`,
        } as CSSProperties}
      >
        <section className="quick-pane quick-input-pane" aria-label={t("Input")}>
          <div className="quick-pane-title">
            <strong>{t("Input")}</strong>
            <span>{t("{count} characters", { count: formatNumber(input.length) })}</span>
          </div>
          <CodeMirror
            value={input}
            height="100%"
            theme={editorThemes[theme]}
            extensions={inputExtensions}
            onChange={changeInput}
            onCreateEditor={(view) => { editor.current = view; }}
            placeholder={t("Paste text to detect its format")}
            autoFocus
            basicSetup={editorSetup}
          />
        </section>
        <div
          className="split-handle quick-divider"
          role="separator"
          tabIndex={0}
          aria-label={t("Resize Quick Panel panes")}
          aria-orientation={stacked ? "horizontal" : "vertical"}
          aria-valuemin={minPaneShare}
          aria-valuemax={maxPaneShare}
          aria-valuenow={Math.round(inputPaneShare)}
          onPointerDown={(event) => {
            if (event.button === 0) event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={moveDivider}
          onKeyDown={(event) => {
            const [decrease, increase] = stacked ? ["ArrowUp", "ArrowDown"]
              : direction === "rtl" ? ["ArrowRight", "ArrowLeft"] : ["ArrowLeft", "ArrowRight"];
            if (event.key !== decrease && event.key !== increase) return;
            event.preventDefault();
            const step = event.key === decrease ? -5 : 5;
            setInputPaneShare((share) => clampPaneShare(share + step));
          }}
        />
        <section className="quick-pane quick-output-pane" aria-label={t("Output")}>
          <div className="quick-pane-title">
            <strong>{t("Output")}</strong>
            <Button onClick={() => void copy()} disabled={output === null}>
              {copied ? <Check /> : <Copy />}{copied ? t("Copied") : t("Copy")}
            </Button>
          </div>
          <CodeMirror
            value={output ?? ""}
            height="100%"
            theme={editorThemes[theme]}
            extensions={outputExtensions}
            editable={false}
            readOnly
            placeholder={choice === "auto" && input && !tool
              ? t("Choose a tool above to process this text")
              : t("The result appears here")}
            basicSetup={editorSetup}
          />
        </section>
      </div>
      {error && <div role="alert" className="quick-error">{error}</div>}
      {largeInput && <div className="quick-hint">{t("Large input · select a tool and press Run")}</div>}
    </main>
  );
}
