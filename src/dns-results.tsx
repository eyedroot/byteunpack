import { useI18n } from "./i18n";
import type { NetworkRun } from "./network-history";
import "./dns-results.css";

type RecordValue = { identity: string; value: string; ttl?: string };

export function parseDnsRecords(raw: string, short: boolean): { records: RecordValue[]; status?: string } {
  const records: RecordValue[] = [];
  const status = raw.match(/^;;.*status:\s*([A-Z]+)/im)?.[1];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith(";")) continue;
    if (short) {
      records.push({ identity: trimmed, value: trimmed });
      continue;
    }
    const match = trimmed.match(/^(\S+)\s+(\d+)\s+IN\s+(\S+)\s+(.+)$/i);
    if (match) {
      const [, name, ttl, type, value] = match;
      records.push({ identity: `${name.toLowerCase()} ${type.toUpperCase()} ${value}`, value: `${name} ${type} ${value}`, ttl });
    }
  }
  return { records, status };
}

export function dnsSummary(raw: string, short: boolean): string {
  const parsed = parseDnsRecords(raw, short);
  if (!parsed.records.length && raw.trim() && !parsed.status) return "—";
  return String(parsed.records.length);
}

export function DnsResults({ run, previous }: { run: NetworkRun; previous?: NetworkRun }) {
  const { t } = useI18n();
  const current = parseDnsRecords(run.raw, run.short);
  const older = previous ? parseDnsRecords(previous.raw, previous.short) : undefined;
  const currentIds = new Set(current.records.map((record) => record.identity));
  const oldIds = new Set(older?.records.map((record) => record.identity));
  const removed = older?.records.filter((record) => !currentIds.has(record.identity)) ?? [];

  if (!current.records.length && run.raw.trim() && !current.status) {
    return <pre className="dns-fallback" dir="ltr">{run.raw}</pre>;
  }

  return (
    <div className="dns-results">
      <div className="dns-summary">
        {current.status && <span>{t("Response status")} <bdi>{current.status}</bdi></span>}
        {older && <span className="dns-added">+{current.records.filter((record) => !oldIds.has(record.identity)).length}</span>}
        {older && <span className="dns-removed">−{removed.length}</span>}
      </div>
      {current.records.length === 0 && <p className="dns-empty">{t("No answers")}</p>}
      {(current.records.length > 0 || removed.length > 0) && (
        <ul className="dns-records">
          {current.records.map((record, index) => (
            <li key={record.identity + index}>
              {older && <span className={oldIds.has(record.identity) ? "dns-unchanged" : "dns-added"}>
                {t(oldIds.has(record.identity) ? "Unchanged" : "Added")}
              </span>}
              <code dir="ltr">{record.value}</code>
              {record.ttl && <small>TTL <bdi>{record.ttl}s</bdi></small>}
            </li>
          ))}
          {removed.map((record, index) => (
            <li key={"removed" + record.identity + index} className="dns-removed-row">
              <span className="dns-removed">{t("Removed")}</span>
              <code dir="ltr">{record.value}</code>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
