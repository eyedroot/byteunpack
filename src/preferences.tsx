import { useCallback, useEffect, useState } from "react";
import { emit, listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import {
  defaultShortcuts,
  normalizeShortcuts,
  type ShortcutBindings,
} from "./shortcuts";
import { ShortcutSettings } from "./shortcut-settings";
import "./preferences.css";

export type Preferences = {
  theme: "system" | "light" | "dark";
  lightTheme: "paper" | "glacier" | "sand";
  darkTheme: "graphite" | "midnight" | "forest";
  fontFamily: "system" | "menlo" | "monaco" | "courier";
  fontSize: number;
  autoRun: boolean;
  layout: "horizontal" | "vertical" | "single";
  autoUpdate: boolean;
  shortcuts: ShortcutBindings;
};

export const defaultPreferences: Preferences = {
  theme: "system",
  lightTheme: "paper",
  darkTheme: "graphite",
  fontFamily: "system",
  fontSize: 13,
  autoRun: true,
  layout: "horizontal",
  autoUpdate: true,
  shortcuts: defaultShortcuts,
};

const PREFERENCES_KEY = "byteunpack-preferences";
const LEGACY_THEME_KEY = "byteunpack-theme";
const PREFERENCES_EVENT = "preferences-changed";
const UPDATE_CHECK_KEY = "byteunpack-last-update-check";
const UPDATE_INTERVAL = 24 * 60 * 60 * 1000;

type UpdateResult = {
  current: string;
  latest: string | null;
  updateAvailable: boolean;
  releaseUrl: string | null;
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
  const fontFamily = ["system", "menlo", "monaco", "courier"].includes(
    source.fontFamily ?? "",
  )
    ? source.fontFamily!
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
    autoUpdate:
      typeof source.autoUpdate === "boolean"
        ? source.autoUpdate
        : defaultPreferences.autoUpdate,
  };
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
  return theme === "system" ? (systemDark ? "dark" : "light") : theme;
}

