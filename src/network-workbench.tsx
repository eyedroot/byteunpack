import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type RefObject } from "react";
import { Channel, invoke } from "@tauri-apps/api/core";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { Check, Copy, Play, Square, Trash2 } from "lucide-react";
import { Button, SegmentedControl } from "./design-system/components";
import { useI18n } from "./i18n";
import { ToolIcon } from "./tool-icon";
import { tools } from "./tools";
import type { WorkspaceTab } from "./workspace-tabs";
import { PingResults } from "./ping-results";
import { updatePingRun, type PingRun } from "./ping-history";
import { addNetworkRun, readNetworkHistory, type NetworkRun } from "./network-history";
import { NetworkResults } from "./network-results";
import "./network-workbench.css";

type NetworkResult = { output: string; elapsedMs: number };
type NetworkWorkbenchProps = {
  tab: WorkspaceTab;
  onEdit: (patch: Partial<WorkspaceTab>) => void;
  onResult: (patch: Partial<WorkspaceTab>) => void;
  runHint: string;
  runButtonRef?: RefObject<HTMLButtonElement | null>;
};

const intervals = [0, 5, 10, 30, 60];

const maxPingRuns = 30;

function readPingHistory(tab: WorkspaceTab): PingRun[] {
  if (tab.toolId !== "ping") return [];
  const history = tab.parameters.pingHistory;
  if (typeof history === "string") {
    try {
      const runs: PingRun[] = JSON.parse(history);
      if (Array.isArray(runs) && runs.length && runs.every((run) =>
        typeof run?.raw === "string" && typeof run.host === "string" && Array.isArray(run.replies)
      )) return runs;
    } catch {
      // Older workspaces may have only the original command output.
    }
  }
  return tab.output ? [updatePingRun(undefined, "legacy", tab.input, tab.output, "stopped", 0)] : [];
}

