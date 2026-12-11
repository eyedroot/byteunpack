import { describe, expect, it } from "vitest";
import { parseRoute } from "./route-results";

describe("traceroute results", () => {
  it("reads macOS IPv4, IPv6 and unanswered hops", () => {
    expect(parseRoute("traceroute to x\n 1  192.0.2.1  1.542 ms\n 2  *\n 3  2001:db8::1  7.125 ms")).toEqual([
      { number: 1, address: "192.0.2.1", latency: 1.542, detail: "1.542 ms" },
      { number: 2, address: null, latency: null, detail: "" },
      { number: 3, address: "2001:db8::1", latency: 7.125, detail: "7.125 ms" },
    ]);
  });

  it("keeps partial paths and error markers", () => {
    expect(parseRoute("1 10.0.0.1 !H\n2 *").map((hop) => [hop.number, hop.detail])).toEqual([[1, "!H"], [2, ""]]);
  });
});
