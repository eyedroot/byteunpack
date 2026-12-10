import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { nextPaletteIndex } from "./command-palette";
import { tools } from "./tools";
import { ToolIcon } from "./tool-icon";
import type { WorkspaceGroup, WorkspaceTab } from "./workspace-tabs";
import { comparisonToolId } from "./workspace-state";
import { useI18n } from "./i18n";
import "./command-palette.css";

export type RecentTab = {
  tab: WorkspaceTab;
  groupId: string;
  groupNumber: number;
};
type Visit = { tabId: string; groupId: string };

export function recordRecentVisit(visits: Visit[], visit: Visit): Visit[] {
  return [
    visit,
    ...visits.filter(
      (item) => item.tabId !== visit.tabId || item.groupId !== visit.groupId,
    ),
  ];
}

export function resolveRecentTabs(
  visits: Visit[],
  tabs: WorkspaceTab[],
  groups: WorkspaceGroup[],
): RecentTab[] {
  return visits.flatMap(({ tabId, groupId }) => {
    const tab = tabs.find((item) => item.id === tabId);
    const groupIndex = groups.findIndex((item) => item.id === groupId);
    return tab && groups[groupIndex]?.tabIds.includes(tabId)
      ? [{ tab, groupId, groupNumber: groupIndex + 1 }]
      : [];
  });
}

export function useRecentTabs(
  tabs: WorkspaceTab[],
  groups: WorkspaceGroup[],
  activeId: string,
  activeGroupId: string,
): RecentTab[] {
  const visits = useRef<Visit[]>([]);
  const current = visits.current[0];
  if (
    !current ||
    current.tabId !== activeId ||
    current.groupId !== activeGroupId
  ) {
    visits.current = recordRecentVisit(visits.current, {
      tabId: activeId,
      groupId: activeGroupId,
    });
  }
  const valid = resolveRecentTabs(visits.current, tabs, groups);
  visits.current = valid.map(({ tab, groupId }) => ({
    tabId: tab.id,
    groupId,
  }));
  const visited = new Set(valid.map(({ tab, groupId }) => `${groupId}/${tab.id}`));
  const tabsById = new Map(tabs.map((tab) => [tab.id, tab]));
  const unvisited = groups.flatMap(({ id: groupId, tabIds }, index) =>
    tabIds.flatMap((tabId) => {
      const tab = tabsById.get(tabId);
      return tab && !visited.has(`${groupId}/${tabId}`)
        ? [{ tab, groupId, groupNumber: index + 1 }]
        : [];
    }),
  );
  return [...valid, ...unvisited];
}

export function RecentTabs({
  entries,
  onChoose,
  onClose,
}: {
  entries: RecentTab[];
  onChoose: (tabId: string, groupId: string) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(entries.length > 1 ? 1 : 0);
  const input = useRef<HTMLInputElement>(null);
  const buttons = useRef(new Map<number, HTMLButtonElement>());
  const filtered = entries.filter(({ tab }) => {
    const tool = tools.find((item) => item.id === tab.toolId);
    return (tab.name + " " + (tab.toolId === comparisonToolId ? t("Compare") : "") + " " + (tool?.name ?? "") + " " + (tool ? t(tool.name) : ""))
      .toLowerCase()
      .includes(query.toLowerCase());
  });
  const selected = Math.max(0, Math.min(index, filtered.length - 1));
  const multipleGroups =
    new Set(entries.map((entry) => entry.groupId)).size > 1;
  useEffect(() => {
    const previous =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    input.current?.focus();
    return () => {
      if (previous?.isConnected) previous.focus();
    };
  }, []);
  useEffect(() => {
    buttons.current.get(selected)?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  return (
    <div className="overlay" onMouseDown={onClose}>
      <div
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label={t("Recent tabs")}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="palette-search">
          <Search size={19} />
          <input
            ref={input}
            role="combobox"
            aria-label={t("Search recent tabs")}
            aria-expanded="true"
            aria-controls="recent-tabs-results"
            aria-activedescendant={
              filtered.length ? `recent-tab-option-${selected}` : undefined
            }
            placeholder={t("Search recent tabs…")}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setIndex(0);
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || event.keyCode === 229)
                return;
              if (
                event.key === "ArrowDown" ||
                event.key === "ArrowUp" ||
                event.key === "Tab"
              ) {
                event.preventDefault();
                const direction =
                  event.key === "Tab"
                    ? event.shiftKey
                      ? "ArrowUp"
                      : "ArrowDown"
                    : event.key;
                setIndex((current) =>
                  nextPaletteIndex(current, filtered.length, direction),
                );
              } else if (event.key === "Enter" && filtered.length) {
                event.preventDefault();
                const entry = filtered[selected];
                onChoose(entry.tab.id, entry.groupId);
              } else if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                onClose();
              }
            }}
          />
          <kbd>ESC</kbd>
        </div>
        <div
          className="palette-list"
          role="listbox"
          id="recent-tabs-results"
          aria-label={t("Recent tabs")}
        >
          {filtered.map(({ tab, groupId, groupNumber }, itemIndex) => {
            const tool = tools.find((item) => item.id === tab.toolId);
            return (
              <button
                type="button"
                role="option"
                tabIndex={-1}
                id={`recent-tab-option-${itemIndex}`}
                aria-selected={selected === itemIndex}
                key={groupId + "/" + tab.id}
                ref={(element) => {
                  if (element) buttons.current.set(itemIndex, element);
                  else buttons.current.delete(itemIndex);
                }}
                onMouseMove={() => setIndex(itemIndex)}
                onClick={() => onChoose(tab.id, groupId)}
              >
                <ToolIcon toolId={tab.toolId} />
                <span className="palette-item-text">
                  <strong><bdi>{tab.toolId === comparisonToolId ? t("Compare") : tab.name}</bdi></strong>
                  <small>
                    {tool ? t(tool.name) : tab.toolId === comparisonToolId ? t("Compare") : tab.toolId}
                    {multipleGroups && ` · ${t("Group {number}", { number: groupNumber })}`}
                  </small>
                </span>
              </button>
            );
          })}
          {!filtered.length && (
            <div className="no-results">{t("No matching tabs")}</div>
          )}
        </div>
      </div>
    </div>
  );
}
