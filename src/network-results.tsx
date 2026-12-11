import { ChevronDown } from "lucide-react";
import { useI18n } from "./i18n";
import { previousRun, type NetworkRun } from "./network-history";
import { DnsResults, dnsSummary } from "./dns-results";
import { RouteResults, routeSummary } from "./route-results";
import { SpeedResults, speedSummary } from "./speed-results";

const statuses = { complete: "Completed", stopped: "Stopped", running: "Running", error: "Error" };

export function NetworkResults({ toolId, runs }: { toolId: string; runs: NetworkRun[] }) {
  const { t, locale } = useI18n();
  const dns = toolId === "dns-lookup";
  const speed = toolId === "speed-test";
  return (
    <div className="ping-history network-history">
      {runs.map((run, index) => {
        const previous = previousRun(runs, index);
        const elapsed = run.elapsedMs;
        const delta = elapsed != null && previous?.elapsedMs != null ? elapsed - previous.elapsedMs : null;
        const summary = dns ? dnsSummary(run.raw, run.short)
          : speed ? speedSummary(run.raw) : routeSummary(run.raw);
        return (
          <details className="ping-run" key={run.id} open={index === 0}>
            <summary className="ping-run-summary">
              <span className={`ping-status ping-status--${run.status}`}>{t(statuses[run.status])}</span>
              <span className="ping-host">
                <bdi>{speed ? t("Internet Speed") : run.host || "—"}</bdi>
                {dns && <span className="network-record">{run.record}</span>}
                <small>{run.startedAt ? new Date(run.startedAt).toLocaleString(locale) : "—"}</small>
              </span>
              {run.status === "complete" && (
                <span className="ping-summary-stat">
                  {!speed && <small>{t(dns ? "Records" : "Hops")}</small>}
                  <bdi>{summary}</bdi>
                </span>
              )}
              {elapsed != null && (
                <span className="ping-summary-stat">
                  <small>{t("Duration")}</small>
                  <bdi>{t("{milliseconds} ms", { milliseconds: elapsed })}</bdi>
                </span>
              )}
              <ChevronDown className="ping-chevron" size={15} aria-hidden="true" />
            </summary>
            <div className="ping-run-body">
              {run.status === "error" || !run.startedAt ? <pre dir="ltr">{run.raw}</pre> : (
                <>
                  {previous && <div className="ping-metrics">
                    <span>{t("vs previous")} · {new Date(previous.startedAt).toLocaleString(locale)}</span>
                    {dns && delta != null && <bdi className={delta > 0 ? "ping-delta-slow" : "ping-delta-fast"}>
                      {delta > 0 ? "+" : ""}{t("{milliseconds} ms", { milliseconds: delta })}
                    </bdi>}
                  </div>}
                  {dns ? <DnsResults run={run} previous={previous} />
                    : speed ? <SpeedResults run={run} previous={previous} runs={runs.slice(index)} />
                    : <RouteResults run={run} previous={previous} />}
                </>
              )}
            </div>
          </details>
        );
      })}
    </div>
  );
}
