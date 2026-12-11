import { useI18n } from "./i18n";
import type { PingRun } from "./ping-history";
import "./ping-results.css";

export function PingResults({ runs }: { runs: PingRun[] }) {
  const { t, locale } = useI18n();
  const scale = Math.max(0.001, ...runs.flatMap((run) => run.replies.map((reply) => reply.ms ?? 0)));
  const time = (value: number) => value === 0 ? "—" : new Date(value).toLocaleTimeString(locale, { hour12: false });
  const latency = (value: number | null) => value === null ? "—" : t("{milliseconds} ms", { milliseconds: value.toFixed(3) });
  const status = { running: "Running", complete: "Completed", stopped: "Stopped", error: "Error" } as const;

  return (
    <div className="ping-history">
      {runs.map((run, index) => {
        const previous = runs.slice(index + 1).find((item) =>
          item.host === run.host && item.status === "complete" && item.average !== null
        );
        const delta = run.status === "complete" && run.average !== null && previous?.average != null
          ? run.average - previous.average : null;
        return (
          <details className="ping-run" key={run.id} open={index === 0 || undefined}>
            <summary className="ping-run-summary">
              <span className={"ping-status ping-status--" + run.status}>{t(status[run.status])}</span>
              <span className="ping-host"><bdi>{run.host}</bdi><small>{time(run.startedAt)}</small></span>
              <span className="ping-summary-stat"><small>{t("Average")}</small><bdi>{latency(run.average)}</bdi></span>
              <span className="ping-summary-stat"><small>{t("Packet loss")}</small><bdi className={run.loss ? "ping-timeout" : undefined}>{run.loss === null ? "—" : `${run.loss}%`}</bdi></span>
              <span className="ping-chevron" aria-hidden="true">⌄</span>
            </summary>
            <div className="ping-run-body">
              <div className="ping-metrics">
                <span>{t("Minimum")} <bdi>{latency(run.min)}</bdi></span>
                <span>{t("Maximum")} <bdi>{latency(run.max)}</bdi></span>
                {delta !== null && <span className={delta > 0 ? "ping-delta-slow" : "ping-delta-fast"}><bdi>{delta > 0 ? "+" : ""}{delta.toFixed(3)} ms</bdi> {t("vs previous")}</span>}
              </div>
              {run.replies.length > 0 ? (
                <div className="ping-replies" role="table" aria-label={t("Latency")}>
                  <div className="ping-reply ping-reply-header" role="row">
                    <span role="columnheader">{t("Time")}</span><span role="columnheader">{t("Sequence")}</span>
                    <span role="columnheader">{t("Address")}</span><span role="columnheader">TTL</span><span role="columnheader">{t("Latency")}</span>
                  </div>
                  {run.replies.map((reply, replyIndex) => (
                    <div className="ping-reply" role="row" key={reply.seq + "/" + replyIndex}>
                      <span role="cell"><bdi>{time(reply.at)}</bdi></span><span role="cell"><bdi>{reply.seq}</bdi></span>
                      <span role="cell" className="ping-address"><bdi>{reply.address || "—"}</bdi></span><span role="cell"><bdi>{reply.ttl ?? "—"}</bdi></span>
                      <span role="cell" className={reply.ms === null ? "ping-timeout" : "ping-latency"}>
                        {reply.ms === null ? t("Timeout") : <><span className="ping-bar" aria-hidden="true" style={{ width: `${Math.max(3, reply.ms / scale * 60)}px` }} /><bdi>{latency(reply.ms)}</bdi></>}
                      </span>
                    </div>
                  ))}
                </div>
              ) : run.status === "running" ? <p className="ping-empty">{t("Waiting for replies")}</p> : null}
              {(run.status === "error" || (run.status !== "running" && !run.replies.length)) && run.raw && <pre className="ping-raw" dir="ltr">{run.raw}</pre>}
            </div>
          </details>
        );
      })}
    </div>
  );
}
