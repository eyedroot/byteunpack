import { useI18n } from "./i18n";
import type { NetworkRun } from "./network-history";
import "./route-results.css";

type Hop = { number: number; address: string | null; latency: number | null; detail: string };

export function parseRoute(raw: string): Hop[] {
  return raw.split("\n").flatMap((line) => {
    const match = line.match(/^\s*(\d+)\s+(\S+)(.*)$/);
    if (!match) return [];
    const number = Number(match[1]);
    const address = match[2] === "*" ? null : match[2];
    const latency = match[3].match(/(\d+(?:\.\d+)?)\s*ms\b/);
    return [{ number, address, latency: latency ? Number(latency[1]) : null, detail: match[3].trim() }];
  });
}

export function routeSummary(raw: string): string {
  const hops = parseRoute(raw);
  return hops.length ? String(hops.length) : "—";
}

export function RouteResults({ run, previous }: { run: NetworkRun; previous?: NetworkRun }) {
  const { t } = useI18n();
  const hops = parseRoute(run.raw);
  const oldHops = previous ? parseRoute(previous.raw) : [];
  if (!hops.length) return run.raw ? <pre dir="ltr">{run.raw}</pre> : null;
  const maximum = Math.max(0.001, ...hops.map((hop) => hop.latency ?? 0));
  const hopNumbers = [...new Set([...hops.map((hop) => hop.number), ...(run.status === "complete" ? oldHops.map((hop) => hop.number) : [])])].sort((a, b) => a - b);
  return (
    <div className="route-timeline" role="table" aria-label={t("Route hops")}>
      {hopNumbers.map((number) => {
        const hop = hops.find((item) => item.number === number);
        const old = oldHops.find((item) => item.number === number);
        const delta = hop?.latency != null && old?.latency != null && hop.address === old.address ? hop.latency - old.latency : null;
        return (
          <div className="route-hop" data-timeout={hop?.address === null || undefined} role="row" key={number}>
            <span className="route-number" role="cell">{number}</span>
            <div className="route-destination" role="cell">
              <bdi>{hop ? hop.address ?? t("No response") : t("No longer present")}</bdi>
              {previous && hop && !old && <small>{t("New hop")}</small>}
              {hop && old && hop.address !== old.address && <small>{t("Previously")} <bdi>{old.address ?? t("No response")}</bdi></small>}
              {hop && hop.detail && hop.latency === null && hop.address && <small><bdi>{hop.detail}</bdi></small>}
            </div>
            <div className="route-latency" role="cell">
              {hop?.latency != null ? <><span className="route-bar" style={{ width: `${Math.max(3, hop.latency / maximum * 60)}px` }} /><bdi>{hop.latency.toFixed(3)} ms</bdi></> : "—"}
              {delta !== null && <small className={delta > 0 ? "route-slower" : "route-faster"}><bdi>{delta > 0 ? "+" : ""}{delta.toFixed(3)} ms</bdi></small>}
            </div>
          </div>
        );
      })}
    </div>
  );
}
