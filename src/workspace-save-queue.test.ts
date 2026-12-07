import { describe, expect, it } from "vitest";
import { WorkspaceSaveQueue, type WorkspaceSave } from "./workspace-save-queue";
import type { WorkspaceTab } from "./workspace-tabs";

const tab = (input: string): WorkspaceTab => ({
  id: "tab-1",
  name: "Tab 1",
  toolId: "json",
  mode: "format",
  input,
  secondary: "",
  parameters: {},
  error: "",
});

describe("workspace save queue", () => {
  it("serializes saves and writes changes received during a save", async () => {
    const calls: WorkspaceSave[] = [];
    let release!: () => void;
    const queue = new WorkspaceSaveQueue(async (request) => {
      calls.push(request);
      if (calls.length === 1) await new Promise<void>((resolve) => { release = resolve; });
    });
    queue.update(undefined, [tab("first")]);
    const first = queue.flush();
    queue.update(undefined, [tab("second")]);
    const second = queue.flush();
    expect(calls).toHaveLength(1);
    release();
    await Promise.all([first, second]);
    expect(calls.map((call) => call.tabs[0].input)).toEqual(["first", "second"]);
  });

  it("retains failed writes and favors a newer edit on retry", async () => {
    const calls: WorkspaceSave[] = [];
    let reject!: (reason: Error) => void;
    const queue = new WorkspaceSaveQueue(async (request) => {
      calls.push(request);
      if (calls.length === 1) await new Promise<void>((_, fail) => { reject = fail; });
    });
    queue.update(undefined, [tab("first")]);
    const first = queue.flush();
    queue.update(undefined, [tab("second")]);
    reject(new Error("disk full"));
    await expect(first).rejects.toThrow("disk full");
    await queue.flush();
    expect(calls[1].tabs[0].input).toBe("second");
  });

  it("does not restore a failed write for a tab that was closed while saving", async () => {
    const calls: WorkspaceSave[] = [];
    let reject!: (reason: Error) => void;
    const queue = new WorkspaceSaveQueue(async (request) => {
      calls.push(request);
      if (calls.length === 1) await new Promise<void>((_, fail) => { reject = fail; });
    });
    queue.update(undefined, [tab("first")]);
    const first = queue.flush();
    queue.update({
      tabs: [{ id: "tab-2", name: "Tab 2", toolId: "json", mode: "format" }],
      groups: [{ id: "group-1", tabIds: ["tab-2"], activeId: "tab-2" }],
      activeId: "tab-2",
      activeGroupId: "group-1",
      splitDirection: null,
      nextNumber: 3,
    }, []);
    reject(new Error("disk full"));
    await expect(first).rejects.toThrow("disk full");
    await queue.flush();
    expect(calls[1].tabs).toEqual([]);
    expect(calls[1].layout?.tabs[0].id).toBe("tab-2");
  });
});
