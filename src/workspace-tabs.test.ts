import { describe, expect, it } from "vitest";
import { initialWorkspaceTabs, workspaceTabsReducer } from "./workspace-tabs";

describe("workspace tabs", () => {
  it("does not replace a saved tab body before loading completes", () => {
    const initial = initialWorkspaceTabs();
    const waiting = {
      ...initial,
      tabs: [{ ...initial.tabs[0], unloaded: true }],
    };
    const switched = workspaceTabsReducer(waiting, {
      type: "switchTool", id: "tab-1", toolId: "base64", defaultMode: "encode",
    });
    const patched = workspaceTabsReducer(switched, {
      type: "patch", id: "tab-1", patch: { input: "replacement" },
    });
    expect(patched.tabs[0].toolId).toBe("json");
    expect(patched.tabs[0].input).toBe("");
    const renamed = workspaceTabsReducer(patched, {
      type: "rename", id: "tab-1", name: "Kept name",
    });
    const hydrated = workspaceTabsReducer(renamed, {
      type: "hydrate",
      tab: { ...initial.tabs[0], name: "Old name", input: "saved body" },
    });
    expect(hydrated.tabs[0]).toMatchObject({
      name: "Kept name", input: "saved body", unloaded: false,
    });
  });
  it("creates a new tab with initial input without changing the original draft", () => {
    let state = initialWorkspaceTabs();
    state = workspaceTabsReducer(state, {
      type: "patch",
      id: "tab-1",
      patch: { input: "existing" },
    });
    state = workspaceTabsReducer(state, {
      type: "add",
      toolId: "base64",
      mode: "decode",
      initialInput: "clipboard",
    });
    expect(state.tabs[0].input).toBe("existing");
    expect(state.tabs[1]).toMatchObject({
      toolId: "base64",
      mode: "decode",
      input: "clipboard",
    });
    expect(state.activeId).toBe("tab-2");
  });

  it.each([
    ["php-runner", "8.6.0", "<?php"],
    ["rust-runner", "stable", "fn main()"],
  ])("loads a sample only for fresh %s inputs", (toolId, mode, start) => {
    const initial = initialWorkspaceTabs();
    const added = workspaceTabsReducer(initial, { type: "add", toolId, mode });
    const switchToRunner = { type: "switchTool", id: "tab-1", toolId, defaultMode: mode } as const;
    const switched = workspaceTabsReducer(initial, switchToRunner);
    const sample = switched.tabs[0].input;
    expect(sample.startsWith(start)).toBe(true);
    expect(added.tabs[1].input).toBe(sample);

    const supplied = workspaceTabsReducer(initial, { type: "add", toolId, mode, initialInput: "" });
    expect(supplied.tabs[1].input).toBe("");

    const cleared = workspaceTabsReducer(switched, {
      type: "patch", id: "tab-1", patch: { input: "" },
    });
    const leftRunner = workspaceTabsReducer(cleared, {
      type: "switchTool", id: "tab-1", toolId: "json", defaultMode: "format",
    });
    expect(workspaceTabsReducer(leftRunner, switchToRunner).tabs[0].input).toBe("");
  });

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

describe("tool drafts and tab order", () => {
  it("restores JSON and its pending file update after visiting an empty Base64 tool", () => {
    let state = initialWorkspaceTabs();
    state = workspaceTabsReducer(state, {
      type: "patch",
      id: "tab-1",
      patch: {
        input: '{"a":2}',
        output: '{ "a": 1 }',
        outputMode: "minify",
        mode: "format",
        modified: true,
        manualRunRequired: true,
      },
    });
    state = workspaceTabsReducer(state, {
      type: "switchTool",
      id: "tab-1",
      toolId: "base64",
      defaultMode: "encode",
    });
    expect(state.tabs[0]).toMatchObject({
      toolId: "base64",
      input: "",
      mode: "encode",
      output: undefined,
      outputMode: undefined,
      modified: false,
      manualRunRequired: false,
    });
    state = workspaceTabsReducer(state, {
      type: "patch",
      id: "tab-1",
      patch: { input: "hello" },
    });
    state = workspaceTabsReducer(state, {
      type: "switchTool",
      id: "tab-1",
      toolId: "json",
      defaultMode: "format",
    });
    expect(state.tabs[0]).toMatchObject({
      toolId: "json",
      input: '{"a":2}',
      output: '{ "a": 1 }',
      outputMode: "minify",
      modified: true,
      manualRunRequired: true,
    });
    state = workspaceTabsReducer(state, {
      type: "switchTool",
      id: "tab-1",
      toolId: "base64",
      defaultMode: "encode",
    });
    expect(state.tabs[0]).toMatchObject({
      input: "hello",
      modified: false,
      manualRunRequired: false,
    });
  });

  it("reorders tabs without losing their content or active identity", () => {
    let state = initialWorkspaceTabs();
    state = workspaceTabsReducer(state, {
      type: "add",
      toolId: "json",
      mode: "format",
    });
    state = workspaceTabsReducer(state, {
      type: "add",
      toolId: "json",
      mode: "format",
    });
    state = workspaceTabsReducer(state, {
      type: "patch",
      id: "tab-1",
      patch: { input: "kept" },
    });
    state = workspaceTabsReducer(state, {
      type: "reorder",
      id: "tab-1",
      targetId: "tab-3",
      position: "after",
    });
    expect(state.tabs.map((tab) => tab.id)).toEqual([
      "tab-2",
      "tab-3",
      "tab-1",
    ]);
    expect(state.tabs[2].input).toBe("kept");
    expect(state.activeId).toBe("tab-3");
  });
});

describe("editor groups", () => {
  it("keeps each group's active tab when switching focus and moving tabs", () => {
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
    state = workspaceTabsReducer(state, {
      type: "split",
      id: "tab-2",
      groupId: "group-1",
      direction: "horizontal",
      move: true,
    });
    expect(state.groups.map((group) => group.tabIds)).toEqual([
      ["tab-1", "tab-3"],
      ["tab-2"],
    ]);
    state = workspaceTabsReducer(state, {
      type: "select",
      id: "tab-1",
      groupId: "group-1",
    });
    state = workspaceTabsReducer(state, {
      type: "focusGroup",
      groupId: "group-2",
    });
    expect(state.activeId).toBe("tab-2");
    state = workspaceTabsReducer(state, {
      type: "move",
      id: "tab-3",
      fromGroupId: "group-1",
      toGroupId: "group-2",
      targetId: "tab-2",
      position: "before",
    });
    expect(state.groups.map((group) => [group.tabIds, group.activeId])).toEqual(
      [
        [["tab-1"], "tab-1"],
        [["tab-3", "tab-2"], "tab-3"],
      ],
    );
    state = workspaceTabsReducer(state, {
      type: "close",
      id: "tab-1",
      groupId: "group-1",
    });
    expect(state.groups).toHaveLength(1);
    expect(state.splitDirection).toBeNull();
    expect(state.tabs.map((tab) => tab.id)).toEqual(["tab-2", "tab-3"]);
  });

  it("shares the document between split views and merges unique tabs when unsplitting", () => {
    let state = initialWorkspaceTabs();
    state = workspaceTabsReducer(state, {
      type: "split",
      id: "tab-1",
      groupId: "group-1",
      direction: "vertical",
      move: false,
    });
    state = workspaceTabsReducer(state, {
      type: "patch",
      id: "tab-1",
      patch: { input: "shared" },
    });
    expect(state.groups.map((group) => group.tabIds)).toEqual([
      ["tab-1"],
      ["tab-1"],
    ]);
    expect(state.tabs[0].input).toBe("shared");
    state = workspaceTabsReducer(state, {
      type: "add",
      toolId: "json",
      mode: "format",
      groupId: "group-2",
    });
    state = workspaceTabsReducer(state, {
      type: "unsplit",
      groupId: "group-2",
    });
    expect(state.groups[0].tabIds).toEqual(["tab-1", "tab-2"]);
    expect(state.activeId).toBe("tab-2");
  });
});
