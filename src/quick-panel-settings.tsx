import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

type ShortcutStatus = {
  supported: boolean;
  enabled: boolean;
  permitted: boolean;
  listening: boolean;
};

export function QuickPanelSettings() {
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
          <strong>Quick Panel</strong>
          <small>Open a floating window to format or inspect pasted text.</small>
          {error && <small role="alert">{error}</small>}
        </span>
        <button type="button" onClick={() => void invoke("open_quick_panel")
          .catch((reason) => setError(String(reason)))}>
          Open Quick Panel
        </button>
      </div>
      {status?.supported && (
        <>
          <label className="preferences-row">
            <span>
              <strong>Open Quick Panel with ⌘C twice</strong>
              <small>Hold ⌘ and press C twice to bring in selected text.</small>
              {status.enabled && !status.listening && (
                <small role="status">
                  {status.permitted
                    ? "The copy shortcut could not start. Try restarting ByteUnpack."
                    : "Allow ByteUnpack in System Settings → Privacy & Security → Input Monitoring."}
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
              <span><small>The shortcut starts after permission is granted.</small></span>
              <button type="button" disabled={pending} onClick={() => {
                setError("");
                void invoke("open_input_monitoring_settings").catch((reason) => setError(String(reason)));
              }}>
                Open System Settings
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}
