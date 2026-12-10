import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useI18n } from "./i18n";

type ShortcutStatus = {
  supported: boolean;
  enabled: boolean;
  permitted: boolean;
  listening: boolean;
};

export function QuickPanelSettings() {
  const { t } = useI18n();
  const [status, setStatus] = useState<ShortcutStatus | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const refresh = useCallback(() => {
    void invoke<ShortcutStatus>("quick_panel_shortcut_status")
      .then(setStatus)
      .catch((reason) => setError(String(reason)));
  }, []);

  useEffect(() => {
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refresh]);

  async function changeShortcut(enabled: boolean) {
    setPending(true);
    setError("");
    try {
      setStatus(await invoke<ShortcutStatus>("set_quick_panel_shortcut", { enabled }));
    } catch (reason) {
      setError(String(reason));
      refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <div className="preferences-row">
        <span>
          <strong>{t("Quick Panel")}</strong>
          <small>{t("Open a floating window to format or inspect pasted text.")}</small>
          {error && <small role="alert">{error}</small>}
        </span>
        <button type="button" onClick={() => void invoke("open_quick_panel")
          .catch((reason) => setError(String(reason)))}>
          {t("Open Quick Panel")}
        </button>
      </div>
      {status?.supported && (
        <>
          <label className="preferences-row">
            <span>
              <strong>{t("Open Quick Panel with ⌘C twice")}</strong>
              <small>{t("Hold ⌘ and press C twice to bring in selected text.")}</small>
              {status.enabled && !status.listening && (
                <small role="status">
                  {status.permitted
                    ? t("The copy shortcut could not start. Try restarting ByteUnpack.")
                    : t("Allow ByteUnpack in System Settings → Privacy & Security → Input Monitoring.")}
                </small>
              )}
            </span>
            <input
              type="checkbox"
              checked={status.enabled}
              disabled={pending}
              onChange={(event) => void changeShortcut(event.target.checked)}
            />
          </label>
          {status.enabled && !status.permitted && (
            <div className="preferences-row">
              <span><small>{t("The shortcut starts after permission is granted.")}</small></span>
              <button type="button" disabled={pending} onClick={() => {
                setError("");
                void invoke("open_input_monitoring_settings").catch((reason) => setError(String(reason)));
              }}>
                {t("Open System Settings")}
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}
