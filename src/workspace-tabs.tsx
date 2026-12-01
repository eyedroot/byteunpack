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
  error: string;
};

export type WorkspaceTabsState = {
  tabs: WorkspaceTab[];
  activeId: string;
  nextNumber: number;
};

type Action =
  | { type: "add"; toolId: string; mode: string }
  | { type: "select"; id: string }
  | { type: "close"; id: string }
  | { type: "rename"; id: string; name: string }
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
      const tab = createTab(state.nextNumber, action.toolId, action.mode);
      return {
        tabs: [...state.tabs, tab],
        activeId: tab.id,
        nextNumber: state.nextNumber + 1,
      };
    }
    case "select":
      return state.tabs.some((tab) => tab.id === action.id)
        ? { ...state, activeId: action.id }
        : state;
    case "close": {
      if (state.tabs.length === 1) return state;
      const index = state.tabs.findIndex((tab) => tab.id === action.id);
      if (index < 0) return state;
      const tabs = state.tabs.filter((tab) => tab.id !== action.id);
      const activeId =
        state.activeId === action.id
          ? tabs[Math.min(index, tabs.length - 1)].id
          : state.activeId;
      return { ...state, tabs, activeId };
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
    (toolId: string, mode: string) => dispatch({ type: "add", toolId, mode }),
    [],
  );
  const selectTab = useCallback(
    (id: string) => dispatch({ type: "select", id }),
    [],
  );
  const closeTab = useCallback(
    (id: string) => dispatch({ type: "close", id }),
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
  return {
    tabs: state.tabs,
    activeTab: state.tabs.find((tab) => tab.id === state.activeId)!,
    addTab,
    selectTab,
    closeTab,
    renameTab,
    patchTab,
  };
}

type WorkspaceTabBarProps = {
  tabs: WorkspaceTab[];
  activeId: string;
  onAdd: () => void;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onRename: (id: string, name: string) => void;
  renameButtonRef?: Ref<HTMLButtonElement>;
  newTabHint?: string;
  closeTabHint?: string;
  renameTabHint?: string;
};

export function WorkspaceTabBar({
  tabs,
  activeId,
  onAdd,
  onSelect,
  onClose,
  onRename,
  renameButtonRef,
  newTabHint,
  closeTabHint,
  renameTabHint,
}: WorkspaceTabBarProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const editingInput = useRef<HTMLInputElement>(null);
  const tabButtons = useRef(new Map<string, HTMLButtonElement>());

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
            className={`workspace-tab ${tab.id === activeId ? "is-active" : ""}`}
            key={tab.id}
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
                  } else if (event.key === "Escape") {
                    event.preventDefault();
                    setEditingId(null);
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
                aria-selected={tab.id === activeId}
                tabIndex={tab.id === activeId ? 0 : -1}
                title={tab.name}
                onClick={() => onSelect(tab.id)}
                onDoubleClick={() => beginRename(tab)}
                onKeyDown={(event) => navigateTabs(event, index)}
              >
                {tab.name}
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
            {tabs.length > 1 && (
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
