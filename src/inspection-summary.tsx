import { useState } from "react";
import { useI18n } from "./i18n";
import "./inspection-summary.css";

type Props = { toolId: string; output: string; modified: boolean };

function HashComparison({ output, modified }: Pick<Props, "output" | "modified">) {
  const { t } = useI18n();
  const [expected, setExpected] = useState("");
  const digest = output.trim();
  const candidate = expected.trim();
  const comparable = !modified && /^[0-9a-f]+$/i.test(digest);
  const match = comparable && candidate.toLowerCase() === digest.toLowerCase();
  return (
    <div className="inspection-summary inspection-hash">
      <label>
        <span>{t("Compare expected digest")}</span>
        <input dir="ltr" value={expected} onChange={(event) => setExpected(event.currentTarget.value)} />
      </label>
      {candidate && <span role="status" className={comparable ? match ? "inspection-match" : "inspection-mismatch" : "inspection-muted"}>
        {t(comparable ? match ? "Digests match" : "Digests do not match" : "Run to compare")}
      </span>}
    </div>
  );
}

export function InspectionSummary({ toolId, output, modified }: Props) {
  const { t, locale, formatNumber } = useI18n();
  if (toolId === "hash") return <HashComparison output={output} modified={modified} />;
  if (toolId !== "string-inspect" && toolId !== "cron") return null;
  let value: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(output);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    value = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  if (toolId === "string-inspect") {
    const metrics = [
      ["graphemes", "Characters"], ["bytes", "Bytes"], ["words", "Words"], ["lines", "Lines"],
      ["filter_matches", "Matches"],
    ];
    if (!metrics.slice(0, 4).every(([key]) => typeof value[key] === "number" && Number.isFinite(value[key]))) return null;
    return <dl className="inspection-summary inspection-metrics" aria-label={t("Summary")}>
      {metrics.map(([key, label]) => typeof value[key] === "number" && Number.isFinite(value[key]) && (
        <div key={key}><dt>{t(label)}</dt><dd>{formatNumber(value[key] as number)}</dd></div>
      ))}
    </dl>;
  }
  if (typeof value.timezone !== "string" || !Array.isArray(value.upcoming) || !value.upcoming.length) return null;
  const dates = value.upcoming.slice(0, 3);
  if (!dates.every((date) => typeof date === "string" && Number.isFinite(Date.parse(date)))) return null;
  try {
    const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const options: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "medium" };
    const scheduled = new Intl.DateTimeFormat(locale, { ...options, timeZone: value.timezone });
    const local = new Intl.DateTimeFormat(locale, { ...options, timeZone: localZone });
    return <div className="inspection-summary inspection-cron">
      <div className="inspection-cron-heading"><span>{t("Schedule time")} <bdi>{value.timezone}</bdi></span><span>{t("Local time")} <bdi>{localZone}</bdi></span></div>
      {dates.map((date, index) => <div className="inspection-cron-row" key={index}>
        <time dateTime={date}>{scheduled.format(new Date(date))}</time>
        <time dateTime={date}>{local.format(new Date(date))}</time>
      </div>)}
    </div>;
  } catch {
    return null;
  }
}
