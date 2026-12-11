import { describe, expect, it } from "vitest";
import { speedSummary } from "./speed-results";

describe("speed summary", () => {
  it("shows both rates with units", () => {
    expect(speedSummary("Download: 123.50 Mbps\nUpload: 45.10 Mbps\nIdle latency: 5.20 ms"))
      .toBe("↓ 123.50 Mbps · ↑ 45.10 Mbps");
  });

  it("handles missing and malformed measurements", () => {
    expect(speedSummary("Upload: 0.00 Mbps")).toBe("↑ 0.00 Mbps");
    expect(speedSummary("Download: 8 ms\nInterface: en0")).toBe("—");
  });
});