export function NetworkWorkbench({ tab, onEdit, onResult, runButtonRef, runHint }: NetworkWorkbenchProps) {
  const { t, locale } = useI18n();
  const formId = useId();
  const tool = tools.find((item) => item.id === tab.toolId);
  const isPing = tab.toolId === "ping";
  const [view, setView] = useState<"History" | "Raw">("History");
  const history = useMemo(() => readPingHistory(tab), [tab.toolId, tab.parameters, tab.output, tab.input]);
  const isDns = tab.toolId === "dns-lookup";
  const isSpeed = tab.toolId === "speed-test";
  const [running, setRunning] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [duration, setDuration] = useState<number>();
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const operation = useRef<{ canceled: boolean; requestId: string | null; timer: number | null } | null>(null);
  const runs = useMemo(() => readNetworkHistory(tab), [tab.toolId, tab.parameters, tab.output, tab.input, tab.modified, tab.outputMode]);
  const savedRuns = useRef(runs);
  const interval = Number(tab.parameters.interval ?? 0);

  useEffect(() => {
    savedRuns.current = runs;
  }, [runs]);

  function cancelRequest() {
    const current = operation.current;
    if (!current) return;
    current.canceled = true;
    operation.current = null;
    if (current.timer !== null) window.clearTimeout(current.timer);
    if (current.requestId) void invoke("network_cancel", { requestId: current.requestId }).catch(() => {});
  }

  useEffect(() => cancelRequest, [tab.id, tab.toolId]);

  function stop() {
    cancelRequest();
    setWaiting(false);
    setRunning(false);
  }

  function start(event?: FormEvent) {
    event?.preventDefault();
    if (operation.current || (!isSpeed && !tab.input.trim())) return;
    const current = { canceled: false, requestId: null as string | null, timer: null as number | null };
    operation.current = current;
    setRunning(true);
    setWaiting(false);
    if (isPing) {
      setDuration(undefined);
      setCopyState("idle");
    }
    onResult({ error: "" });
    const host = tab.input.trim();
    const record = isDns ? tab.mode || "A" : "";
    const short = isDns && tab.parameters.short !== false;
    const repeatSeconds = isDns && intervals.includes(interval) ? interval : 0;

    async function execute() {
      if (current.canceled) return;
      setWaiting(false);
      const requestId = crypto.getRandomValues(new Uint32Array(4)).join("-");
      current.requestId = requestId;
      const startedAt = Date.now();
      function publishResult(raw: string, status: NetworkRun["status"], elapsedMs?: number) {
        const run: NetworkRun = {
          id: requestId, host, record, short, startedAt, raw, elapsedMs,
          status: status === "running" ? "stopped" : status,
        };
        const next = addNetworkRun(savedRuns.current, run);
        savedRuns.current = next;
        const output = next.length === 1 ? raw || t("No answers") : next.map((entry) => {
          const time = entry.startedAt ? new Date(entry.startedAt).toLocaleString(locale) : "—";
          const heading = [time, entry.host, entry.record].filter(Boolean).join(" · ");
          return `[${heading}]\n${entry.raw || t("No answers")}`;
        }).join("\n\n");
        setCopyState("idle");
        onResult({
          output, outputMode: status === "error" ? "error" : record, modified: false, error: "",
          parameters: { ...tab.parameters, networkHistory: JSON.stringify(next) },
        });
      }
      let ping: PingRun | undefined;
      function publishPing(text: string, status: PingRun["status"]) {
        ping = updatePingRun(ping, requestId, host, text, status, Date.now());
        const saved = ping.status === "running" ? { ...ping, status: "stopped" } : ping;
        const runs = [saved, ...history].slice(0, maxPingRuns);
        const raw = runs.length === 1 ? ping.raw.trimEnd() : runs.map((run) => {
          const time = run.startedAt ? new Date(run.startedAt).toLocaleString(locale) : "—";
          return `[${time} · ${run.host}]\n${run.raw}`;
        }).join("\n\n");
        setCopyState("idle");
        onResult({
          output: raw,
          parameters: { ...tab.parameters, pingHistory: JSON.stringify(runs) },
          modified: false,
          error: "",
        });
      }
      if (isPing) publishPing("", "running");
      let result: string;
      let elapsedMs: number | undefined;
      let failed = false;
      try {
        const onProgress = new Channel<string>();
        if (isPing || tab.toolId === "traceroute") {
          onProgress.onmessage = (text) => {
            if (operation.current !== current || current.requestId !== requestId) return;
            if (isPing) publishPing(text, "running");
            else publishResult(text, "running");
          };
        }
        const response = await invoke<NetworkResult>("network_run", {
          requestId,
          tool: tab.toolId,
          host,
          record,
          short,
          onProgress,
        });
        result = response.output.trim();
        elapsedMs = response.elapsedMs;
      } catch (reason) {
        failed = true;
        result = `${t("Network request failed")}: ${t(String(reason))}`;
      }
      if (current.canceled || operation.current !== current) return;
      current.requestId = null;
      setDuration(elapsedMs);
      if (isPing) {
        const message = failed && ping?.raw ? ping.raw + "\n" + result : result;
        publishPing(message, failed ? "error" : "complete");
        operation.current = null;
        setRunning(false);
        return;
      }
      publishResult(result, failed ? "error" : "complete", elapsedMs);
      if (repeatSeconds) {
        setWaiting(true);
        current.timer = window.setTimeout(() => {
          current.timer = null;
          void execute();
        }, repeatSeconds * 1000);
      } else {
        operation.current = null;
        setRunning(false);
      }
    }
    void execute();
  }

  async function copy() {
    try {
      await writeText(tab.output ?? "");
      setCopyState("copied");
    } catch {
      setCopyState("error");
    }
  }

  if (!tool) return null;
  return (
    <section className="workbench network-workbench">
      <header className="workbench-heading">
        <div className="heading-line">
          <div className="tool-icon"><ToolIcon toolId={tool.id} /></div>
          <div className="tool-title">
            <h1>{t(tool.name)}</h1>
            <p>{t(tool.description)}</p>
          </div>
        </div>
        <div className="run-actions">
          {running && <span className="run-status" role="status">{t(waiting ? "Waiting for next lookup…" : "Running…")}</span>}
          {running ? (
            <Button variant="outlined" onClick={stop}>
              <Square aria-hidden="true" />{t("Stop")}
            </Button>
          ) : (
            <button
              ref={runButtonRef}
              type="submit"
              form={formId}
              className="ui-button ui-button--primary run-button"
              disabled={!isSpeed && !tab.input.trim()}
            >
              <Play aria-hidden="true" fill="currentColor" />{t("Run")}
              {runHint && <kbd>{runHint}</kbd>}
            </button>
          )}
        </div>
      </header>

      <form id={formId} className="network-controls" onSubmit={start}>
        {!isSpeed && (
          <label className="network-host">
            <span>{t(isDns && tab.mode === "PTR" ? "IP address" : "Domain or IP address")}</span>
            <input
              type="text"
              dir="ltr"
              value={tab.input}
              placeholder={t("Enter a domain or IP address")}
              disabled={running}
              onChange={(event) => onEdit({ input: event.currentTarget.value })}
            />
          </label>
        )}
        {isDns && (
          <>
            <label>
              <span>{t("Record type")}</span>
              <select
                value={tab.mode || "A"}
                disabled={running}
                onChange={(event) => onEdit({ mode: event.currentTarget.value })}
              >
                {tool.modes.map((mode) => <option key={mode.value} value={mode.value}>{mode.label}</option>)}
              </select>
            </label>
            <label>
              <span>{t("Repeat")}</span>
              <select
                value={interval}
                disabled={running}
                onChange={(event) => onEdit({ parameters: { ...tab.parameters, interval: event.currentTarget.value } })}
              >
                {intervals.map((seconds) => (
                  <option key={seconds} value={seconds}>
                    {seconds ? t("Every {seconds} seconds", { seconds }) : t("Once")}
                  </option>
                ))}
              </select>
            </label>
            <label className="network-short">
              <input
                type="checkbox"
                checked={tab.parameters.short !== false}
                disabled={running}
                onChange={(event) => onEdit({ parameters: { ...tab.parameters, short: event.currentTarget.checked } })}
              />
              <span>{t("Short answers")}</span>
            </label>
          </>
        )}
        {isSpeed && <p className="network-note">{t("This test downloads and uploads data using Apple’s networkQuality service.")}</p>}
      </form>

      <section className="network-results" aria-label={t("Results")}>
        <div className="network-results-heading">
          <SegmentedControl
            label={t("Results")}
            value={view}
            options={[{ value: "History", label: t("History") }, { value: "Raw", label: t("Raw") }]}
            onChange={setView}
          />
          {tab.output && (tab.modified || isPing) && <small className="network-duration">
            {tab.modified ? t("Modified") : duration !== undefined && t("{milliseconds} ms", { milliseconds: duration })}
          </small>}
          <div className="network-results-actions">
            <Button onClick={() => {
              savedRuns.current = [];
              const parameters = { ...tab.parameters };
              delete parameters.networkHistory;
              delete parameters.pingHistory;
              setCopyState("idle");
              setDuration(undefined);
              onResult({ output: undefined, outputMode: undefined, error: "", parameters });
            }} disabled={isPing ? running || !history.length : !tab.output}>
              <Trash2 aria-hidden="true" />{t("Clear")}
            </Button>
            <Button onClick={() => void copy()} disabled={!tab.output}>
              {copyState === "copied" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
              {t(copyState === "copied" ? "Copied" : "Copy")}
            </Button>
          </div>
        </div>
        {copyState === "error" && <p role="alert" className="network-copy-error">{t("Copy failed")}</p>}
        {isPing && view === "History" && history.length > 0 ? (
          <PingResults runs={running ? [{ ...history[0], status: "running" }, ...history.slice(1)] : history} />
        ) : view === "History" && runs.length > 0 ? (
          <NetworkResults toolId={tab.toolId} runs={runs.map((run) =>
            run.id === operation.current?.requestId ? { ...run, status: "running" } : run
          )} />
        ) : (
          <pre dir={tab.output ? "ltr" : "auto"} tabIndex={0}>{tab.output || t("No results yet")}</pre>
        )}
      </section>
    </section>
  );
}
