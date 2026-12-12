import { McpSettings } from "./mcp-settings";
import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n, defaultLanguage, languageOptions, normalizeLanguage, type LanguagePreference } from "./i18n";
import { emit, listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import {
  defaultShortcuts,
  normalizeShortcuts,
  type ShortcutBindings,
} from "./shortcuts";
import { ShortcutSettings } from "./shortcut-settings";
import { QuickPanelSettings } from "./quick-panel-settings";
import { FileAssociationSettings } from "./file-association-settings";
import "./preferences.css";
import { ThemePreview } from "./theme-preview";
import { version as APP_VERSION } from "../package.json";

export type Preferences = {
  language: LanguagePreference;
  theme: "system" | "light" | "dark";
  lightTheme: "paper" | "glacier" | "sand";
  darkTheme: "graphite" | "midnight" | "forest";
  fontFamily: string;
  fontSize: number;
  autoRun: boolean;
  layout: "horizontal" | "vertical" | "single";
  autoUpdate: boolean;
  restoreWorkspace: boolean;
  confirmCloseTabs: boolean;
  shortcuts: ShortcutBindings;
};

export const defaultPreferences: Preferences = {
  language: defaultLanguage,
  theme: "system",
  lightTheme: "paper",
  darkTheme: "graphite",
  fontFamily: "system",
  fontSize: 13,
  autoRun: true,
  layout: "horizontal",
  autoUpdate: true,
  restoreWorkspace: true,
  confirmCloseTabs: true,
  shortcuts: defaultShortcuts,
};

const PREFERENCES_KEY = "byteunpack-preferences";
const LEGACY_THEME_KEY = "byteunpack-theme";
const PREFERENCES_EVENT = "preferences-changed";
export const AVAILABLE_UPDATE_KEY = "byteunpack-available-update";
const UPDATE_INTERVAL = 60 * 60 * 1000;

export type UpdateResult = {
  current: string;
  latest: string | null;
  updateAvailable: boolean;
  releaseUrl: string | null;
  notes?: string | null;
  canInstall: boolean;
};

let pendingUpdateCheck: Promise<UpdateResult> | null = null;

function checkForNewRelease(): Promise<UpdateResult> {
  if (!pendingUpdateCheck) {
    pendingUpdateCheck = invoke<UpdateResult>("check_for_updates").finally(
      () => {
        pendingUpdateCheck = null;
      },
    );
  }
  return pendingUpdateCheck;
}

export function normalizePreferences(value: unknown): Preferences {
  const source =
    value && typeof value === "object" ? (value as Partial<Preferences>) : {};
  const theme = ["system", "light", "dark"].includes(source.theme ?? "")
    ? source.theme!
    : defaultPreferences.theme;
  const lightTheme = ["paper", "glacier", "sand"].includes(
    source.lightTheme ?? "",
  )
    ? source.lightTheme!
    : defaultPreferences.lightTheme;
  const darkTheme = ["graphite", "midnight", "forest"].includes(
    source.darkTheme ?? "",
  )
    ? source.darkTheme!
    : defaultPreferences.darkTheme;
  const fontFamily =
    typeof source.fontFamily === "string" &&
    source.fontFamily.trim() &&
    !/[\u0000-\u001f\u007f]/.test(source.fontFamily)
      ? source.fontFamily.trim()
      : defaultPreferences.fontFamily;
  const layout = ["horizontal", "vertical", "single"].includes(
    source.layout ?? "",
  )
    ? source.layout!
    : defaultPreferences.layout;
  const fontSize =
    typeof source.fontSize === "number" && Number.isFinite(source.fontSize)
      ? Math.min(24, Math.max(10, Math.round(source.fontSize)))
      : defaultPreferences.fontSize;
  return {
    language: normalizeLanguage(source.language),
    theme,
    lightTheme,
    darkTheme,
    fontFamily,
    fontSize,
    autoRun:
      typeof source.autoRun === "boolean"
        ? source.autoRun
        : defaultPreferences.autoRun,
    layout,
    shortcuts: normalizeShortcuts(source.shortcuts),
    restoreWorkspace:
      typeof source.restoreWorkspace === "boolean"
        ? source.restoreWorkspace
        : defaultPreferences.restoreWorkspace,
    confirmCloseTabs:
      typeof source.confirmCloseTabs === "boolean"
        ? source.confirmCloseTabs
        : defaultPreferences.confirmCloseTabs,
    autoUpdate:
      typeof source.autoUpdate === "boolean"
        ? source.autoUpdate
        : defaultPreferences.autoUpdate,
  };
}

export function editorFontCss(family: string): string {
  const legacy: Record<string, string> = {
    system: '"SFMono-Regular", Menlo, monospace',
    menlo: '"Menlo", monospace',
    monaco: '"Monaco", monospace',
    courier: '"Courier New", monospace',
  };
  if (Object.hasOwn(legacy, family)) return legacy[family];
  const escaped = family
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"');
  return `"${escaped}", monospace`;
}

export function fontIsAvailable(
  family: string,
  measure: (family: string, fallback: string) => number,
): boolean {
  return ["monospace", "serif"].some(
    (fallback) => measure(family, fallback) !== measure("", fallback),
  );
}

function webViewFontAvailable(family: string): boolean {
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return false;
  const quoted = editorFontCss(family).replace(/, monospace$/, "");
  return fontIsAvailable(quoted, (name, fallback) => {
    context.font = `72px ${name ? name + ", " : ""}${fallback}`;
    return context.measureText("mmmmmmWWWWWWiiiiii0123456789한글").width;
  });
}

const maxFontBytes = 16 * 1024 * 1024;

export function decodeFontBytes(encoded: string): Uint8Array<ArrayBuffer> {
  if (encoded.length > Math.ceil(maxFontBytes / 3) * 4) {
    throw new Error("Font file is too large");
  }
  const binary = atob(encoded);
  if (binary.length > maxFontBytes) throw new Error("Font file is too large");
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

type FontStatus = "loading" | "ready" | "unavailable";

export function useEditorFont(
  family: string,
  onStatusChange?: (status: FontStatus) => void,
): string {
  const [loadedFamily, setLoadedFamily] = useState("");

  useEffect(() => {
    let cancelled = false;
    let addedFace: FontFace | undefined;
    setLoadedFamily("");
    if (family === "system") {
      onStatusChange?.("ready");
      return;
    }
    onStatusChange?.("loading");
    const fontName =
      (
        { menlo: "Menlo", monaco: "Monaco", courier: "Courier New" } as Record<
          string,
          string
        >
      )[family] ?? family;
    void (async () => {
      try {
        const data = await invoke<string | null>("installed_font_data", {
          family: fontName,
        });
        if (cancelled) return;
        if (!data) {
          onStatusChange?.(
            webViewFontAvailable(fontName) ? "ready" : "unavailable",
          );
          return;
        }
        const face = new FontFace("ByteUnpack Editor", decodeFontBytes(data));
        await face.load();
        if (cancelled) return;
        document.fonts.add(face);
        addedFace = face;
        setLoadedFamily(family);
        onStatusChange?.("ready");
      } catch {
        if (!cancelled)
          onStatusChange?.(
            webViewFontAvailable(fontName) ? "ready" : "unavailable",
          );
      }
    })();
    return () => {
      cancelled = true;
      if (addedFace) document.fonts.delete(addedFace);
    };
  }, [family, onStatusChange]);

  return loadedFamily === family
    ? '"ByteUnpack Editor", monospace'
    : editorFontCss(family);
}

export function paletteForTheme(
  preferences: Preferences,
  resolvedTheme: "light" | "dark",
): Preferences["lightTheme"] | Preferences["darkTheme"] {
  return resolvedTheme === "light"
    ? preferences.lightTheme
    : preferences.darkTheme;
}

function readPreferences(): Preferences {
  try {
    const saved = localStorage.getItem(PREFERENCES_KEY);
    if (saved) return normalizePreferences(JSON.parse(saved));
    const oldTheme = localStorage.getItem(LEGACY_THEME_KEY);
    return normalizePreferences({
      theme: oldTheme === "light" || oldTheme === "dark" ? oldTheme : "system",
    });
  } catch {
    return defaultPreferences;
  }
}

export function usePreferences() {
  const [preferences, setPreferences] = useState<Preferences>(readPreferences);

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    const updateFromStorage = (event: StorageEvent) => {
      if (event.key === PREFERENCES_KEY) setPreferences(readPreferences());
    };
    window.addEventListener("storage", updateFromStorage);
    listen(PREFERENCES_EVENT, () => setPreferences(readPreferences()))
      .then((cleanup) => {
        if (cancelled) cleanup();
        else unlisten = cleanup;
      })
      .catch(() => {
        // Storage events continue to synchronize browser previews.
      });
    return () => {
      cancelled = true;
      unlisten?.();
      window.removeEventListener("storage", updateFromStorage);
    };
  }, []);

  const updatePreferences = useCallback((patch: Partial<Preferences>) => {
    const next = normalizePreferences({ ...readPreferences(), ...patch });
    try {
      localStorage.setItem(PREFERENCES_KEY, JSON.stringify(next));
    } catch {
      // The current window can still apply preferences when storage is unavailable.
    }
    setPreferences(next);
    void emit(PREFERENCES_EVENT).catch(() => {});
  }, []);

  return { preferences, updatePreferences };
}

