import { useState, type KeyboardEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useI18n } from "./i18n";
import {
  bindingFromEvent,
  defaultShortcuts,
  displayShortcut,
  nativeShortcut,
  shortcutDefinitions,
  validateShortcut,
  type ShortcutAction,
  type ShortcutBindings,
} from "./shortcuts";

type ShortcutSettingsProps = {
  shortcuts: ShortcutBindings;
  onChange: (shortcuts: ShortcutBindings) => void;
};

type SetGlobalShortcut = (binding: string | null) => Promise<unknown>;

export async function applyShortcutChange(
  shortcuts: ShortcutBindings,
  action: ShortcutAction,
  binding: string | null,
  setGlobalShortcut: SetGlobalShortcut,
): Promise<ShortcutBindings> {
  const problem = validateShortcut(action, binding, shortcuts);
  if (problem) throw new Error(problem);
  if (action === "showApp") {
    await setGlobalShortcut(nativeShortcut(binding));
  }
  return { ...shortcuts, [action]: binding };
}

export async function restoreDefaultShortcuts(
  setGlobalShortcut: SetGlobalShortcut,
): Promise<ShortcutBindings> {
  await setGlobalShortcut(nativeShortcut(defaultShortcuts.showApp));
  return { ...defaultShortcuts };
}

export function ShortcutSettings({
  shortcuts,
  onChange,
}: ShortcutSettingsProps) {
  const { t } = useI18n();
  const [recording, setRecording] = useState<ShortcutAction | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");

  const setGlobalShortcut = (shortcut: string | null) =>
    invoke("set_activation_shortcut", { shortcut });

  async function assign(action: ShortcutAction, binding: string | null) {
    setError("");
    setNotice("");
    setPending(true);
    try {
      const next = await applyShortcutChange(
        shortcuts,
        action,
        binding,
        setGlobalShortcut,
      );
      onChange(next);
      setRecording(null);
      setNotice(binding ? t("Shortcut saved.") : t("Shortcut cleared."));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setPending(false);
    }
  }

  async function reset() {
    setError("");
    setNotice("");
    setRecording(null);
    setPending(true);
    try {
      onChange(await restoreDefaultShortcuts(setGlobalShortcut));
      setNotice(t("Shortcuts restored to defaults."));
    } catch (reason) {
      setError(t("Could not restore shortcuts: {error}", { error: String(reason) }));
    } finally {
      setPending(false);
    }
  }

  function record(
    event: KeyboardEvent<HTMLInputElement>,
    action: ShortcutAction,
  ) {
    if (recording !== action || pending) return;
    event.stopPropagation();
    if (
      event.key === "Tab" &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey
    ) {
      setRecording(null);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      setRecording(null);
      setError("");
      event.currentTarget.blur();
      return;
    }
    if (
      event.key === "Backspace" &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey &&
      !event.shiftKey
    ) {
      event.preventDefault();
      void assign(action, null);
      return;
    }
    event.preventDefault();
    const binding = bindingFromEvent(event.nativeEvent);
    if (binding) void assign(action, binding);
  }

  const groups = [...new Set(shortcutDefinitions.map((item) => item.group))];

  return (
    <section className="shortcut-settings" aria-labelledby="shortcuts-title">
      <div className="shortcut-heading">
        <div>
          <h2 id="shortcuts-title">{t("Keyboard shortcuts")}</h2>
          <p>
            {t("Click a shortcut and press a key combination. Press Escape to cancel.")}
          </p>
        </div>
        <button type="button" onClick={() => void reset()} disabled={pending}>
          {t("Reset")}
        </button>
      </div>
      <p
        className="shortcut-feedback"
        role={error ? "alert" : "status"}
        aria-live="polite"
      >
        {error || notice}
      </p>
      {groups.map((group) => (
        <section className="shortcut-group" key={group} aria-label={t(group)}>
          <h3>{t(group)}</h3>
          {shortcutDefinitions
            .filter((item) => item.group === group)
            .map((item) => (
              <div className="shortcut-row" key={item.id}>
                <label htmlFor={`shortcut-${item.id}`}>
                  {t(item.label)}
                  {item.scope === "global" && <small>{t("Global")}</small>}
                </label>
                <div className="shortcut-controls">
                  <input
                    id={`shortcut-${item.id}`}
                    type="text"
                    dir="ltr"
                    readOnly
                    value={
                      recording === item.id
                        ? ""
                        : displayShortcut(shortcuts[item.id])
                    }
                    placeholder={
                      recording === item.id ? t("Press shortcut…") : t("Click to set")
                    }
                    disabled={pending}
                    aria-describedby={
                      recording === item.id
                        ? "shortcut-instructions"
                        : undefined
                    }
                    onFocus={() => {
                      setRecording(item.id);
                      setError("");
                      setNotice("");
                    }}
                    onClick={() => {
                      setRecording(item.id);
                      setError("");
                      setNotice("");
                    }}
                    onBlur={() =>
                      setRecording((current) =>
                        current === item.id ? null : current,
                      )
                    }
                    onKeyDown={(event) => record(event, item.id)}
                  />
                  <button
                    type="button"
                    onClick={() => void assign(item.id, null)}
                    disabled={pending || shortcuts[item.id] === null}
                    aria-label={t("Clear {name} shortcut", { name: t(item.label) })}
                  >
                    {t("Clear")}
                  </button>
                </div>
              </div>
            ))}
        </section>
      ))}
      <p id="shortcut-instructions" className="shortcut-instructions">
        {t("Press Backspace to clear a shortcut, or use the Clear button.")}
      </p>
    </section>
  );
}
