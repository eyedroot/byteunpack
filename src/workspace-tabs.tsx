import { createPortal } from "react-dom";
import { ToolIcon } from "./tool-icon";
import { formatConversionToolIds, tools } from "./tools";
import {
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
  type KeyboardEvent,
  type Ref,
} from "react";
import { Pencil, Plus, X } from "lucide-react";
import type { Parameters } from "./tool-options";
import "./workspace-tabs.css";

export type WorkspaceTab = {
  id: string;
  name: string;
  toolId: string;
  mode: string;
  input: string;
  secondary: string;
  parameters: Parameters;
  output?: string;
  outputMode?: string;
  modified?: boolean;
  manualRunRequired?: boolean;
  error: string;
  drafts?: Record<
    string,
    Pick<
      WorkspaceTab,
      | "mode"
      | "input"
      | "secondary"
      | "parameters"
      | "output"
      | "outputMode"
      | "modified"
      | "manualRunRequired"
      | "error"
    >
  >;
};

function workspaceTabLabel(tab: WorkspaceTab): string {
  if (!formatConversionToolIds.has(tab.toolId)) return tab.name;
  const tool = tools.find(({ id }) => id === tab.toolId);
  return tool ? `${tool.name} · ${tab.name}` : tab.name;
}

export type WorkspaceGroup = {
  id: string;
  tabIds: string[];
  activeId: string;
};

export type SplitDirection = "horizontal" | "vertical";

export type WorkspaceTabsState = {
  groups: WorkspaceGroup[];
  activeGroupId: string;
  splitDirection: SplitDirection | null;
  tabs: WorkspaceTab[];
  activeId: string;
  nextNumber: number;
};

type Action =
  | {
      type: "add";
      toolId: string;
      mode: string;
      groupId?: string;
      initialInput?: string;
    }
  | { type: "duplicate"; id: string; copyId: string }
  | { type: "select"; id: string; groupId?: string }
  | { type: "close"; id: string; groupId?: string }
  | { type: "focusGroup"; groupId: string }
  | {
      type: "split";
      id: string;
      groupId: string;
      direction: SplitDirection;
      move: boolean;
    }
  | {
      type: "move";
      id: string;
      fromGroupId: string;
      toGroupId: string;
      targetId?: string;
      position?: "before" | "after";
    }
  | { type: "unsplit"; groupId: string }
  | { type: "rename"; id: string; name: string }
  | {
      type: "reorder";
      id: string;
      targetId: string;
      position: "before" | "after";
    }
  | { type: "switchTool"; id: string; toolId: string; defaultMode: string }
  | {
      type: "patch";
      id: string;
      patch: Partial<Omit<WorkspaceTab, "id" | "name">>;
    };

function createTab(number: number, toolId: string, mode: string): WorkspaceTab {
  return {
    id: `tab-${number}`,
    name: `Tab ${number}`,
    toolId,
    mode,
    input: "",
    secondary: "",
    parameters: {},
    error: "",
  };
}

export function initialWorkspaceTabs(): WorkspaceTabsState {
  return {
    tabs: [createTab(1, "json", "format")],
    groups: [{ id: "group-1", tabIds: ["tab-1"], activeId: "tab-1" }],
    activeGroupId: "group-1",
    splitDirection: null,
    activeId: "tab-1",
    nextNumber: 2,
  };
}