function resolveTheme(theme: Preferences["theme"], systemDark: boolean) {
  return theme === "system" ? (systemDark ? "dark" : "light") : theme;
}

export function initializeWindowTheme() {
  const preferences = readPreferences();
  const theme = resolveTheme(
    preferences.theme,
    window.matchMedia("(prefers-color-scheme: dark)").matches,
  );
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.palette = paletteForTheme(
    preferences,
    theme,
  );
}

export function useResolvedTheme(
  theme: Preferences["theme"],
): "light" | "dark" {
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia("(prefers-color-scheme: dark)").matches,
  );
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const changed = (event: MediaQueryListEvent) =>
      setSystemDark(event.matches);
    setSystemDark(media.matches);
    media.addEventListener("change", changed);
    return () => media.removeEventListener("change", changed);
  }, []);
  return resolveTheme(theme, systemDark);
}

export function useAutomaticUpdates(enabled: boolean) {
  const [availableUpdate, setAvailableUpdate] = useState<UpdateResult | null | undefined>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(AVAILABLE_UPDATE_KEY) ?? "null") as UpdateResult | null;
      return saved?.current === APP_VERSION && saved.updateAvailable ? saved : undefined;
    } catch {
      return undefined;
    }
  });

  useEffect(() => {
    if (!enabled) {
      setAvailableUpdate(undefined);
      return;
    }
    let cancelled = false;
    function check() {
      void checkForNewRelease()
        .then((result) => {
          if (cancelled) return;
          const available = result.updateAvailable ? result : null;
          localStorage.setItem(AVAILABLE_UPDATE_KEY, JSON.stringify(available));
          setAvailableUpdate((previous) =>
            previous !== undefined &&
            previous?.latest === available?.latest &&
            previous?.canInstall === available?.canInstall
              ? previous
              : available,
          );
        })
        .catch(() => {});
    }
    check();
    const timer = window.setInterval(check, UPDATE_INTERVAL);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [enabled]);

  return availableUpdate;
}

