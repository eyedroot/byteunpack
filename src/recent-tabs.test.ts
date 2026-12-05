import { describe, expect, it } from "vitest";
import { recordRecentVisit, resolveRecentTabs } from "./recent-tabs";
import { initialWorkspaceTabs, workspaceTabsReducer } from "./workspace-tabs";

describe("recent tab visits", () => {
  it("orders the most recent group and tab pair and drops closed groups", () => {
    const initial = initialWorkspaceTabs();
    const two = workspaceTabsReducer(initial, {
      type: "add",
      toolId: "json",
      mode: "format",
    });
    const split = workspaceTabsReducer(two, {
      type: "split",
      id: "tab-2",
      groupId: "group-1",
      direction: "horizontal",
      move: true,
    });
    let history = recordRecentVisit([], { tabId: "tab-1", groupId: "group-1" });
    history = recordRecentVisit(history, {
      tabId: "tab-2",
      groupId: "group-2",
    });
    history = recordRecentVisit(history, {
      tabId: "tab-1",
      groupId: "group-1",
    });
    expect(
      resolveRecentTabs(history, split.tabs, split.groups).map((x) => x.tab.id),
    ).toEqual(["tab-1", "tab-2"]);
    expect(
      resolveRecentTabs(history, initial.tabs, initial.groups).map(
        (x) => x.tab.id,
      ),
    ).toEqual(["tab-1"]);
  });
});
