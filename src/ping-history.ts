export type PingReply = {
  seq: number;
  at: number;
  ms: number | null;
  address: string;
  ttl: number | null;
};

export type PingRun = {
  id: string;
  host: string;
  startedAt: number;
  status: "running" | "complete" | "stopped" | "error";
  raw: string;
  replies: PingReply[];
  average: number | null;
  loss: number | null;
  min: number | null;
  max: number | null;
};

export function updatePingRun(
  previous: PingRun | undefined,
  id: string,
  host: string,
  raw: string,
  status: PingRun["status"],
  now: number,
): PingRun {
  const startedAt = previous?.startedAt ?? now;
  const replies = new Map<number, PingReply>();
  const previousReplies = new Map(previous?.replies.map((reply) => [reply.seq, reply]));
  // Running snapshots can end in a partial line which should not become a reply.
  const lines = raw.split("\n");
  if (status === "running") lines.pop();
  for (const line of lines) {
    const sequence = line.match(/icmp_seq[=\s]+(\d+)/i);
    if (!sequence) continue;
    const seq = Number(sequence[1]);
    const timeout = /timeout|timed out|no answer/i.test(line);
    const latency = line.match(/time[=<]\s*([\d.]+)\s*ms/i);
    if (!timeout && !latency) continue;
    const address = line.match(/\bfrom\s+([^,\s]+?)(?::\s|,|\s)/i)?.[1] ?? "";
    const ttl = line.match(/\b(?:ttl|hlim)[=\s]+(\d+)/i);
    const old = previousReplies.get(seq);
    const existing = replies.get(seq);
    if (existing && existing.ms !== null && !latency) continue;
    replies.set(seq, {
      seq,
      at: old?.at ?? now,
      ms: latency ? Number(latency[1]) : null,
      address,
      ttl: ttl ? Number(ttl[1]) : null,
    });
  }
  const ordered = [...replies.values()].sort((a, b) => a.seq - b.seq);
  const durations = ordered.flatMap((reply) => reply.ms === null ? [] : [reply.ms]);
  const summary = raw.match(/round-trip\s+min\/avg\/max\/[^=]+\s*=\s*([\d.]+)\/([\d.]+)\/([\d.]+)/i);
  const packetLoss = raw.match(/([\d.]+)%\s+packet loss/i);
  return {
    id,
    host,
    startedAt,
    status,
    raw,
    replies: ordered,
    average: summary ? Number(summary[2]) : durations.length ? durations.reduce((a, b) => a + b, 0) / durations.length : null,
    loss: status !== "running" && packetLoss ? Number(packetLoss[1]) : null,
    min: summary ? Number(summary[1]) : durations.length ? Math.min(...durations) : null,
    max: summary ? Number(summary[3]) : durations.length ? Math.max(...durations) : null,
  };
}
