import { useI18n } from "./i18n";
import type { NetworkRun } from "./network-history";
import "./speed-results.css";

const metrics = [
  { name: "Download", unit: "Mbps", higher: true },
  { name: "Upload", unit: "Mbps", higher: true },
  { name: "Idle latency", unit: "ms", higher: false },
  { name: "Responsiveness", unit: "RPM", higher: true },
] as const;

function parseSpeed(raw: string): Map<string, number> {
  const values = new Map<string, number>();
  for (const line of raw.split("\n")) {
    const match = /^(Download|Upload|Idle latency|Responsiveness):\s*(\d+(?:\.\d+)?)\s*(Mbps|ms|RPM)\s*$/.exec(line);
    const metric = metrics.find((item) => item.name === match?.[1] && item.unit === match?.[3]);
    if (match && metric) values.set(metric.name, Number(match[2]));
  }
  return values;
}

export function speedSummary(raw: string): string {
  const values = parseSpeed(raw);
  return [
    values.has("Download") ? `↓ ${values.get("Download")!.toFixed(2)} Mbps` : null,
    values.has("Upload") ? `↑ ${values.get("Upload")!.toFixed(2)} Mbps` : null,
  ].filter(Boolean).join(" · ") || "—";
}

export function SpeedResults({ run, previous, runs }: {
  run: NetworkRun;
  previous?: NetworkRun;
  runs: NetworkRun[];
}) {
  const { t, locale } = useI18n();
  const current = parseSpeed(run.raw);
  const prior = previous ? parseSpeed(previous.raw) : new Map<string, number>();
  const completed = runs.filter((item) => item.status === "complete");
  const trend = completed.slice(0, 8).reverse();
  const interfaceName = /^Interface:\s*(.+)$/m.exec(run.raw)?.[1];

  if (!current.size) return <pre dir="ltr">{run.raw}</pre>;

  return (
    <div className="speed-details">
      <div className="speed-metrics">
        {metrics.map((metric) => {
          const value = current.get(metric.name);
          if (value === undefined) return null;
          const old = prior.get(metric.name);
          const delta = old === undefined ? null : value - old;
          const improved = delta !== null && (metric.higher ? delta > 0 : delta < 0);
          const worse = delta !== null && (metric.higher ? delta < 0 : delta > 0);
          const samples = trend.map((item) => ({ run: item, value: parseSpeed(item.raw).get(metric.name) }));
          const max = Math.max(0, ...samples.map((sample) => sample.value ?? 0));
          return (
            <section className="speed-metric" key={metric.name}>
              <div className="speed-label">{t(metric.name)}</div>
              <div className="speed-value" dir="ltr">{value.toFixed(metric.unit === "RPM" ? 0 : 2)} <small>{metric.unit}</small></div>
              {delta !== null && (
                <div className={improved ? "speed-better" : worse ? "speed-worse" : "speed-neutral"}>
                  <bdi>{delta > 0 ? "+" : ""}{delta.toFixed(metric.unit === "RPM" ? 0 : 2)} {metric.unit}</bdi> {t("vs previous")}
                </div>
              )}
              {samples.filter((sample) => sample.value !== undefined).length > 1 && (
                <div className="speed-trend" role="list" aria-label={t(metric.name)}>
                  {samples.map((sample) => sample.value === undefined ? (
                    <span className="speed-trend-missing" role="listitem" key={sample.run.id} title="—">—</span>
                  ) : (
                    <span className="speed-trend-column" role="listitem" key={sample.run.id}
                      aria-label={`${new Date(sample.run.startedAt).toLocaleString(locale)}: ${sample.value} ${metric.unit}`}
                      title={`${new Date(sample.run.startedAt).toLocaleString(locale)} · ${sample.value} ${metric.unit}`}>
                      <span className="speed-trend-bar" style={{ height: `${max ? Math.max(2, sample.value / max * 100) : 2}%` }} />
                    </span>
                  ))}
                </div>
              )}
            </section>
          );
        })}
      </div>
      {interfaceName && <div className="speed-interface">{t("Interface")} <bdi>{interfaceName}</bdi></div>}
    </div>
  );
}
