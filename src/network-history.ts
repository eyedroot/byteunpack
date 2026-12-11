import type { WorkspaceTab } from "./workspace-tabs";

export type NetworkRun = {
  id: string;
  host: string;
  record: string;
  short: boolean;
  startedAt: number;
  elapsedMs?: number;
  raw: string;
  status: "complete" | "error" | "running" | "stopped";
};

export function readNetworkHistory(tab: WorkspaceTab): NetworkRun[] {
  if (tab.toolId === "ping") return [];
  const saved = tab.parameters.networkHistory;
  if (typeof saved === "string") {
    try {
      const runs: NetworkRun[] = JSON.parse(saved);
      if (Array.isArray(runs) && runs.every((run) =>
        typeof run?.raw === "string" && typeof run.host === "string" &&
        typeof run.id === "string" && Number.isFinite(run.startedAt)
      )) return runs;
    } catch {
      // The original output can still be read if the saved history is damaged.
    }
  }
  if (!tab.output) return [];
  return [{
    id: "legacy", host: tab.modified ? "" : tab.input, startedAt: 0,
    record: tab.outputMode ?? tab.mode, short: tab.parameters.short !== false,
    raw: tab.output, status: tab.outputMode === "error" ? "error" : "stopped",
  }];
}

export function addNetworkRun(runs: NetworkRun[], run: NetworkRun) {
  const next = [run];
  let size = run.raw.length;
  for (const older of runs) {
    if (older.id === run.id) continue;
    size += older.raw.length;
    if (next.length >= 30 || size > 100_000) break;
    next.push(older);
  }
  return next;
}

export function previousRun(runs: NetworkRun[], index: number) {
  const current = runs[index];
  return runs.slice(index + 1).find((other) =>
    other.status === "complete" && other.host.toLowerCase() === current.host.toLowerCase() &&
    other.record === current.record && other.short === current.short
  );
}
