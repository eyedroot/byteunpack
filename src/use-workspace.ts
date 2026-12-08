import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { WorkspaceSaveQueue, type WorkspaceLayout } from "./workspace-save-queue";
import { usePreferences } from "./preferences";
import { initialWorkspaceTabs, workspaceTabsReducer, type NewTabOptions, type WorkspaceTab, type WorkspaceTabsState, type SplitDirection } from "./workspace-state";

function normalizeRestoredTab(tab: WorkspaceTab): WorkspaceTab {
  return {
    ...tab,
    output: tab.output ?? undefined,
    outputMode: tab.outputMode ?? undefined,
    modified: tab.modified ?? undefined,
    manualRunRequired: tab.manualRunRequired ?? undefined,
    drafts: tab.drafts ?? undefined,
    error: "",
  };
}

export function useWorkspaceTabs() {
  const { preferences, updatePreferences } = usePreferences();
  const restoreEnabled = useRef(preferences.restoreWorkspace);
  restoreEnabled.current = preferences.restoreWorkspace;
  const [state, dispatch] = useReducer(
    workspaceTabsReducer,
    undefined,
    initialWorkspaceTabs,
  );
  const [ready, setReady] = useState(false);
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const [persistenceError, setPersistenceError] = useState("");
  const latest = useRef(state);
  latest.current = state;
  const restoring = useRef(true);
  const skipRestore = useRef(false);
  const loading = useRef(new Map<string, Promise<void>>());
  const saveQueue = useRef(new WorkspaceSaveQueue((request) =>
    invoke<void>("workspace_save", { request })
  ));
  const previous = useRef<WorkspaceTabsState | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const loadTab = useCallback(async (id: string) => {
    if (!latest.current.tabs.find((tab) => tab.id === id)?.unloaded) return;
    const existing = loading.current.get(id);
    if (existing) return existing;
    const promise = invoke<WorkspaceTab | null>("workspace_load_tab", { id })
      .then((tab) => {
        if (!tab) throw new Error("The saved tab was not found.");
        dispatch({ type: "hydrate", tab: normalizeRestoredTab(tab) });
        setPersistenceError("");
      })
      .catch((error) => {
        setPersistenceError(String(error));
        throw error;
      })
      .finally(() => loading.current.delete(id));
    loading.current.set(id, promise);
    return promise;
  }, []);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    async function start() {
      try {
        const stopListening = await listen<number>("workspace-flush-request", async ({ payload: requestId }) => {
          try {
            if (timer.current) window.clearTimeout(timer.current);
            await saveQueue.current.flush();
            await invoke("workspace_flush_complete", { requestId, error: null });
          } catch (error) {
            setPersistenceError(String(error));
            await invoke("workspace_flush_complete", { requestId, error: String(error) }).catch(() => {});
          }
        });
        if (disposed) {
          stopListening();
          return;
        }
        unlisten = stopListening;
        const layout = restoreEnabled.current && !skipRestore.current
          ? await invoke<WorkspaceLayout | null>("workspace_load_layout")
          : null;
        if (disposed) return;
        if (layout) {
          const restored: WorkspaceTabsState = {
            ...layout,
            tabs: layout.tabs.map((metadata) => ({
              ...metadata,
              input: "",
              secondary: "",
              parameters: {},
              error: "",
              unloaded: true,
            })),
          };
          previous.current = restored;
          dispatch({ type: "restore", state: restored });
        } else {
          previous.current = null;
        }
        restoring.current = false;
        setReady(true);
        await invoke("workspace_persistence_ready");
      } catch (error) {
        if (!disposed) setPersistenceError(String(error));
      }
    }
    void start();
    return () => { disposed = true; unlisten?.(); };
  }, [restoreAttempt]);

  useLayoutEffect(() => {
    if (restoring.current || !ready) return;
    if (!preferences.restoreWorkspace) {
      if (timer.current) window.clearTimeout(timer.current);
      saveQueue.current.discard();
      previous.current = null;
      return;
    }
    const before = previous.current;
    const metadata = (value: WorkspaceTabsState): WorkspaceLayout => ({
      ...value,
      tabs: value.tabs.map(({ id, name, toolId, mode }) => ({ id, name, toolId, mode })),
    });
    const layout = before && JSON.stringify(metadata(before)) === JSON.stringify(metadata(state))
      ? undefined : metadata(state);
    const changed = state.tabs.filter((tab) => {
      if (tab.unloaded) return false;
      const old = before?.tabs.find((item) => item.id === tab.id);
      if (!old) return true;
      if (old.unloaded) return false;
      return tab.input !== old.input || tab.secondary !== old.secondary ||
        tab.output !== old.output || tab.outputMode !== old.outputMode ||
        tab.parameters !== old.parameters || tab.drafts !== old.drafts ||
        tab.modified !== old.modified || tab.manualRunRequired !== old.manualRunRequired ||
        tab.toolId !== old.toolId || tab.mode !== old.mode;
    });
    previous.current = state;
    if (!layout && changed.length === 0) return;
    saveQueue.current.update(layout, changed);
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      void saveQueue.current.flush().then(() => setPersistenceError(""))
        .catch((error) => setPersistenceError(String(error)));
    }, 500);
  }, [state, ready, preferences.restoreWorkspace]);

  useEffect(() => {
    if (!ready) return;
    let bodyFrame = 0;
    const listFrame = window.requestAnimationFrame(() => {
      // Let WebKit paint the tab list before decoding potentially large documents.
      bodyFrame = window.requestAnimationFrame(() => {
        for (const group of state.groups) {
          void loadTab(group.activeId).catch(() => {});
        }
      });
    });
    return () => {
      window.cancelAnimationFrame(listFrame);
      window.cancelAnimationFrame(bodyFrame);
    };
  }, [ready, state.groups, loadTab]);

  const flushWorkspace = useCallback(async () => {
    if (timer.current) window.clearTimeout(timer.current);
    try {
      await saveQueue.current.flush();
      setPersistenceError("");
    } catch (error) {
      setPersistenceError(String(error));
      throw error;
    }
  }, []);

  const addTab = useCallback(
    (toolId: string, mode: string, groupId?: string, initialInput?: string, options?: NewTabOptions) =>
      dispatch({ type: "add", toolId, mode, groupId, initialInput, options }),
    [],
  );
  const selectTab = useCallback(
    (id: string, groupId?: string) => dispatch({ type: "select", id, groupId }),
    [],
  );
  const closeTab = useCallback(
    (id: string, groupId?: string) => dispatch({ type: "close", id, groupId }),
    [],
  );
  const renameTab = useCallback(
    (id: string, name: string) => dispatch({ type: "rename", id, name }),
    [],
  );
  const patchTab = useCallback(
    (id: string, patch: Partial<Omit<WorkspaceTab, "id" | "name">>) =>
      dispatch({ type: "patch", id, patch }),
    [],
  );
  const duplicateTab = useCallback((id: string) => {
    const copyId = crypto.randomUUID();
    dispatch({ type: "duplicate", id, copyId });
    return copyId;
  }, []);
  const reorderTab = useCallback(
    (id: string, targetId: string, position: "before" | "after") =>
      dispatch({ type: "reorder", id, targetId, position }),
    [],
  );
  const switchTool = useCallback(
    (id: string, toolId: string, defaultMode: string) =>
      dispatch({ type: "switchTool", id, toolId, defaultMode }),
    [],
  );
  const focusGroup = useCallback(
    (groupId: string) => dispatch({ type: "focusGroup", groupId }),
    [],
  );
  const splitTab = useCallback(
    (id: string, groupId: string, direction: SplitDirection, move = false) =>
      dispatch({ type: "split", id, groupId, direction, move }),
    [],
  );
  const moveTab = useCallback(
    (
      id: string,
      fromGroupId: string,
      toGroupId: string,
      targetId?: string,
      position?: "before" | "after",
    ) =>
      dispatch({
        type: "move",
        id,
        fromGroupId,
        toGroupId,
        targetId,
        position,
      }),
    [],
  );
  const unsplitGroup = useCallback(
    (groupId: string) => dispatch({ type: "unsplit", groupId }),
    [],
  );
  return {
    ready, persistenceError, loadTab, flushWorkspace,
    retryRestore: (withoutSavedTabs = false) => {
      if (withoutSavedTabs) {
        skipRestore.current = true;
        updatePreferences({ restoreWorkspace: false });
      }
      setPersistenceError("");
      setRestoreAttempt((attempt) => attempt + 1);
    },
    tabs: state.tabs,
    groups: state.groups,
    activeGroupId: state.activeGroupId,
    splitDirection: state.splitDirection,
    focusGroup,
    splitTab,
    moveTab,
    unsplitGroup,
    activeTab: state.tabs.find((tab) => tab.id === state.activeId)!,
    addTab,
    selectTab,
    closeTab,
    renameTab,
    patchTab,
    duplicateTab,
    reorderTab,
    switchTool,
  };
}