export function PreferencesWindow() {
  const { t } = useI18n();
  const { preferences, updatePreferences } = usePreferences();
  const resolvedTheme = useResolvedTheme(preferences.theme);
  const activePalette = paletteForTheme(preferences, resolvedTheme);
  const [activePanel, setActivePanel] = useState<
    "appearance" | "behavior" | "associations" | "shortcuts" | "mcp"
  >("appearance");
  const [checking, setChecking] = useState(false);
  const [update, setUpdate] = useState<UpdateResult | null>(null);
  const [updateError, setUpdateError] = useState("");
  const [installedFonts, setInstalledFonts] = useState<string[]>([
    "Menlo",
    "Monaco",
    "Courier New",
  ]);
  const cancelFontEdit = useRef(false);
  const [fontInput, setFontInput] = useState(
    preferences.fontFamily === "system" ? "" : preferences.fontFamily,
  );
  const [fontStatus, setFontStatus] = useState<FontStatus>("ready");
  const previewFont = useEditorFont(preferences.fontFamily, setFontStatus);

  useEffect(() => {
    let cancelled = false;
    void invoke<string[]>("installed_font_families")
      .then((families) => {
        if (!cancelled) setInstalledFonts(families);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setFontInput(
      preferences.fontFamily === "system" ? "" : preferences.fontFamily,
    );
  }, [preferences.fontFamily]);

  function saveFont(value: string) {
    updatePreferences({ fontFamily: value.trim() || "system" });
  }

  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme;
    document.documentElement.dataset.palette = activePalette;
  }, [resolvedTheme, activePalette]);

  async function checkForUpdates() {
    setChecking(true);
    setUpdateError("");
    try {
      const result = await checkForNewRelease();
      setUpdate(result);
      localStorage.setItem(
        AVAILABLE_UPDATE_KEY,
        JSON.stringify(result.updateAvailable ? result : null),
      );
      await emit("update-checked", result);
      if (result.updateAvailable) await invoke("show_main_window");
    } catch (reason) {
      setUpdate(null);
      setUpdateError(String(reason));
    } finally {
      setChecking(false);
    }
  }

  async function openReleases() {
    try {
      await invoke("open_releases");
    } catch (reason) {
      setUpdateError(String(reason));
    }
  }

  return (
    <main className="preferences-shell">
      <header className="preferences-header" data-tauri-drag-region>
        <div data-tauri-drag-region>
          <h1>{t("Settings")}</h1>
        </div>
      </header>

      <div className="preferences-layout">
        <nav className="preferences-nav" aria-label={t("Settings sections")}>
          <button
            type="button"
            aria-current={activePanel === "appearance" ? "page" : undefined}
            onClick={() => setActivePanel("appearance")}
          >
            {t("Appearance")}
          </button>
          <button
            type="button"
            aria-current={activePanel === "behavior" ? "page" : undefined}
            onClick={() => setActivePanel("behavior")}
          >
            {t("General")}
          </button>
          {/Mac/i.test(navigator.platform) && (
            <button
              type="button"
              aria-current={activePanel === "associations" ? "page" : undefined}
              onClick={() => setActivePanel("associations")}
            >
              {t("File Associations")}
            </button>
          )}
          <button type="button" aria-current={activePanel === "mcp" ? "page" : undefined}
            onClick={() => setActivePanel("mcp")}>
            {t("MCP Server")}
          </button>
          <button
            type="button"
            aria-current={activePanel === "shortcuts" ? "page" : undefined}
            onClick={() => setActivePanel("shortcuts")}
          >
            {t("Keyboard shortcuts")}
          </button>
        </nav>
        <div className="preferences-content">
          {activePanel === "appearance" ? (
            <section
              className="preferences-section"
              aria-labelledby="appearance-title"
            >
              <h2 id="appearance-title">{t("Appearance")}</h2>
              <label className="preferences-row">
                <span>
                  <strong>{t("Language")}</strong>
                  <small>{t("Choose the language used in ByteUnpack.")}</small>
                </span>
                <select value={preferences.language} onChange={(event) =>
                  updatePreferences({ language: normalizeLanguage(event.currentTarget.value) })
                }>
                  {languageOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.value === "system" ? t("System") : option.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="preferences-row">
                <span>
                  <strong>{t("Theme")}</strong>
                  <small>{t("Follow macOS or choose a theme.")}</small>
                </span>
                <select
                  value={preferences.theme}
                  onChange={(event) =>
                    updatePreferences({
                      theme: event.target.value as Preferences["theme"],
                    })
                  }
                >
                  <option value="system">{t("System")}</option>
                  <option value="light">{t("Light")}</option>
                  <option value="dark">{t("Dark")}</option>
                </select>
              </label>
              <ThemePreview
                lightTheme={preferences.lightTheme}
                darkTheme={preferences.darkTheme}
                onChange={(patch) => updatePreferences(patch)}
              />
              <div className="preferences-row preferences-font-row">
                <span>
                  <strong>
                    <label htmlFor="editor-font">{t("Editor font")}</label>
                  </strong>
                  <small>
                    {t("Choose an installed font or enter its family name.")}
                  </small>
                </span>
                <div className="preferences-font-control">
                  <input
                    id="editor-font"
                    type="text"
                    list="installed-editor-fonts"
                    value={fontInput}
                    placeholder={t("System monospace")}
                    autoComplete="off"
                    onChange={(event) => {
                      const value = event.currentTarget.value;
                      setFontInput(value);
                      if (installedFonts.includes(value)) saveFont(value);
                    }}
                    onBlur={() => {
                      if (cancelFontEdit.current) {
                        cancelFontEdit.current = false;
                      } else {
                        saveFont(fontInput);
                      }
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") event.currentTarget.blur();
                      if (event.key === "Escape") {
                        cancelFontEdit.current = true;
                        setFontInput(
                          preferences.fontFamily === "system"
                            ? ""
                            : preferences.fontFamily,
                        );
                        event.currentTarget.blur();
                      }
                    }}
                  />
                  <datalist id="installed-editor-fonts">
                    {installedFonts.map((font) => (
                      <option key={font} value={font} />
                    ))}
                  </datalist>
                  <small
                    className="preferences-font-preview"
                    style={{
                      fontFamily:
                        fontInput === preferences.fontFamily ||
                        (!fontInput && preferences.fontFamily === "system")
                          ? previewFont
                          : editorFontCss(fontInput || "system"),
                    }}
                  >
                    {'{ "hello": "안녕하세요 0123" }'}
                  </small>
                  {fontStatus === "unavailable" &&
                    fontInput === preferences.fontFamily && (
                      <small role="status">
                        {t("Font unavailable. Using a fallback font.")}
                      </small>
                    )}
                </div>
              </div>
              <label className="preferences-row">
                <span>
                  <strong>{t("Editor font size")}</strong>
                  <small>{t("10–24 points")}</small>
                </span>
                <input
                  className="preferences-number"
                  type="number"
                  min={10}
                  max={24}
                  step={1}
                  value={preferences.fontSize}
                  onChange={(event) => {
                    const value = event.currentTarget.valueAsNumber;
                    if (Number.isFinite(value))
                      updatePreferences({ fontSize: value });
                  }}
                />
              </label>
              <label className="preferences-row">
                <span>
                  <strong>{t("Editor layout")}</strong>
                  <small>{t("Arrange input and output panes.")}</small>
                </span>
                <select
                  value={preferences.layout}
                  onChange={(event) =>
                    updatePreferences({
                      layout: event.target.value as Preferences["layout"],
                    })
                  }
                >
                  <option value="horizontal">{t("Side by side")}</option>
                  <option value="vertical">{t("Top and bottom")}</option>
                  <option value="single">{t("Single pane")}</option>
                </select>
              </label>
            </section>
          ) : activePanel === "behavior" ? (
            <section
              className="preferences-section"
              aria-labelledby="behavior-title"
            >
              <h2 id="behavior-title">{t("Behavior")}</h2>
              <QuickPanelSettings />
              <label className="preferences-row">
                <span>
                  <strong>{t("Run automatically")}</strong>
                  <small>{t("Update results as you type.")}</small>
                </span>
                <input
                  type="checkbox"
                  checked={preferences.autoRun}
                  onChange={(event) =>
                    updatePreferences({ autoRun: event.target.checked })
                  }
                />
              </label>
              <label className="preferences-row">
                <span>
                  <strong>{t("Restore tabs on launch")}</strong>
                  <small>{t("Save open tabs and their contents on this device.")}</small>
                </span>
                <input
                  type="checkbox"
                  checked={preferences.restoreWorkspace}
                  onChange={(event) =>
                    updatePreferences({ restoreWorkspace: event.target.checked })
                  }
                />
              </label>
              <label className="preferences-row">
                <span>
                  <strong>{t("Confirm before closing tabs")}</strong>
                  <small>{t("Ask before closing a tab with content.")}</small>
                </span>
                <input
                  type="checkbox"
                  checked={preferences.confirmCloseTabs}
                  onChange={(event) =>
                    updatePreferences({ confirmCloseTabs: event.target.checked })
                  }
                />
              </label>
              <label className="preferences-row">
                <span>
                  <strong>{t("Check for updates automatically")}</strong>
                  <small>{t("Check at startup and hourly while ByteUnpack is open.")}</small>
                </span>
                <input
                  type="checkbox"
                  checked={preferences.autoUpdate}
                  onChange={(event) =>
                    updatePreferences({ autoUpdate: event.target.checked })
                  }
                />
              </label>
              <div className="preferences-row">
                <span>
                  <strong>{t("Updates")}</strong>
                  <small aria-live="polite">
                    {updateError
                      ? t("Could not check for updates: {error}", { error: updateError })
                      : update?.updateAvailable
                        ? t("Version {latest} is available. You have {current}.", { latest: update.latest ?? "", current: update.current })
                        : update && !update.latest
                          ? t("No published releases found. Current version: {current}.", { current: update.current })
                          : update
                            ? t("You are up to date ({current}).", { current: update.current })
                            : t("Check GitHub for the latest release.")}
                  </small>
                </span>
                <div className="preferences-actions">
                  {update?.updateAvailable && update.releaseUrl && (
                    <button type="button" onClick={() => void openReleases()}>
                      {t("View release")}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={checking}
                    onClick={() => void checkForUpdates()}
                  >
                    {checking ? t("Checking…") : t("Check now")}
                  </button>
                </div>
              </div>
            </section>
          ) : activePanel === "associations" ? (
            <FileAssociationSettings />
          ) : activePanel === "mcp" ? (
            <McpSettings />
          ) : (
            <ShortcutSettings
              shortcuts={preferences.shortcuts}
              onChange={(shortcuts) => updatePreferences({ shortcuts })}
            />
          )}
        </div>
      </div>
    </main>
  );
}
