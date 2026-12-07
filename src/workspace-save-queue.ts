import type { WorkspaceTab, WorkspaceTabsState } from "./workspace-state";

export type WorkspaceLayout = Omit<WorkspaceTabsState, "tabs"> & {
  tabs: Pick<WorkspaceTab, "id" | "name" | "toolId" | "mode">[];
};

export type WorkspaceSave = {
  layout?: WorkspaceLayout;
  tabs: WorkspaceTab[];
};

export class WorkspaceSaveQueue {
  private pendingLayout: WorkspaceLayout | undefined;
  private pendingTabs = new Map<string, WorkspaceTab>();
  private running: Promise<void> | undefined;
  private generation = 0;

  constructor(private readonly save: (request: WorkspaceSave) => Promise<void>) {}

  update(layout: WorkspaceLayout | undefined, tabs: WorkspaceTab[]) {
    if (layout) {
      this.pendingLayout = layout;
      const ids = new Set(layout.tabs.map((tab) => tab.id));
      for (const id of this.pendingTabs.keys()) {
        if (!ids.has(id)) this.pendingTabs.delete(id);
      }
    }
    for (const tab of tabs) this.pendingTabs.set(tab.id, tab);
  }

  discard() {
    this.generation += 1;
    this.pendingLayout = undefined;
    this.pendingTabs.clear();
  }

  async flush(): Promise<void> {
    if (this.running) {
      await this.running;
      return this.flush();
    }
    if (!this.pendingLayout && this.pendingTabs.size === 0) return;

    const generation = this.generation;
    const layout = this.pendingLayout;
    const tabs = [...this.pendingTabs.values()];
    this.pendingLayout = undefined;
    this.pendingTabs.clear();
    const operation = this.save({ layout, tabs });
    this.running = operation;
    try {
      await operation;
    } catch (error) {
      if (generation !== this.generation) throw error;
      this.pendingLayout ??= layout;
      const activeIds = this.pendingLayout
        ? new Set(this.pendingLayout.tabs.map((tab) => tab.id))
        : null;
      for (const tab of tabs) {
        if ((!activeIds || activeIds.has(tab.id)) && !this.pendingTabs.has(tab.id)) {
          this.pendingTabs.set(tab.id, tab);
        }
      }
      throw error;
    } finally {
      this.running = undefined;
    }
    await this.flush();
  }
}