export function workspaceTabsReducer(
  state: WorkspaceTabsState,
  action: Action,
): WorkspaceTabsState {
  switch (action.type) {
    case "add": {
      const tab = {
        ...createTab(state.nextNumber, action.toolId, action.mode),
        input: action.initialInput ?? "",
      };
      const groupId = action.groupId ?? state.activeGroupId;
      if (!state.groups.some((group) => group.id === groupId)) return state;
      return {
        ...state,
        tabs: [...state.tabs, tab],
        groups: state.groups.map((group) =>
          group.id === groupId
            ? { ...group, tabIds: [...group.tabIds, tab.id], activeId: tab.id }
            : group,
        ),
        activeGroupId: groupId,
        activeId: tab.id,
        nextNumber: state.nextNumber + 1,
      };
    }
    case "duplicate": {
      const source = state.tabs.find((tab) => tab.id === action.id);
      if (!source) return state;
      const copy = {
        ...source,
        id: action.copyId,
        name: source.name + " copy",
      };
      return {
        ...state,
        tabs: [...state.tabs, copy],
        groups: state.groups.map((group) =>
          group.id === state.activeGroupId
            ? { ...group, tabIds: [...group.tabIds, copy.id] }
            : group,
        ),
        nextNumber: state.nextNumber + 1,
      };
    }
    case "focusGroup": {
      const group = state.groups.find((item) => item.id === action.groupId);
      return group && group.id !== state.activeGroupId
        ? { ...state, activeGroupId: group.id, activeId: group.activeId }
        : state;
    }
    case "select": {
      const group = state.groups.find(
        (item) =>
          item.id === (action.groupId ?? state.activeGroupId) &&
          item.tabIds.includes(action.id),
      );
      if (!group) return state;
      return {
        ...state,
        activeGroupId: group.id,
        activeId: action.id,
        groups: state.groups.map((item) =>
          item.id === group.id ? { ...item, activeId: action.id } : item,
        ),
      };
    }
    case "close": {
      const group = state.groups.find(
        (item) => item.id === (action.groupId ?? state.activeGroupId),
      );
      const index = group?.tabIds.indexOf(action.id) ?? -1;
      if (
        !group ||
        index < 0 ||
        (state.groups.length === 1 && group.tabIds.length === 1)
      )
        return state;
      const remaining = group.tabIds.filter((id) => id !== action.id);
      const groups = state.groups.flatMap((item) =>
        item.id !== group.id
          ? [item]
          : remaining.length
            ? [
                {
                  ...item,
                  tabIds: remaining,
                  activeId:
                    item.activeId === action.id
                      ? remaining[Math.min(index, remaining.length - 1)]
                      : item.activeId,
                },
              ]
            : [],
      );
      const activeGroup =
        groups.find((item) => item.id === state.activeGroupId) ?? groups[0];
      return {
        ...state,
        groups,
        activeGroupId: activeGroup.id,
        activeId: activeGroup.activeId,
        splitDirection: groups.length === 1 ? null : state.splitDirection,
        tabs: state.tabs.filter((tab) =>
          groups.some((item) => item.tabIds.includes(tab.id)),
        ),
      };
    }
    case "split": {
      const group = state.groups.find((item) => item.id === action.groupId);
      if (
        !group ||
        !group.tabIds.includes(action.id) ||
        state.groups.length > 1
      )
        return state;
      const remaining = group.tabIds.filter((id) => id !== action.id);
      const source =
        action.move && remaining.length
          ? {
              ...group,
              tabIds: remaining,
              activeId:
                group.activeId === action.id ? remaining[0] : group.activeId,
            }
          : group;
      const nextGroup = {
        id: group.id === "group-1" ? "group-2" : "group-1",
        tabIds: [action.id],
        activeId: action.id,
      };
      return {
        ...state,
        groups: [source, nextGroup],
        splitDirection: action.direction,
        activeGroupId: nextGroup.id,
        activeId: action.id,
      };
    }
    case "move": {
      const from = state.groups.find(
        (group) => group.id === action.fromGroupId,
      );
      const to = state.groups.find((group) => group.id === action.toGroupId);
      if (!from || !to || !from.tabIds.includes(action.id)) return state;
      if (action.targetId === action.id && from.id === to.id) return state;
      const targetIds = to.tabIds.filter((id) => id !== action.id);
      const index = action.targetId ? targetIds.indexOf(action.targetId) : -1;
      targetIds.splice(
        index < 0
          ? targetIds.length
          : index + (action.position === "after" ? 1 : 0),
        0,
        action.id,
      );
      const sourceIds = from.tabIds.filter((id) => id !== action.id);
      const groups = state.groups.flatMap((group) => {
        if (group.id === to.id)
          return [{ ...group, tabIds: targetIds, activeId: action.id }];
        if (group.id === from.id)
          return sourceIds.length
            ? [
                {
                  ...group,
                  tabIds: sourceIds,
                  activeId:
                    group.activeId === action.id
                      ? sourceIds[0]
                      : group.activeId,
                },
              ]
            : [];
        return [group];
      });
      return {
        ...state,
        groups,
        activeGroupId: to.id,
        activeId: action.id,
        splitDirection: groups.length === 1 ? null : state.splitDirection,
      };
    }
    case "unsplit": {
      const group = state.groups.find((item) => item.id === action.groupId);
      if (!group || state.groups.length === 1) return state;
      const other = state.groups.find((item) => item.id !== action.groupId)!;
      const tabIds = [
        ...other.tabIds,
        ...group.tabIds.filter((id) => !other.tabIds.includes(id)),
      ];
      const merged = { ...other, tabIds, activeId: group.activeId };
      return {
        ...state,
        groups: [merged],
        activeGroupId: merged.id,
        activeId: merged.activeId,
        splitDirection: null,
      };
    }
    case "rename": {
      const name = action.name.trim();
      if (!name) return state;
      return {
        ...state,
        tabs: state.tabs.map((tab) =>
          tab.id === action.id ? { ...tab, name } : tab,
        ),
      };
    }
    case "reorder": {
      const source = state.tabs.find((tab) => tab.id === action.id);
      if (
        !source ||
        action.id === action.targetId ||
        !state.tabs.some((tab) => tab.id === action.targetId)
      )
        return state;
      const tabs = state.tabs.filter((tab) => tab.id !== action.id);
      const target = tabs.findIndex((tab) => tab.id === action.targetId);
      tabs.splice(target + (action.position === "after" ? 1 : 0), 0, source);
      return {
        ...state,
        tabs,
        groups: state.groups.map((group) => {
          if (
            !group.tabIds.includes(action.id) ||
            !group.tabIds.includes(action.targetId)
          )
            return group;
          const tabIds = group.tabIds.filter((id) => id !== action.id);
          const targetIndex = tabIds.indexOf(action.targetId);
          tabIds.splice(
            targetIndex + (action.position === "after" ? 1 : 0),
            0,
            action.id,
          );
          return { ...group, tabIds };
        }),
      };
    }
    case "switchTool": {
      return {
        ...state,
        tabs: state.tabs.map((tab) => {
          if (tab.id !== action.id || tab.toolId === action.toolId) return tab;
          const {
            mode, input, secondary, parameters, output, outputMode, modified,
            manualRunRequired, error,
          } = tab;
          const drafts = {
            ...tab.drafts,
            [tab.toolId]: {
              mode,
              input,
              secondary,
              parameters,
              output,
              outputMode,
              modified,
              manualRunRequired,
              error,
            },
          };
          const next = drafts[action.toolId] ?? {
            mode: action.defaultMode,
            input: "",
            secondary: "",
            parameters: {},
            output: undefined,
            outputMode: undefined,
            modified: false,
            manualRunRequired: false,
            error: "",
          };
          return { ...tab, ...next, toolId: action.toolId, drafts };
        }),
      };
    }
    case "patch":
      return {
        ...state,
        tabs: state.tabs.map((tab) =>
          tab.id === action.id ? { ...tab, ...action.patch } : tab,
        ),
      };
  }
}

