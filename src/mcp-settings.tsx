import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { Button } from "./design-system/components";
import { useI18n } from "./i18n";
import "./mcp-settings.css";

type Client = { id: string; name: string; path: string; installed: boolean; error: string | null };
type Status = { enabled: boolean; command: string; clients: Client[] };

export function McpSettings() {
  const { t } = useI18n();
  const [status, setStatus] = useState<Status | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const mounted = useRef(false);
  const changing = useRef(false);
  const revision = useRef(0);

  const refresh = useCallback(async () => {
    const current = ++revision.current;
    try {
      const result = await invoke<Status>("mcp_status");
      if (mounted.current && current === revision.current) {
        setStatus(result);
        setError("");
      }
    } catch (reason) {
      if (mounted.current && current === revision.current) setError(String(reason));
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    const focus = () => { if (!changing.current) void refresh(); };
    window.addEventListener("focus", focus);
    return () => {
      mounted.current = false;
      revision.current++;
      window.removeEventListener("focus", focus);
    };
  }, [refresh]);

  async function change(command: string, args: Record<string, unknown>) {
    if (changing.current) return;
    changing.current = true;
    revision.current++;
    setPending(true);
    setError("");
    try {
      const result = await invoke<Status>(command, args);
      if (mounted.current) setStatus(result);
    } catch (reason) {
      if (mounted.current) setError(String(reason));
    } finally {
      changing.current = false;
      if (mounted.current) setPending(false);
    }
  }

  const configuration = status ? JSON.stringify({
    mcpServers: { byteunpack: { command: status.command, args: ["--mcp"] } },
  }, null, 2) : "";

  async function copyConfiguration() {
    if (!status) return;
    try {
      await writeText(configuration);
      setCopied(true);
    } catch (reason) {
      setError(String(reason));
    }
  }

  return (
    <section className="preferences-section mcp-settings" aria-labelledby="mcp-settings-title">
      <h2 id="mcp-settings-title">{t("MCP Server")}</h2>
      <p>{t("Connect AI agents to ByteUnpack's local transformation tools.")}</p>
      {error && <p className="mcp-error" role="alert">{error}</p>}
      {!status ? (
        error
          ? <Button variant="outlined" onClick={() => void refresh()}>{t("Retry")}</Button>
          : <p role="status">{t("Loading MCP settings…")}</p>
      ) : (
        <>
          <label className="preferences-row">
            <span>
              <strong>{t("Enable MCP server")}</strong>
              <small>{t("Allow connected agents to run ByteUnpack tools on this device.")}</small>
            </span>
            <input type="checkbox" checked={status.enabled} disabled={pending}
              onChange={(event) => void change("set_mcp_enabled", { enabled: event.target.checked })} />
          </label>
          <h3>{t("Agent integrations")}</h3>
          <p>{t("Install for your user account, then restart the agent to connect.")}</p>
          <div className="mcp-clients">
            {status.clients.map((client) => (
              <div className="preferences-row" key={client.id}>
                <span>
                  <strong>{client.name}</strong>
                  <small>{t(client.installed ? "Installed" : "Not installed")}</small>
                  <small className="mcp-path" dir="ltr">{client.path}</small>
                  {client.error && <small className="mcp-error" role="alert">{client.error}</small>}
                </span>
                <Button variant="outlined" disabled={pending || !!client.error}
                  aria-label={t(client.installed ? "Remove {name}" : "Install {name}", { name: client.name })}
                  onClick={() => void change("set_mcp_installed", { id: client.id, installed: !client.installed })}>
                  {t(client.installed ? "Remove" : "Install")}
                </Button>
              </div>
            ))}
          </div>
          <div className="mcp-manual">
            <h3>{t("Other MCP clients")}</h3>
            <p>{t("Copy the configuration for another stdio-compatible agent.")}</p>
            <pre dir="ltr">{configuration}</pre>
            <Button variant="outlined" onClick={() => void copyConfiguration()}>{t(copied ? "Copied" : "Copy configuration")}</Button>
          </div>
        </>
      )}
    </section>
  );
}
