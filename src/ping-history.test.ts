import { describe, expect, it } from "vitest";
import { updatePingRun } from "./ping-history";

describe("ping history", () => {
  it("retains arrival times while snapshots add replies and final statistics", () => {
    const first = updatePingRun(undefined, "1", "127.0.0.1", "64 bytes from 127.0.0.1: icmp_seq=0 ttl=64 time=1.000 ms\n", "running", 100);
    const second = updatePingRun(first, "1", "127.0.0.1", first.raw + "64 bytes from 127.0.0.1: icmp_seq=1 ttl=64 time=3.000 ms\n", "running", 200);
    expect(second.replies.map(({ at, ms }) => [at, ms])).toEqual([[100, 1], [200, 3]]);
    expect(second.loss).toBeNull();
    const final = updatePingRun(second, "1", "127.0.0.1", second.raw + "2 packets transmitted, 2 packets received, 0.0% packet loss\nround-trip min/avg/max/stddev = 1.000/2.000/3.000/1.000 ms", "complete", 300);
    expect([final.min, final.average, final.max, final.loss]).toEqual([1, 2, 3, 0]);
    expect(final.replies[0].at).toBe(100);
  });

  it("handles IPv6 and preserves timeout timestamp if a late reply arrives", () => {
    const timeout = updatePingRun(undefined, "2", "::1", "Request timeout for icmp_seq 0\n", "running", 50);
    expect(timeout.replies[0].ms).toBeNull();
    const late = updatePingRun(timeout, "2", "::1", timeout.raw + "16 bytes from ::1, icmp_seq=0 hlim=64 time=0.075 ms\n", "running", 200);
    expect(late.replies[0]).toEqual({ seq: 0, at: 50, ms: 0.075, address: "::1", ttl: 64 });
  });

  it("does not interpret partial streamed lines", () => {
    const partial = updatePingRun(undefined, "3", "host", "64 bytes from 1.2.3.4: icmp_seq=1 ttl=64 time=3", "running", 10);
    expect(partial.replies).toEqual([]);
  });
});
