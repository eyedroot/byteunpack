import { createPortal } from "react-dom";
import { useEffect, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { FileDiff, Pencil, Plus, X } from "lucide-react";
import { ToolIcon } from "./tool-icon";
import { formatConversionToolIds, tools } from "./tools";
import type { WorkspaceTab, SplitDirection } from "./workspace-state";
import { comparisonToolId } from "./workspace-state";
import { useI18n } from "./i18n";
import "./workspace-tabs.css";

export { initialWorkspaceTabs, workspaceTabsReducer } from "./workspace-state";
export type { WorkspaceTab, WorkspaceGroup, WorkspaceTabsState, SplitDirection } from "./workspace-state";
export { useWorkspaceTabs } from "./use-workspace";

function workspaceTabLabel(tab: WorkspaceTab, t: ReturnType<typeof useI18n>["t"]): string {
  if (tab.toolId === comparisonToolId) return t("Compare");
  if (!formatConversionToolIds.has(tab.toolId)) return tab.name;
  const tool = tools.find(({ id }) => id === tab.toolId);
  return tool ? `${t(tool.name)} · ${tab.name}` : tab.name;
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
  const { t, direction } = useI18n();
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
        position: (x < bounds.left + bounds.width / 2) === (direction === "ltr") ? "before" : "after",
      };
    }
    const panel = element?.closest<HTMLElement>("[data-workspace-panel]");
    if (panel && targetGroupId) {
      if (targetGroupId !== groupId)
        return { groupId: targetGroupId, panel: true };
      if (otherGroupId) return {};
      const rect = panel.getBoundingClientRect();
      const right = direction === "rtl" ? (x - rect.left) / rect.width : (rect.right - x) / rect.width;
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
    if (event.key === (direction === "rtl" ? "ArrowLeft" : "ArrowRight")) nextIndex = (index + 1) % tabs.length;
    else if (event.key === (direction === "rtl" ? "ArrowRight" : "ArrowLeft"))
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
        aria-label={t("Workspace tabs")}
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
                aria-label={t("Tab name")}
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
                title={workspaceTabLabel(tab, t)}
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
                {tab.toolId === comparisonToolId ? <FileDiff size={16} aria-hidden="true" /> : <ToolIcon toolId={tab.toolId} />}
                <bdi className="workspace-tab-label">{workspaceTabLabel(tab, t)}</bdi>
              </button>
            )}
            {tab.id === activeId && editingId !== tab.id && (
              <button
                className="workspace-tab-action"
                aria-label={t("Rename {name}", { name: tab.toolId === comparisonToolId ? t("Compare") : tab.name })}
                ref={renameButtonRef}
                title={
                  renameTabHint ? `${t("Rename tab")} (${renameTabHint})` : t("Rename tab")
                }
                onClick={() => beginRename(tab)}
              >
                <Pencil size={13} />
              </button>
            )}
            {canClose && (tabs.length > 1 || groupId) && (
              <button
                className="workspace-tab-action"
                aria-label={t("Close {name}", { name: tab.toolId === comparisonToolId ? t("Compare") : tab.name })}
                title={
                  closeTabHint ? `${t("Close tab")} (${closeTabHint})` : t("Close tab")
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
                <bdi>{workspaceTabLabel(tab, t)}</bdi>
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
                {t("Rename")}
              </button>
              {!otherGroupId && tab.toolId !== comparisonToolId && (
                <button
                  role="menuitem"
                  onClick={() => {
                    setMenu(null);
                    if (groupId && onSplit)
                      onSplit(tab.id, groupId, "horizontal", false);
                    else onSplitDrop?.(tab.id, "right");
                  }}
                >
                  {t("Split Right")}
                </button>
              )}
              {groupId && onSplit && !otherGroupId && tab.toolId !== comparisonToolId && (
                <button
                  role="menuitem"
                  onClick={() => {
                    setMenu(null);
                    onSplit(tab.id, groupId, "vertical", false);
                  }}
                >
                  {t("Split Down")}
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
                  {t("Move to Other Group")}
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
                  {t("Unsplit")}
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
                {t("Close tab")}
              </button>
            </div>
          );
        })()}
      <button
        className="workspace-add-tab"
        aria-label={t("New tab")}
        title={newTabHint ? `${t("New tab")} (${newTabHint})` : t("New tab")}
        onClick={onAdd}
      >
        <Plus size={16} />
      </button>
    </div>
  );
}