export function useAutomaticUpdates(enabled: boolean) {
  const [availableUpdate, setAvailableUpdate] = useState<UpdateResult | null>(
    null,
  );

  useEffect(() => {
    if (!enabled) {
      setAvailableUpdate(null);
      return;
    }
    let cancelled = false;
    function checkIfDue() {
      const lastCheck = Number(localStorage.getItem(UPDATE_CHECK_KEY) ?? "0");
      if (
        Number.isFinite(lastCheck) &&
        Date.now() - lastCheck < UPDATE_INTERVAL
      )
        return;
      void checkForNewRelease()
        .then((result) => {
          localStorage.setItem(UPDATE_CHECK_KEY, String(Date.now()));
          if (!cancelled)
            setAvailableUpdate(result.updateAvailable ? result : null);
        })
        .catch(() => {});
    }
    checkIfDue();
    const timer = window.setInterval(checkIfDue, 60 * 60 * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [enabled]);

  return availableUpdate;
}

export function PreferencesWindow() {
  const { preferences, updatePreferences } = usePreferences();
  const resolvedTheme = useResolvedTheme(preferences.theme);
  const activePalette = paletteForTheme(preferences, resolvedTheme);
  const [activePanel, setActivePanel] = useState<"general" | "shortcuts">(
    "general",
  );
  const [checking, setChecking] = useState(false);
  const [update, setUpdate] = useState<UpdateResult | null>(null);
  const [updateError, setUpdateError] = useState("");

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
      localStorage.setItem(UPDATE_CHECK_KEY, String(Date.now()));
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
          <h1>Settings</h1>
        </div>
      </header>

      <nav className="preferences-nav" aria-label="Settings sections">
        <button
          type="button"
          aria-current={activePanel === "general" ? "page" : undefined}
          onClick={() => setActivePanel("general")}
        >
          General
        </button>
        <button
          type="button"
          aria-current={activePanel === "shortcuts" ? "page" : undefined}
          onClick={() => setActivePanel("shortcuts")}
        >
          Keyboard shortcuts
        </button>
      </nav>
      <div className="preferences-content">
        {activePanel === "general" ? (
          <>
            <section
              className="preferences-section"
              aria-labelledby="appearance-title"
            >
              <h2 id="appearance-title">Appearance</h2>
              <label className="preferences-row">
                <span>
                  <strong>Theme</strong>
                  <small>Follow macOS or choose a theme.</small>
                </span>
                <select
                  value={preferences.theme}
                  onChange={(event) =>
                    updatePreferences({
                      theme: event.target.value as Preferences["theme"],
                    })
                  }
                >
                  <option value="system">System</option>
                  <option value="light">Light</option>
                  <option value="dark">Dark</option>
                </select>
              </label>
              <label className="preferences-row">
                <span>
                  <strong>Light theme</strong>
                  <small>Used when the appearance is light.</small>
                </span>
                <select
                  value={preferences.lightTheme}
                  onChange={(event) =>
                    updatePreferences({
                      lightTheme: event.target
                        .value as Preferences["lightTheme"],
                    })
                  }
                >
                  <option value="paper">Paper</option>
                  <option value="glacier">Glacier</option>
                  <option value="sand">Sand</option>
                </select>
              </label>
              <label className="preferences-row">
                <span>
                  <strong>Dark theme</strong>
                  <small>Used when the appearance is dark.</small>
                </span>
                <select
                  value={preferences.darkTheme}
                  onChange={(event) =>
                    updatePreferences({
                      darkTheme: event.target.value as Preferences["darkTheme"],
                    })
                  }
                >
                  <option value="graphite">Graphite</option>
                  <option value="midnight">Midnight</option>
                  <option value="forest">Forest</option>
                </select>
              </label>
              <label className="preferences-row">
                <span>
                  <strong>Editor font</strong>
                  <small>Font used for inputs and results.</small>
                </span>
                <select
                  value={preferences.fontFamily}
                  onChange={(event) =>
                    updatePreferences({
                      fontFamily: event.target
                        .value as Preferences["fontFamily"],
                    })
                  }
                >
                  <option value="system">System monospace</option>
                  <option value="menlo">Menlo</option>
                  <option value="monaco">Monaco</option>
                  <option value="courier">Courier</option>
                </select>
              </label>
              <label className="preferences-row">
                <span>
                  <strong>Editor font size</strong>
                  <small>10–24 points</small>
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
                  <strong>Editor layout</strong>
                  <small>Arrange input and output panes.</small>
                </span>
                <select
                  value={preferences.layout}
                  onChange={(event) =>
                    updatePreferences({
                      layout: event.target.value as Preferences["layout"],
                    })
                  }
                >
                  <option value="horizontal">Side by side</option>
                  <option value="vertical">Top and bottom</option>
                  <option value="single">Single pane</option>
                </select>
              </label>
            </section>

            <section
              className="preferences-section"
              aria-labelledby="behavior-title"
            >
              <h2 id="behavior-title">Behavior</h2>
              <label className="preferences-row">
                <span>
                  <strong>Run automatically</strong>
                  <small>Update results as you type.</small>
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
                  <strong>Check for updates automatically</strong>
                  <small>Check for a newer release once a day.</small>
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
                  <strong>Updates</strong>
                  <small aria-live="polite">
                    {updateError
                      ? `Could not check for updates: ${updateError}`
                      : update?.updateAvailable
                        ? `Version ${update.latest} is available. You have ${update.current}.`
                        : update && !update.latest
                          ? `No published releases found. Current version: ${update.current}.`
                          : update
                            ? `You are up to date (${update.current}).`
                            : "Check GitHub for the latest release."}
                  </small>
                </span>
                <div className="preferences-actions">
                  {update?.updateAvailable && update.releaseUrl && (
                    <button type="button" onClick={() => void openReleases()}>
                      View release
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={checking}
                    onClick={() => void checkForUpdates()}
                  >
                    {checking ? "Checking…" : "Check now"}
                  </button>
                </div>
              </div>
            </section>
          </>
        ) : (
          <ShortcutSettings
            shortcuts={preferences.shortcuts}
            onChange={(shortcuts) => updatePreferences({ shortcuts })}
          />
        )}
      </div>
    </main>
  );
}
