import { describe, expect, it } from "vitest";
import { comparisonValue, resolveComparison } from "./tab-comparison";
import type { WorkspaceTab } from "./workspace-tabs";

function tab(id: string, input: string, output?: string): WorkspaceTab {
  return {
    id,
    name: id,
    toolId: "json",
    mode: "format",
    input,
    secondary: "",
    parameters: {},
    output,
    error: "",
  };
}

describe("tab comparison", () => {
  it("retains independent input and output selections for existing tabs", () => {
    const tabs = [
      tab("before", '{"n":1}', "first"),
      tab("after", '{"n":2}', "second"),
    ];
    const selection = resolveComparison(
      tabs,
      "after",
      { tabId: "before", source: "input" },
      { tabId: "after", source: "output" },
    );
    expect(selection).toEqual({
      left: { tabId: "before", source: "input" },
      right: { tabId: "after", source: "output" },
    });
    expect(comparisonValue(tabs[0], "input")).toBe('{"n":1}');
    expect(comparisonValue(tabs[1], "output")).toBe("second");
  });

  it("falls back to available tabs when either selected tab is closed", () => {
    const tabs = [tab("one", "1"), tab("two", "2")];
    expect(
      resolveComparison(
        tabs,
        "two",
        { tabId: "removed", source: "output" },
        { tabId: "gone", source: "input" },
      ),
    ).toEqual({
      left: { tabId: "two", source: "output" },
      right: { tabId: "one", source: "input" },
    });
    expect(
      resolveComparison(
        [],
        "gone",
        { tabId: "gone", source: "input" },
        { tabId: "gone", source: "input" },
      ),
    ).toBeNull();
  });

  it("distinguishes an output that has not run from a valid empty result", () => {
    const notRun = tab("first", "input");
    const emptyResult = tab("second", "input", "");
    expect(comparisonValue(notRun, "output")).toBeUndefined();
    expect(comparisonValue(emptyResult, "output")).toBe("");
    expect(comparisonValue(notRun, "input")).toBe("input");
  });
});
