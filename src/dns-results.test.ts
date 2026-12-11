import { describe, expect, it } from "vitest";
import { parseDnsRecords } from "./dns-results";

describe("DNS answers", () => {
  it("parses detailed answers with TTL excluded from comparison identity", () => {
    const result = parseDnsRecords(";; ->>HEADER<<- opcode: QUERY, status: NOERROR, id: 1\nexample.com. 300 IN A 192.0.2.1\n;; Query time: 2 msec", false);
    expect(result.status).toBe("NOERROR");
    expect(result.records).toEqual([{ identity: "example.com. A 192.0.2.1", value: "example.com. A 192.0.2.1", ttl: "300" }]);
    expect(parseDnsRecords("example.com. 42 IN A 192.0.2.1", false).records[0].identity).toBe(result.records[0].identity);
  });

  it("retains short answers and reports an empty answer", () => {
    expect(parseDnsRecords("mail-one\nmail-two\n", true).records.map((item) => item.value)).toEqual(["mail-one", "mail-two"]);
    expect(parseDnsRecords("", true).records).toEqual([]);
  });
});
