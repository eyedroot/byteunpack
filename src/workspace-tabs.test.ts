import { describe, expect, it } from "vitest";
import { initialWorkspaceTabs, workspaceTabsReducer } from "./workspace-tabs";

describe("workspace tabs", () => {
  it("preserves independent data, options, results, and names while switching", () => {
    let state = initialWorkspaceTabs();
    state = workspaceTabsReducer(state, {
      type: "patch",
      id: "tab-1",
      patch: {
        input: '{"id":1}',
        output: '{\n  "id": 1\n}',
        parameters: { path: "$.id" },
      },
    });
    state = workspaceTabsReducer(state, {
      type: "rename",
      id: "tab-1",
      name: " Before ",
    });
    state = workspaceTabsReducer(state, {
      type: "add",
      toolId: "json",
      mode: "minify",
    });
    state = workspaceTabsReducer(state, {
      type: "patch",
      id: "tab-2",
      patch: {
        input: '{"id":2}',
        output: '{"id":2}',
        error: "example",
      },
    });
    state = workspaceTabsReducer(state, { type: "select", id: "tab-1" });
    expect(state.activeId).toBe("tab-1");
    expect(state.tabs[0]).toMatchObject({
      name: "Before",
      input: '{"id":1}',
      output: '{\n  "id": 1\n}',
      parameters: { path: "$.id" },
    });
    expect(state.tabs[1]).toMatchObject({
      name: "Tab 2",
      mode: "minify",
      input: '{"id":2}',
    });
  });

  it("closes only the requested tab, chooses a neighbor, and never reuses numbers", () => {
    let state = initialWorkspaceTabs();
    state = workspaceTabsReducer(state, {
      type: "add",
      toolId: "json",
      mode: "format",
    });
    state = workspaceTabsReducer(state, {
      type: "add",
      toolId: "jwt",
      mode: "inspect",
    });
    state = workspaceTabsReducer(state, { type: "select", id: "tab-2" });
    state = workspaceTabsReducer(state, { type: "close", id: "tab-2" });
    expect(state.activeId).toBe("tab-3");
    state = workspaceTabsReducer(state, { type: "close", id: "tab-3" });
    expect(state.activeId).toBe("tab-1");
    state = workspaceTabsReducer(state, { type: "close", id: "tab-1" });
    expect(state.tabs.map((tab) => tab.id)).toEqual(["tab-1"]);
    state = workspaceTabsReducer(state, {
      type: "add",
      toolId: "json",
      mode: "format",
    });
    expect(state.tabs[1].name).toBe("Tab 4");
  });

  it("ignores unknown IDs and blank names", () => {
    const initial = initialWorkspaceTabs();
    expect(
      workspaceTabsReducer(initial, { type: "select", id: "missing" }),
    ).toBe(initial);
    expect(
      workspaceTabsReducer(initial, { type: "close", id: "missing" }),
    ).toBe(initial);
    expect(
      workspaceTabsReducer(initial, {
        type: "rename",
        id: "tab-1",
        name: "  ",
      }),
    ).toBe(initial);
  });
});