export function useWorkspaceTabs() {
  const [state, dispatch] = useReducer(
    workspaceTabsReducer,
    undefined,
    initialWorkspaceTabs,
  );
  const addTab = useCallback(
    (toolId: string, mode: string, groupId?: string, initialInput?: string) =>
      dispatch({ type: "add", toolId, mode, groupId, initialInput }),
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

type WorkspaceTabBarProps = {
  tabs: WorkspaceTab[];
  activeId: string;
  groupId?: string;
  canClose?: boolean;
  otherGroupId?: string;
  onUnsplit?: (groupId: string) => void;
  onMove?: (
    id: string,
    fromGroupId: string,
    toGroupId: string,
    targetId?: string,
    position?: "before" | "after",
  ) => void;
  onSplit?: (
    id: string,
    groupId: string,
    direction: SplitDirection,
    move: boolean,
  ) => void;
  onAdd: () => void;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onRename: (id: string, name: string) => void;
  renameButtonRef?: Ref<HTMLButtonElement>;
  newTabHint?: string;
  closeTabHint?: string;
  renameTabHint?: string;
  onReorder?: (
    id: string,
    targetId: string,
    position: "before" | "after",
  ) => void;
  onSplitDrop?: (id: string, side: "left" | "right") => void;
};

export function WorkspaceTabBar({
  tabs,
  activeId,
  groupId,
  canClose = true,
  otherGroupId,
  onUnsplit,
  onMove,
  onSplit,
  onAdd,
  onSelect,
  onClose,
  onRename,
  renameButtonRef,
  newTabHint,
  closeTabHint,
  renameTabHint,
  onReorder,
  onSplitDrop,
}: WorkspaceTabBarProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const editingInput = useRef<HTMLInputElement>(null);
  const tabButtons = useRef(new Map<string, HTMLButtonElement>());
  const drag = useRef<{
    id: string;
    x: number;
    y: number;
    moved: boolean;
  } | null>(null);
  const suppressClick = useRef(false);
  const [insertion, setInsertion] = useState<{
    tabId?: string;
    groupId?: string;
    position?: "before" | "after";
  }>({});
  useEffect(() => {
    const update = (event: Event) =>
      setInsertion((event as CustomEvent).detail);
    window.addEventListener("workspace-tab-drag", update);
    return () => window.removeEventListener("workspace-tab-drag", update);
  }, []);
  const [ghost, setGhost] = useState<{
    id: string;
    x: number;
    y: number;
    target: ReturnType<typeof targetAt>;
  } | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(
    null,
  );
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    menuRef.current
      ?.querySelector<HTMLButtonElement>("button:enabled")
      ?.focus();
    function dismiss(event: globalThis.PointerEvent) {
      if (!menuRef.current?.contains(event.target as Node)) setMenu(null);
    }
    function escape(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") {
        setMenu(null);
        tabButtons.current.get(menu!.id)?.focus();
      }
    }
    window.addEventListener("pointerdown", dismiss);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("pointerdown", dismiss);
      window.removeEventListener("keydown", escape);
    };
  }, [menu]);

  function targetAt(
    x: number,
    y: number,
  ): {
    tabId?: string;
    groupId?: string;
    position?: "before" | "after";
    direction?: SplitDirection;
    panel?: boolean;
    side?: "left" | "right";
  } {
    const element = document.elementFromPoint(x, y);
    const tabElement = element?.closest<HTMLElement>("[data-workspace-tab]");
    const groupElement = element?.closest<HTMLElement>(
      "[data-workspace-group]",
    );
    const targetGroupId = groupElement?.dataset.workspaceGroup;
    if (tabElement) {
      const bounds = tabElement.getBoundingClientRect();
      return {
        tabId: tabElement.dataset.workspaceTab!,
        groupId: targetGroupId,
        position: x < bounds.left + bounds.width / 2 ? "before" : "after",
      };
    }
    const panel = element?.closest<HTMLElement>("[data-workspace-panel]");
    if (panel && targetGroupId) {
      if (targetGroupId !== groupId)
        return { groupId: targetGroupId, panel: true };
      if (otherGroupId) return {};
      const rect = panel.getBoundingClientRect();
      const right = (rect.right - x) / rect.width;
      const bottom = (rect.bottom - y) / rect.height;
      if (right < 0.2 && right <= bottom)
        return { groupId: targetGroupId, direction: "horizontal", panel: true };
      if (bottom < 0.2)
        return { groupId: targetGroupId, direction: "vertical", panel: true };
      return {};
    }
    if (targetGroupId) return { groupId: targetGroupId };
    const legacyPanel = document.querySelector<HTMLElement>("#workspace-panel");
    const rect = legacyPanel?.getBoundingClientRect();
    if (
      rect &&
      x >= rect.left &&
      x <= rect.right &&
      y >= rect.top &&
      y <= rect.bottom
    ) {
      return { side: x < rect.left + rect.width / 2 ? "left" : "right" };
    }
    return {};
  }

  function notifyDrag(target: ReturnType<typeof targetAt> | null) {
    window.dispatchEvent(
      new CustomEvent("workspace-tab-drag", {
        detail: target ? { ...target, sourceGroupId: groupId } : {},
      }),
    );
  }

  useEffect(() => {
    if (editingId) {
      editingInput.current?.focus();
      editingInput.current?.select();
    }
  }, [editingId]);

  function beginRename(tab: WorkspaceTab) {
    setEditingId(tab.id);
    setDraftName(tab.name);
  }

  function finishRename(tab: WorkspaceTab) {
    onRename(tab.id, draftName);
    setEditingId(null);
  }

  function navigateTabs(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    let nextIndex: number;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft")
      nextIndex = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = tabs.length - 1;
    else return;
    event.preventDefault();
    const nextId = tabs[nextIndex].id;
    onSelect(nextId);
    tabButtons.current.get(nextId)?.focus();
  }

  return (
    <div className="workspace-tabs">
      <div
        className="workspace-tab-list"
        role="tablist"
        aria-label="Workspace tabs"
      >
        {tabs.map((tab, index) => (
          <div
            className={`workspace-tab ${tab.id === activeId ? "is-active" : ""} ${dragging === tab.id ? "is-dragging" : ""}`}
            data-workspace-tab={tab.id}
            data-insertion={
              insertion.groupId === groupId && insertion.tabId === tab.id
                ? insertion.position
                : undefined
            }
            key={tab.id}
            onContextMenu={(event) => {
              if ((event.target as HTMLElement).closest("input")) return;
              event.preventDefault();
              setMenu({ id: tab.id, x: event.clientX, y: event.clientY });
            }}
          >
            {editingId === tab.id ? (
              <input
                ref={editingInput}
                className="workspace-tab-name-input"
                aria-label="Tab name"
                value={draftName}
                maxLength={120}
                onChange={(event) => setDraftName(event.target.value)}
                onBlur={() => finishRename(tab)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    finishRename(tab);
                    requestAnimationFrame(() =>
                      tabButtons.current.get(tab.id)?.focus(),
                    );
                  } else if (event.key === "Escape") {
                    event.preventDefault();
                    setEditingId(null);
                    requestAnimationFrame(() =>
                      tabButtons.current.get(tab.id)?.focus(),
                    );
                  }
                  event.stopPropagation();
                }}
              />
            ) : (
              <button
                ref={(element) => {
                  if (element) tabButtons.current.set(tab.id, element);
                  else tabButtons.current.delete(tab.id);
                }}
                className="workspace-tab-select"
                role="tab"
                id={`workspace-tab-${groupId}-${tab.id}`}
                aria-controls={`workspace-panel-${groupId}`}
                aria-selected={tab.id === activeId}
                tabIndex={tab.id === activeId ? 0 : -1}
                title={workspaceTabLabel(tab)}
                onPointerDown={(event) => {
                  if (event.button !== 0) return;
                  suppressClick.current = false;
                  event.currentTarget.setPointerCapture(event.pointerId);
                  drag.current = {
                    id: tab.id,
                    x: event.clientX,
                    y: event.clientY,
                    moved: false,
                  };
                }}
                onPointerMove={(event) => {
                  const current = drag.current;
                  if (!current || current.id !== tab.id) return;
                  if (
                    !current.moved &&
                    Math.hypot(
                      event.clientX - current.x,
                      event.clientY - current.y,
                    ) >= 6
                  ) {
                    current.moved = true;
                    setDragging(tab.id);
                  }
                  if (current.moved) {
                    const target = targetAt(event.clientX, event.clientY);
                    setGhost({
                      id: tab.id,
                      x: event.clientX,
                      y: event.clientY,
                      target,
                    });
                    notifyDrag(target);
                  }
                }}
                onPointerUp={(event) => {
                  const current = drag.current;
                  drag.current = null;
                  setDragging(null);
                  setGhost(null);
                  notifyDrag(null);
                  if (!current?.moved) return;
                  suppressClick.current = true;
                  const target = targetAt(event.clientX, event.clientY);
                  if (
                    groupId &&
                    target.direction &&
                    target.groupId === groupId
                  ) {
                    onSplit?.(tab.id, groupId, target.direction, true);
                  } else if (groupId && target.groupId) {
                    onMove?.(
                      tab.id,
                      groupId,
                      target.groupId,
                      target.tabId,
                      target.position,
                    );
                  } else if (target.side) onSplitDrop?.(tab.id, target.side);
                  else if (target.tabId && target.position)
                    onReorder?.(tab.id, target.tabId, target.position);
                }}
                onPointerCancel={() => {
                  drag.current = null;
                  setDragging(null);
                  setGhost(null);
                  notifyDrag(null);
                }}
                onLostPointerCapture={() => {
                  if (!drag.current) return;
                  suppressClick.current = drag.current.moved;
                  drag.current = null;
                  setDragging(null);
                  setGhost(null);
                  notifyDrag(null);
                }}
                onClick={() => {
                  if (suppressClick.current) {
                    suppressClick.current = false;
                    return;
                  }
                  onSelect(tab.id);
                }}
                onDoubleClick={() => beginRename(tab)}
                onKeyDown={(event) => navigateTabs(event, index)}
              >
                <ToolIcon toolId={tab.toolId} />
                <span className="workspace-tab-label">{workspaceTabLabel(tab)}</span>
              </button>
            )}
            {tab.id === activeId && editingId !== tab.id && (
              <button
                className="workspace-tab-action"
                aria-label={`Rename ${tab.name}`}
                ref={renameButtonRef}
                title={
                  renameTabHint ? `Rename tab (${renameTabHint})` : "Rename tab"
                }
                onClick={() => beginRename(tab)}
              >
                <Pencil size={13} />
              </button>
            )}
            {canClose && (tabs.length > 1 || groupId) && (
              <button
                className="workspace-tab-action"
                aria-label={`Close ${tab.name}`}
                title={
                  closeTabHint ? `Close tab (${closeTabHint})` : "Close tab"
                }
                onClick={() => onClose(tab.id)}
              >
                <X size={14} />
              </button>
            )}
          </div>
        ))}
      </div>
      {ghost &&
        (() => {
          const tab = tabs.find((item) => item.id === ghost.id);
          if (!tab) return null;
          const valid = Boolean(
            ghost.target.groupId || ghost.target.side || ghost.target.tabId,
          );
          return createPortal(
            <div
              className={`workspace-drag-ghost ${valid ? "" : "is-invalid"}`}
              style={{
                left: Math.max(
                  4,
                  Math.min(ghost.x + 14, window.innerWidth - 172),
                ),
                top: Math.max(
                  4,
                  Math.min(ghost.y + 14, window.innerHeight - 88),
                ),
              }}
              aria-hidden="true"
            >
              <div className="workspace-drag-ghost-tab">
                <ToolIcon toolId={tab.toolId} />
                <span>{workspaceTabLabel(tab)}</span>
              </div>
              <div className="workspace-drag-ghost-page">
                <span />
                <span />
                <span />
              </div>
            </div>,
            document.body,
          );
        })()}
      {menu &&
        (() => {
          const tab = tabs.find((item) => item.id === menu.id);
          if (!tab) return null;
          return (
            <div
              ref={menuRef}
              className="workspace-context-menu"
              role="menu"
              onKeyDown={(event) => {
                if (
                  !["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)
                )
                  return;
                event.preventDefault();
                const items = Array.from(
                  event.currentTarget.querySelectorAll<HTMLButtonElement>(
                    "button:enabled",
                  ),
                );
                const index = items.indexOf(
                  document.activeElement as HTMLButtonElement,
                );
                const next =
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? items.length - 1
                      : (index +
                          (event.key === "ArrowDown" ? 1 : -1) +
                          items.length) %
                        items.length;
                items[next]?.focus();
              }}
              style={{
                left: Math.min(menu.x, window.innerWidth - 190),
                top: Math.min(
                  menu.y,
                  window.innerHeight - (groupId ? 165 : 125),
                ),
              }}
            >
              <button
                role="menuitem"
                onClick={() => {
                  setMenu(null);
                  beginRename(tab);
                }}
              >
                Rename
              </button>
              {!otherGroupId && (
                <button
                  role="menuitem"
                  onClick={() => {
                    setMenu(null);
                    if (groupId && onSplit)
                      onSplit(tab.id, groupId, "horizontal", false);
                    else onSplitDrop?.(tab.id, "right");
                  }}
                >
                  Split Right
                </button>
              )}
              {groupId && onSplit && !otherGroupId && (
                <button
                  role="menuitem"
                  onClick={() => {
                    setMenu(null);
                    onSplit(tab.id, groupId, "vertical", false);
                  }}
                >
                  Split Down
                </button>
              )}
              {groupId && otherGroupId && onMove && (
                <button
                  role="menuitem"
                  onClick={() => {
                    setMenu(null);
                    onMove(tab.id, groupId, otherGroupId);
                  }}
                >
                  Move to Other Group
                </button>
              )}
              {groupId && otherGroupId && onUnsplit && (
                <button
                  role="menuitem"
                  onClick={() => {
                    setMenu(null);
                    onUnsplit(groupId);
                  }}
                >
                  Unsplit
                </button>
              )}
              <button
                role="menuitem"
                disabled={!canClose || (tabs.length < 2 && !groupId)}
                onClick={() => {
                  setMenu(null);
                  onClose(tab.id);
                }}
              >
                Close tab
              </button>
            </div>
          );
        })()}
      <button
        className="workspace-add-tab"
        aria-label="New tab"
        title={newTabHint ? `New tab (${newTabHint})` : "New tab"}
        onClick={onAdd}
      >
        <Plus size={16} />
      </button>
    </div>
  );
}
