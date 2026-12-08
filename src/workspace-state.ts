import type { Parameters } from "./tool-options";
import type { RunnerDiagnostic } from "./runner-diagnostics";
import { runnerSamples } from "./runner-samples";

export type WorkspaceTab = {
  id: string;
  unloaded?: boolean;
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
  diagnostics?: readonly RunnerDiagnostic[];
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

export type WorkspaceGroup = {
  id: string;
  tabIds: string[];
  activeId: string;
};

export type NewTabOptions = Partial<Pick<WorkspaceTab, "name" | "parameters">>;

export const comparisonToolId = "workspace-comparison";
const comparisonTabId = "workspace-comparison";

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
  | { type: "restore"; state: WorkspaceTabsState }
  | { type: "hydrate"; tab: WorkspaceTab }
  | {
      type: "add";
      toolId: string;
      mode: string;
      groupId?: string;
      initialInput?: string;
      options?: NewTabOptions;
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

function createTab(
  number: number,
  toolId: string,
  mode: string,
  input = runnerSamples[toolId] ?? "",
): WorkspaceTab {
  return {
    id: `tab-${number}`,
    name: `Tab ${number}`,
    toolId,
    mode,
    input,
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
    case "restore":
      return action.state;
    case "hydrate":
      return {
        ...state,
        tabs: state.tabs.map((tab) =>
          tab.id === action.tab.id && tab.unloaded
            ? { ...action.tab, name: tab.name, error: "", unloaded: false }
            : tab
        ),
      };
    case "add": {
      const tab = createTab(state.nextNumber, action.toolId, action.mode, action.initialInput);
      if (action.toolId === comparisonToolId) {
        if (state.tabs.some((item) => item.id === comparisonTabId)) return state;
        tab.id = comparisonTabId;
        tab.name = "Compare";
      }
      if (action.options?.name) tab.name = action.options.name;
      if (action.options?.parameters) tab.parameters = action.options.parameters;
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
        nextNumber: state.nextNumber + (action.toolId === comparisonToolId ? 0 : 1),
      };
    }
    case "duplicate": {
      const source = state.tabs.find((tab) => tab.id === action.id);
      if (!source || source.unloaded) return state;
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
      const remainingTabs = state.tabs.filter((tab) =>
        groups.some((item) => item.tabIds.includes(tab.id)),
      );
      if (remainingTabs.every((tab) => tab.toolId === comparisonToolId)) {
        const tab = createTab(state.nextNumber, "json", "format");
        const group = { id: activeGroup.id, tabIds: [tab.id], activeId: tab.id };
        return {
          ...state,
          tabs: [tab],
          groups: [group],
          activeGroupId: group.id,
          activeId: tab.id,
          splitDirection: null,
          nextNumber: state.nextNumber + 1,
        };
      }
      return {
        ...state,
        groups,
        activeGroupId: activeGroup.id,
        activeId: activeGroup.activeId,
        splitDirection: groups.length === 1 ? null : state.splitDirection,
        tabs: remainingTabs,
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
          if (tab.id !== action.id || tab.toolId === action.toolId || tab.unloaded) return tab;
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
            input: runnerSamples[action.toolId] ?? "",
            secondary: "",
            parameters: {},
            output: undefined,
            outputMode: undefined,
            modified: false,
            manualRunRequired: false,
            error: "",
          };
          return { ...tab, ...next, toolId: action.toolId, drafts, error: next.error ?? "", diagnostics: undefined };
        }),
      };
    }
    case "patch":
      return {
        ...state,
        tabs: state.tabs.map((tab) =>
          tab.id === action.id && !tab.unloaded ? { ...tab, ...action.patch } : tab,
        ),
      };
  }
}
