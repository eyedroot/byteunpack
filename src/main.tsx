import { QuickPanel } from "./quick-panel";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { UpdateDialog } from "./update-dialog";
import { CloseTabDialog } from "./close-tab-dialog";
import { LocaleProvider, useI18n } from "./i18n";
import { readText } from "@tauri-apps/plugin-clipboard-manager";
import { findNext, findPrevious, openSearchPanel } from "@codemirror/search";
import { EditorView } from "@codemirror/view";
import {
  Download,
  FileDiff,
  PanelBottom,
  PanelRight,
  PanelLeft,
  Moon,
  Search,
  Settings,
  Star,
  Sun,
} from "lucide-react";
import { networkToolIds, suggestedTools, tools, type Tool } from "./tools";
import { NetworkWorkbench } from "./network-workbench";
import {
  defaultPreferences,
  initializeWindowTheme,
  useEditorFont,
  paletteForTheme,
  PreferencesWindow,
  usePreferences,
  useResolvedTheme,
} from "./preferences";
import { EditorSessions } from "./editor-session";
import { CommandPalette } from "./command-palette";
import { RecentTabs, useRecentTabs } from "./recent-tabs";
import { ToolIcon } from "./tool-icon";
import { Workbench, type PaneView } from "./workbench";
import { AutoRunTab } from "./auto-run-tab";
import { useUpdateOffer } from "./use-update-offer";
import { useToolResults } from "./use-tool-results";
import { useWorkspaceFiles } from "./use-workspace-files";
import { focusedWorkspaceEditor } from "./editor-search";
import {
  displayShortcut,
  findShortcutAction,
  shortcutDefinitions,
  type ShortcutAction,
} from "./shortcuts";
import type { Parameters } from "./tool-options";
import { SplitEditors } from "./split-editors";
import { TabComparison } from "./tab-comparison";
import { comparisonToolId } from "./workspace-state";
import {
  useWorkspaceTabs,
  WorkspaceTabBar,
  type WorkspaceTab,
} from "./workspace-tabs";
import { version } from "../package.json";
import { Button, IconButton } from "./design-system/components";
import "./styles.css";

const isMac = /Mac/i.test(navigator.platform);
const githubRepository = "https://github.com/eyedroot/byteunpack";


function App() {
  const { t, direction } = useI18n();
  useEffect(() => {
    function onContext(event: MouseEvent) {
      const target = event.target;
      if (
        target instanceof Element &&
        !target.closest("input,textarea,[contenteditable=true],.cm-editor")
      )
        event.preventDefault();
    }
    document.addEventListener("contextmenu", onContext);
    return () => document.removeEventListener("contextmenu", onContext);
  }, []);
  const {
    ready: workspaceReady,
    persistenceError,
    retryRestore,
    loadTab,
    flushWorkspace,
    tabs,
    activeTab,
    addTab,
    selectTab,
    closeTab,
    renameTab,
    patchTab,
    switchTool,
    reorderTab,
    groups,
    activeGroupId,
    splitDirection,
    focusGroup,
    splitTab,
    moveTab: moveGroupTab,
    unsplitGroup,
  } = useWorkspaceTabs();
  const {
    id: activeId,
    toolId: selectedId,
    mode,
    input,
    secondary,
    parameters,
    error,
  } = activeTab;
  const hasActiveOutput = activeTab.output !== undefined;
  const recentTabs = useRecentTabs(tabs, groups, activeId, activeGroupId);
  const comparisonVisible = selectedId === comparisonToolId;
  const sourceTabs = tabs.filter((tab) => tab.toolId !== comparisonToolId);
  const [comparisonLayout, setComparisonLayout] = useState<"horizontal" | "vertical">("horizontal");
  const [pendingClose, setPendingClose] = useState<{ id: string; groupId: string; name: string } | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    groupId?: string;
    sourceGroupId?: string;
    panel?: boolean;
    direction?: "horizontal" | "vertical";
  }>({});
  const currentTabs = useRef(tabs);
  currentTabs.current = tabs;
  const [editorSessions] = useState(() => new EditorSessions());
  useEffect(() => {
    editorSessions.retainTabs(new Set(tabs.map((tab) => tab.id)));
  }, [editorSessions, tabs]);
  const currentGroups = useRef(groups);
  currentGroups.current = groups;

  useEffect(() => {
    const onDrag = (event: Event) =>
      setDropTarget((event as CustomEvent).detail);
    window.addEventListener("workspace-tab-drag", onDrag);
    return () => window.removeEventListener("workspace-tab-drag", onDrag);
  }, []);

  const [paneRatios, setPaneRatios] = useState<Record<string, number>>({});
  const [groupViews, setGroupViews] = useState<Record<string, PaneView>>({});
  const [visiblePane, setVisiblePane] = useState<"input" | "output">("input");
  const [suggestions, setSuggestions] = useState<{
    tabId: string;
    toolIds: string[];
  } | null>(null);
  const [palette, setPalette] = useState(false);
  const [recentTabsOpen, setRecentTabsOpen] = useState(false);
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (!isMac) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const header = document.querySelector<HTMLElement>(".titlebar");
        if (!header) return;
        const rect = header.getBoundingClientRect();
        const blocked = [
          ...header.querySelectorAll<HTMLElement>(
            "button, input, label, select, a",
          ),
        ]
          .map((element) => element.getBoundingClientRect())
          .filter((item) => item.width > 0 && item.height > 0)
          .sort((left, right) => left.left - right.left);
        const regions: {
          x: number;
          y: number;
          width: number;
          height: number;
        }[] = [];
        let left =
          rect.left + parseFloat(getComputedStyle(header).paddingLeft);
        for (const item of blocked) {
          if (item.left > left)
            regions.push({
              x: left,
              y: rect.top,
              width: item.left - left,
              height: rect.height,
            });
          left = Math.max(left, item.right);
        }
        if (rect.right > left)
          regions.push({
            x: left,
            y: rect.top,
            width: rect.right - left,
            height: rect.height,
          });
        void invoke("set_drag_regions", { regions }).catch(() => {});
      });
    };
    const observer = new ResizeObserver(update);
    const header = document.querySelector(".titlebar");
    if (header) {
      observer.observe(header);
      header
        .querySelectorAll<HTMLElement>(
          "button, input, label, select, a, .title-leading, .title-actions",
        )
        .forEach((element) => observer.observe(element));
    }
    window.addEventListener("resize", update);
    update();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [direction]);

  const [sidebar, setSidebar] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  function toggleSidebar() {
    if (window.matchMedia("(max-width: 790px)").matches) {
      setSidebar((visible) => !visible);
    } else {
      setSidebarCollapsed((collapsed) => !collapsed);
    }
  }
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const stored = Number(localStorage.getItem("workspace-sidebar-width"));
    return stored >= 150 && stored <= 420 ? stored : 218;
  });
  function sizeSidebar(value: number) {
    const width = Math.round(Math.min(420, Math.max(150, value)));
    setSidebarWidth(width);
    localStorage.setItem("workspace-sidebar-width", String(width));
  }
  const { preferences, updatePreferences } = usePreferences();
  const editorFont = useEditorFont(preferences.fontFamily);
  const theme = useResolvedTheme(preferences.theme);
  const activePalette = paletteForTheme(preferences, theme);
  const { update, updateOpen, setUpdateOpen, replaceOffer } = useUpdateOffer(preferences.autoUpdate);
  const { autoRun, layout } = preferences;
  const networkRunButton = useRef<HTMLButtonElement>(null);
  const filePicker = useRef<HTMLInputElement>(null);
  const renameButton = useRef<HTMLButtonElement>(null);
  const swapButton = useRef<HTMLButtonElement>(null);
  const diffButton = useRef<HTMLButtonElement>(null);
  const inputRevisions = useRef(new Map<string, number>());
  const invalidateInputRequest = useCallback((id: string) => {
    const revision = (inputRevisions.current.get(id) ?? 0) + 1;
    inputRevisions.current.set(id, revision);
    return revision;
  }, []);
  const beginInputRequest = useCallback(
    (id: string) => {
      const revision = invalidateInputRequest(id);
      return () =>
        inputRevisions.current.get(id) === revision &&
        currentTabs.current.some((tab) => tab.id === id);
    },
    [invalidateInputRequest],
  );

  const revealPane = useCallback(
    (tabId: string, groupId: string, pane: "input" | "output") => {
      if (
        !currentGroups.current.some(
          (group) => group.id === groupId && group.activeId === tabId,
        )
      )
        return;
      if (currentGroups.current.length === 1) {
        setVisiblePane(pane);
        return;
      }
      setGroupViews((views) =>
        views[groupId] === "both" ? views : { ...views, [groupId]: pane },
      );
    },
    [],
  );
  const filtered = useMemo(
    () =>
      tools.filter((tool) =>
        `${tool.name} ${tool.description} ${tool.group} ${t(tool.name)} ${t(tool.description)} ${t(tool.group)}`
          .toLowerCase()
          .includes(query.toLowerCase()),
      ),
    [query, t],
  );
  const {
    nextRunRequest, runSplitTab, copiedTab, setCopiedTab, phpStatus, cancelPhp,
    rustStatus, rustVersions, cancelRust, nodeBusy,
    savedTab, setSavedTab, copyTab, saveTab,
  } = useToolResults(currentTabs, patchTab);

  const editTab = useCallback(
    (
      id: string,
      patch: Partial<
        Pick<
          WorkspaceTab,
          "mode" | "input" | "secondary" | "parameters" | "manualRunRequired"
        >
      >,
    ) => {
      invalidateInputRequest(id);
      cancelPhp(id);
      cancelRust(id);
      nextRunRequest(id);
      patchTab(id, { ...patch, modified: true, error: "", diagnostics: undefined });
      setSavedTab((tab) => (tab === id ? null : tab));
      setCopiedTab((tab) => (tab === id ? null : tab));
      setSuggestions((current) => (current?.tabId === id ? null : current));
    },
    [cancelPhp, cancelRust, invalidateInputRequest, nextRunRequest, patchTab],
  );

  const resetWorkspaceView = useCallback(() => {
    setVisiblePane("input");
    setSavedTab(null);
    setCopiedTab(null);
    setSuggestions(null);
    setPalette(false);
    setQuery("");
  }, []);

  const { fileError, dismissFileError } = useWorkspaceFiles(workspaceReady, (files) => {
    resetWorkspaceView();
    revealPane(activeId, activeGroupId, "input");
    for (const { toolId, mode, input, name, parameters } of files) {
      addTab(toolId, mode, activeGroupId, input, { name, parameters });
    }
  });

  const newWorkspaceTab = useCallback(() => {
    resetWorkspaceView();
    revealPane(activeId, activeGroupId, "input");
    const toolId = comparisonVisible ? "json" : selectedId;
    addTab(toolId, comparisonVisible ? "format" : toolId === "rust-runner" ? "stable" : mode);
  }, [
    activeGroupId,
    activeId,
    addTab,
    resetWorkspaceView,
    revealPane,
    selectedId,
    mode,
    comparisonVisible,
  ]);

  const switchWorkspaceTab = useCallback(
    (id: string) => {
      if (id === activeId) return;
      resetWorkspaceView();
      selectTab(id);
    },
    [activeId, comparisonVisible, resetWorkspaceView, selectTab],
  );

  const closeWorkspaceTab = useCallback(
    (id: string, groupId: string) => {
      const tab = currentTabs.current.find((item) => item.id === id);
      const group = currentGroups.current.find((item) => item.id === groupId);
      if (!tab || !group?.tabIds.includes(id)) return;
      if (currentGroups.current.length === 1 && group.tabIds.length === 1) return;
      const shared = currentGroups.current.some((item) => item.id !== groupId && item.tabIds.includes(id));
      if (!shared) {
        cancelPhp(id);
        cancelRust(id);
        nextRunRequest(id);
        invalidateInputRequest(id);
      }
      if (activeId === id && activeGroupId === groupId) resetWorkspaceView();
      closeTab(id, groupId);
    },
    [activeId, activeGroupId, cancelPhp, cancelRust, closeTab, invalidateInputRequest, nextRunRequest, resetWorkspaceView],
  );

  const requestCloseTab = useCallback(
    (id: string, groupId: string) => {
      if (pendingClose) return;
      const tab = currentTabs.current.find((item) => item.id === id);
      const group = currentGroups.current.find((item) => item.id === groupId);
      if (!tab || !group?.tabIds.includes(id)) return;
      if (currentGroups.current.length === 1 && group.tabIds.length === 1) return;
      const shared = currentGroups.current.some((item) => item.id !== groupId && item.tabIds.includes(id));
      const hasContent = tab.unloaded || Boolean(tab.input || tab.secondary || tab.output) ||
        Object.values(tab.drafts ?? {}).some((draft) => Boolean(draft.input || draft.secondary || draft.output));
      if (preferences.confirmCloseTabs && !shared && tab.toolId !== comparisonToolId && hasContent) {
        setPendingClose({ id, groupId, name: tab.name });
      } else {
        closeWorkspaceTab(id, groupId);
      }
    },
    [closeWorkspaceTab, pendingClose, preferences.confirmCloseTabs],
  );

  const showComparison = useCallback(() => {
    if (sourceTabs.length < 2) return;
    const existing = tabs.find((tab) => tab.toolId === comparisonToolId);
    if (existing) {
      const group = groups.find((item) => item.tabIds.includes(existing.id));
      if (group) selectTab(existing.id, group.id);
    } else {
      addTab(comparisonToolId, "", activeGroupId, "", { parameters: { comparisonActiveId: activeId } });
    }
    setPalette(false);
    setQuery("");
  }, [sourceTabs.length, tabs, groups, selectTab, addTab, activeGroupId, activeId]);

  const focusSelectedTool = useRef(false);
  useEffect(() => {
    if (!focusSelectedTool.current || palette) return;
    focusSelectedTool.current = false;
    const panel = document.querySelector(".workspace-group.is-active [data-workspace-panel]");
    if (!panel) return;
    const focusInput = () => {
      const target = panel.querySelector<HTMLElement>(
        ".input-pane .cm-content, .network-host input:enabled",
      ) ?? panel.querySelector<HTMLElement>(".network-workbench .run-actions button:enabled");
      target?.focus();
      return !!target;
    };
    if (focusInput()) return;
    // CodeMirror mounts its editable element after the tool switch commits.
    const observer = new MutationObserver(() => {
      if (focusInput()) observer.disconnect();
    });
    observer.observe(panel, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [palette, activeGroupId, activeId, selectedId]);

  const choose = useCallback(
    (tool: Tool, preferredMode?: string) => {
      invalidateInputRequest(activeId);
      if (tool.id !== selectedId) {
        cancelRust(activeId);
        nextRunRequest(activeId);
      }
      if (comparisonVisible) {
        addTab(tool.id, preferredMode ?? tool.modes[0].value, activeGroupId);
      } else {
        switchTool(activeId, tool.id, preferredMode ?? tool.modes[0].value);
      }
      setCopiedTab(null);
      setSavedTab(null);
      setVisiblePane("input");
      if (tool.id === "diff") {
        setGroupViews((views) => ({ ...views, [activeGroupId]: "both" }));
      } else {
        revealPane(activeId, activeGroupId, "input");
      }
      setPalette(false);
      setQuery("");
      setSidebar(false);
      setSuggestions(null);
    },
    [activeGroupId, activeId, addTab, cancelRust, comparisonVisible, invalidateInputRequest, nextRunRequest, revealPane, selectedId, switchTool],
  );

  const runManually = useCallback(
    async (id: string, groupId: string, installRunner = false) => {
      const tab = currentTabs.current.find((item) => item.id === id);
      if (tab && networkToolIds.has(tab.toolId)) {
        networkRunButton.current?.click();
        return;
      }
      const succeeded = await runSplitTab(id, installRunner, () => revealPane(id, groupId, "input"));
      if (succeeded && tab?.toolId !== "diff")
        revealPane(id, groupId, "output");
    },
    [revealPane, runSplitTab],
  );

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.palette = activePalette;
    document.documentElement.style.setProperty("--editor-font", editorFont);
    document.documentElement.style.setProperty(
      "--editor-font-size",
      `${preferences.fontSize}px`,
    );
  }, [theme, activePalette, editorFont, preferences.fontSize]);

  const pasteTab = useCallback(
    async (tabId: string, groupId: string) => {
      const stillCurrent = beginInputRequest(tabId);
      try {
        const value = await readText();
        if (!stillCurrent()) return;
        editTab(tabId, { input: value });
        revealPane(tabId, groupId, "input");
        const toolIds = suggestedTools(value);
        if (toolIds.length) setSuggestions({ tabId, toolIds });
      } catch (reason) {
        if (stillCurrent())
          patchTab(tabId, {
            error: `Could not read clipboard: ${String(reason)}`,
          });
      }
    },
    [beginInputRequest, editTab, patchTab, revealPane],
  );

  const openSettings = useCallback(() => {
    void invoke("open_settings").catch((reason) =>
      patchTab(activeId, { error: String(reason) }),
    );
  }, [activeId, patchTab]);

  const save = useCallback(() => saveTab(activeTab), [activeTab, saveTab]);

  const changeLayout = useCallback(
    (value: typeof layout) => {
      updatePreferences({ layout: value });
      if (groups.length > 1 && !comparisonVisible) {
        setGroupViews((views) => ({
          ...views,
          [activeGroupId]: value === "single" ? "input" : "both",
        }));
      }
    },
    [activeGroupId, comparisonVisible, groups.length, updatePreferences],
  );

  function togglePalette() {
    setRecentTabsOpen(false);
    setPalette((open) => !open);
    setQuery("");
  }

  function toggleRecentTabs() {
    setPalette(false);
    setQuery("");
    setRecentTabsOpen((open) => !open);
  }

  function selectRecentTab(tabId: string, groupId: string) {
    resetWorkspaceView();
    setRecentTabsOpen(false);
    selectTab(tabId, groupId);
    requestAnimationFrame(() => {
      document.getElementById(`workspace-tab-${groupId}-${tabId}`)?.focus();
    });
  }

  function moveTab(step: number) {
    const group = groups.find((item) => item.id === activeGroupId)!;
    const index = group.tabIds.indexOf(activeId);
    switchWorkspaceTab(
      group.tabIds[(index + step + group.tabIds.length) % group.tabIds.length],
    );
  }

  function editorCommand(command: (editor: EditorView) => boolean) {
    const editor = focusedWorkspaceEditor();
    if (editor) command(editor);
  }

  const actions: Partial<Record<ShortcutAction, () => void>> = {
    toolSearch: togglePalette,
    recentTabs: toggleRecentTabs,
    settings: openSettings,
    newTab: newWorkspaceTab,
    closeTab:
      tabs.length > 1 || groups.length > 1
        ? () => requestCloseTab(activeId, activeGroupId)
        : undefined,
    nextTab:
      groups.find((group) => group.id === activeGroupId)!.tabIds.length > 1
        ? () => moveTab(1)
        : undefined,
    previousTab:
      groups.find((group) => group.id === activeGroupId)!.tabIds.length > 1
        ? () => moveTab(-1)
        : undefined,
    renameTab: () => renameButton.current?.click(),
    findInEditor: () => editorCommand(openSearchPanel),
    findNext: () => editorCommand(findNext),
    findPrevious: () => editorCommand(findPrevious),
    runTool: !comparisonVisible
      ? () => void runManually(activeId, activeGroupId)
      : undefined,
    pasteInput: !comparisonVisible && !activeTab.unloaded && selectedId !== "speed-test"
      ? () => void pasteTab(activeId, activeGroupId)
      : undefined,
    copyOutput:
      !comparisonVisible && hasActiveOutput
        ? () => void copyTab(activeTab)
        : undefined,
    saveOutput:
      !comparisonVisible && hasActiveOutput ? () => void save() : undefined,
    openFile: !comparisonVisible && !activeTab.unloaded && !networkToolIds.has(selectedId)
      ? () => filePicker.current?.click()
      : undefined,
    singlePane: () => changeLayout("single"),
    splitHorizontal: () => changeLayout("horizontal"),
    splitVertical: () => changeLayout("vertical"),
    compareTabs:
      sourceTabs.length > 1 ? showComparison : undefined,
    swapComparison: comparisonVisible
      ? () => swapButton.current?.click()
      : undefined,
    toggleDiff: comparisonVisible
      ? () => diffButton.current?.click()
      : undefined,
    increaseFont: () =>
      updatePreferences({ fontSize: preferences.fontSize + 1 }),
    decreaseFont: () =>
      updatePreferences({ fontSize: preferences.fontSize - 1 }),
    resetFont: () =>
      updatePreferences({ fontSize: defaultPreferences.fontSize }),
    splitGroupRight: !comparisonVisible ? () => splitTab(activeId, activeGroupId, "horizontal") : undefined,
    splitGroupDown: !comparisonVisible ? () => splitTab(activeId, activeGroupId, "vertical") : undefined,
    focusOtherGroup:
      groups.length > 1
        ? () => {
            const other = groups.find((group) => group.id !== activeGroupId);
            if (other) focusGroup(other.id);
          }
        : undefined,
    unsplitGroups:
      groups.length > 1 ? () => unsplitGroup(activeGroupId) : undefined,
  };
  const hint = (action: ShortcutAction) =>
    displayShortcut(preferences.shortcuts[action]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.isComposing) return;
      if (pendingClose) {
        const id = findShortcutAction(preferences.shortcuts, event);
        if (id) {
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }
      if (updateOpen) return;
      if (event.key === "Escape") {
        if (recentTabsOpen) return;
        setPalette(false);
        setSidebar(false);
        return;
      }
      const id = findShortcutAction(preferences.shortcuts, event);
      if (recentTabsOpen && id && id !== "recentTabs" && id !== "toolSearch") {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const action = id && actions[id];
      if (!action) return;
      event.preventDefault();
      event.stopPropagation();
      if (
        !event.repeat ||
        id === "increaseFont" ||
        id === "decreaseFont" ||
        id === "findNext" ||
        id === "findPrevious"
      ) {
        action();
      }
    }
    // Take app shortcuts before the focused editor processes the key.
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [actions, pendingClose, preferences.shortcuts, recentTabsOpen, updateOpen]);

  function readInputFile(file: File, targetId: string, groupId: string) {
    const target = currentTabs.current.find((tab) => tab.id === targetId);
    if (!target) return;
    const selectedId = target.toolId;
    const supportsImage =
      selectedId === "base64-image" ||
      (selectedId === "qr" && target.mode === "decode") ||
      selectedId === "x509";
    const applyInput = (value: string) => {
      editTab(targetId, { input: value, manualRunRequired: true });
      revealPane(targetId, groupId, "input");
    };
    if (file.size > 12 * 1024 * 1024) {
      patchTab(targetId, { error: "Choose a file under 12 MB" });
      return;
    }
    const stillCurrent = beginInputRequest(targetId);
    const reader = new FileReader();
    reader.onload = () => {
      if (!stillCurrent() || typeof reader.result !== "string") return;
      applyInput(reader.result);
    };
    reader.onerror = () => {
      if (stillCurrent())
        patchTab(targetId, { error: "Could not read the file" });
    };
    if (selectedId === "x509" && /\.(pem|crt|cer)$/i.test(file.name)) {
      reader.readAsArrayBuffer(file);
      reader.onload = () => {
        if (!stillCurrent() || !(reader.result instanceof ArrayBuffer)) return;
        const bytes = new Uint8Array(reader.result);
        const text = new TextDecoder().decode(bytes);
        if (text.trimStart().startsWith("-----BEGIN CERTIFICATE-----")) {
          applyInput(text);
        } else {
          const binary = [];
          for (let offset = 0; offset < bytes.length; offset += 8192) {
            binary.push(
              String.fromCharCode(...bytes.subarray(offset, offset + 8192)),
            );
          }
          applyInput(btoa(binary.join("")));
        }
      };
    } else if (selectedId === "x509") {
      reader.readAsDataURL(file);
      reader.onload = () => {
        if (stillCurrent() && typeof reader.result === "string")
          applyInput(reader.result.split(",")[1] ?? "");
      };
    } else if (supportsImage) {
      reader.readAsDataURL(file);
    } else {
      reader.readAsText(file);
    }
  }

  const commandQuery = query.trim().toLowerCase();
  const commands = shortcutDefinitions
    .filter(
      ({ id, label, scope }) =>
        scope === "app" &&
        actions[id] &&
        (label.toLowerCase().includes(commandQuery) || t(label).toLowerCase().includes(commandQuery)),
    )
    .map(({ id, label }) => ({
      name: t(label),
      shortcut: hint(id),
      action: actions[id]!,
    }));


  if (!workspaceReady) {
    return (
      <main className="workspace-storage-status">
        <p role="status">{persistenceError || t("Restoring workspace…")}</p>
        {persistenceError && (
          <div className="workspace-storage-actions">
            <Button variant="primary" onClick={() => retryRestore()}>{t("Retry")}</Button>
            <Button variant="outlined" onClick={() => retryRestore(true)}>
              {t("Continue without restoring")}
            </Button>
          </div>
        )}
      </main>
    );
  }

  return (
    <div className="app-shell" data-platform={isMac ? "mac" : "desktop"}>
      <header
        className="titlebar"
        data-tauri-drag-region={isMac ? undefined : "deep"}
        onDoubleClick={(event) => {
          if (
            isMac &&
            !(event.target as HTMLElement).closest("button,input,label,select")
          ) {
            void invoke("plugin:window|internal_toggle_maximize").catch(
              () => {},
            );
          }
        }}
      >
        <div
          className="title-leading"
          data-tauri-drag-region={isMac ? undefined : "deep"}
        >
          <IconButton
            aria-label={t("Toggle tool sidebar")}
            title={t("Toggle tool sidebar")}
            aria-controls="tool-sidebar"
            onClick={toggleSidebar}
          >
            <PanelLeft />
          </IconButton>
          <div
            className="brand"
            data-tauri-drag-region={isMac ? undefined : "deep"}
          >
            <img className="brand-mark" src="/update-icon.png" alt="" width={24} height={24} draggable={false} />
            <span>ByteUnpack</span>
          </div>
        </div>
        <div className="title-actions">
          <Button
            variant="outlined"
            className="search-trigger"
            onClick={() => {
              setRecentTabsOpen(false);
              setPalette(true);
            }}
          >
            <Search />
            <span>{t("Find tools and commands")}</span>
            {hint("toolSearch") && <kbd>{hint("toolSearch")}</kbd>}
          </Button>
          <label
            className="auto-toggle"
            title={t("Process input automatically as you type")}
          >
            <input
              type="checkbox"
              checked={autoRun}
              onChange={(event) =>
                updatePreferences({ autoRun: event.target.checked })
              }
            />
            <span className="switch" /> {t("Auto run")}
          </label>
          <Button
            className="compare-tabs-button"
            aria-label={t("Compare tabs")}
            disabled={sourceTabs.length < 2}
            title={
              sourceTabs.length < 2 ? t("Open another tab to compare") : t("Compare tabs")
            }
            onClick={showComparison}
          >
            <FileDiff size={15} /> <span>{t("Compare")}</span>
          </Button>
          <IconButton
            aria-label={theme === "dark" ? t("Use light theme") : t("Use dark theme")}
            onClick={() =>
              updatePreferences({ theme: theme === "dark" ? "light" : "dark" })
            }
          >
            {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
          </IconButton>
          <IconButton
            aria-label={t("Settings")}
            title={
              hint("settings") ? `${t("Settings")} (${hint("settings")})` : t("Settings")
            }
            onClick={openSettings}
          >
            <Settings size={17} />
          </IconButton>
        </div>
      </header>
      {update?.updateAvailable && (
        <div className="update-notice">
          <Button variant="primary" aria-haspopup="dialog" onClick={() => setUpdateOpen(true)}>
            <Download aria-hidden="true" />
            {t("ByteUnpack {version} is available", { version: update.latest ?? "" })}
          </Button>
        </div>
      )}
      <div
        className="body"
        data-sidebar-collapsed={sidebarCollapsed || undefined}
        style={
          { "--sidebar-width": sidebarWidth + "px" } as React.CSSProperties
        }
      >
        <aside
          id="tool-sidebar"
          className={`sidebar ${sidebar ? "open" : ""}`}
          aria-label={t("Tools")}
        >
          <div className="sidebar-tools">
            {[...new Set(tools.map((tool) => tool.group))].map((group) => (
              <div className="tool-group" key={group}>
                <div className="group-name">{t(group)}</div>
                {tools
                  .filter((tool) => tool.group === group)
                  .map((tool) => (
                    <Button
                      className={`tool-item ${selectedId === tool.id ? "active" : ""}`}
                      key={tool.id}
                      aria-current={selectedId === tool.id || undefined}
                      onClick={() => choose(tool)}
                    >
                      <ToolIcon toolId={tool.id} />
                      <span>{t(tool.name)}</span>
                    </Button>
                  ))}
              </div>
            ))}
          </div>
          <div className="sidebar-footer">
            <a
              className="sidebar-github-link"
              href={githubRepository}
              onClick={(event) => {
                event.preventDefault();
                void invoke("open_github_repository").catch((reason) =>
                  patchTab(activeId, { error: String(reason) }),
                );
              }}
            >
              <Star size={13} aria-hidden="true" />
              {t("Star on GitHub")}
            </a>
            <span>v{version}</span>
          </div>
        </aside>
        <div
          className="sidebar-resize"
          role="separator"
          tabIndex={0}
          aria-label={t("Resize tool sidebar")}
          aria-orientation="vertical"
          aria-valuemin={150}
          aria-valuemax={420}
          aria-valuenow={sidebarWidth}
          onDoubleClick={() => sizeSidebar(218)}
          onPointerDown={(e) => {
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId))
              sizeSidebar(
                direction === "rtl"
                  ? (e.currentTarget.parentElement?.getBoundingClientRect().right ?? 0) - e.clientX
                  : e.clientX - (e.currentTarget.parentElement?.getBoundingClientRect().left ?? 0),
              );
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault();
              sizeSidebar(sidebarWidth + ((e.key === "ArrowRight") === (direction === "ltr") ? 10 : -10));
            }
          }}
        />
        <SplitEditors layout={splitDirection ?? "horizontal"}>
          {groups.map((group) => {
            const tab = tabs.find((item) => item.id === group.activeId);
            if (!tab) return null;
            const groupTabs = group.tabIds
              .map((id) => tabs.find((item) => item.id === id))
              .filter((item): item is WorkspaceTab => Boolean(item));
            const comparisonTab = groupTabs.find((item) => item.toolId === comparisonToolId);
            return (
              <section
                className={`workspace-group ${group.id === activeGroupId ? "is-active" : ""}`}
                data-workspace-group={group.id}
                data-move-target={
                  (dropTarget.groupId === group.id &&
                    dropTarget.sourceGroupId !== group.id) ||
                  undefined
                }
                key={group.id}
                onPointerDownCapture={() => focusGroup(group.id)}
                onFocusCapture={() => focusGroup(group.id)}
              >
                <AutoRunTab
                  tab={tab}
                  enabled={
                    autoRun && tab.toolId !== comparisonToolId && !networkToolIds.has(tab.toolId)
                  }
                  run={runSplitTab}
                />
                <input
                  ref={group.id === activeGroupId ? filePicker : undefined}
                  type="file"
                  hidden
                  accept={
                    tab.toolId === "x509"
                      ? ".pem,.cer,.crt,.der"
                      : tab.toolId === "base64-image" ||
                          (tab.toolId === "qr" && tab.mode === "decode")
                        ? "image/png,image/jpeg,image/gif,image/webp"
                        : undefined
                  }
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) readInputFile(file, tab.id, group.id);
                    event.target.value = "";
                  }}
                />
                <WorkspaceTabBar
                  groupId={group.id}
                  canClose={groups.length > 1 || group.tabIds.length > 1}
                  tabs={groupTabs}
                  activeId={group.activeId}
                  onAdd={() => {
                    revealPane(tab.id, group.id, "input");
                    const toolId = tab.toolId === comparisonToolId ? "json" : tab.toolId;
                    addTab(toolId, toolId === "json" && tab.toolId === comparisonToolId ? "format" : toolId === "rust-runner" ? "stable" : tab.mode, group.id);
                  }}
                  onSelect={(id) => {
                    selectTab(id, group.id);
                  }}
                  onClose={(id) => {
                    requestCloseTab(id, group.id);
                  }}
                  onReorder={reorderTab}
                  onMove={moveGroupTab}
                  otherGroupId={groups.find((item) => item.id !== group.id)?.id}
                  onUnsplit={unsplitGroup}
                  onSplit={(id, source, direction, move) => {
                    if (id === comparisonTab?.id && !move) return;
                    splitTab(id, source, direction, move);
                  }}
                  onRename={renameTab}
                  renameButtonRef={
                    group.id === activeGroupId ? renameButton : undefined
                  }
                  newTabHint={hint("newTab")}
                  closeTabHint={hint("closeTab")}
                  renameTabHint={hint("renameTab")}
                />
                <main
                  className="main"
                  data-workspace-panel={group.id}
                  id={`workspace-panel-${group.id}`}
                  role="tabpanel"
                  aria-labelledby={`workspace-tab-${group.id}-${tab.id}`}
                >
                  {dropTarget.panel && dropTarget.groupId === group.id && (
                    <div
                      className={`tab-drop-preview ${dropTarget.direction === "vertical" ? "drop-bottom" : dropTarget.direction === "horizontal" ? "drop-right" : "drop-center"}`}
                      aria-hidden="true"
                    >
                      <span className="dock-preview-tab" />
                      <span className="dock-preview-label">
                        {dropTarget.direction === "vertical" ? (
                          <PanelBottom size={16} />
                        ) : (
                          <PanelRight size={16} />
                        )}
                        {dropTarget.direction === "vertical"
                            ? t("Split down")
                          : dropTarget.direction === "horizontal"
                            ? t("Split right")
                            : t("Move to group")}
                      </span>
                    </div>
                  )}
                  {comparisonTab && sourceTabs.length > 0 && (
                    <div style={{ display: tab.id === comparisonTab.id ? "contents" : "none" }}>
                      <TabComparison
                        loadTab={loadTab}
                        persistenceError={persistenceError}
                        tabs={sourceTabs}
                        activeId={String(comparisonTab.parameters.comparisonActiveId ?? sourceTabs[sourceTabs.length - 1].id)}
                        theme={theme}
                        layout={comparisonLayout}
                        onExit={() => requestCloseTab(comparisonTab.id, group.id)}
                        onLayoutChange={setComparisonLayout}
                        swapButtonRef={group.id === activeGroupId ? swapButton : undefined}
                        diffButtonRef={group.id === activeGroupId ? diffButton : undefined}
                        swapHint={hint("swapComparison")}
                        diffHint={hint("toggleDiff")}
                      />
                    </div>
                  )}
                  {tab.toolId === comparisonToolId ? (
                    sourceTabs.length === 0 && (
                      <div className="workspace-storage-status">
                        <p>{t("Open a tab to compare its contents.")}</p>
                        <Button variant="outlined" onClick={() => addTab("json", "format", group.id)}>{t("New tab")}</Button>
                      </div>
                    )
                  ) : tab.unloaded ? (
                    <div className="workspace-storage-status">
                      <p role="status">{persistenceError || t("Loading saved tab…")}</p>
                      {persistenceError && <Button variant="outlined" onClick={() => void loadTab(tab.id).catch(() => {})}>{t("Retry")}</Button>}
                    </div>
                  ) : networkToolIds.has(tab.toolId) ? (
                    <NetworkWorkbench
                      key={tab.id + "/" + tab.toolId}
                      tab={tab}
                      onEdit={(patch) => editTab(tab.id, patch)}
                      onResult={(patch) => patchTab(tab.id, patch)}
                      runHint={hint("runTool")}
                      runButtonRef={group.id === activeGroupId ? networkRunButton : undefined}
                    />
                  ) : (
                    <Workbench
                      tab={tab}
                      groupId={group.id}
                      context={{
                        groups, groupViews, layout, visiblePane, paneRatios, editTab,
                        runManually, pasteTab, copyTab, saveTab, savedTab, copiedTab, phpStatus, cancelPhp,
                        rustStatus, rustVersions, cancelRust, nodeBusy,
                        setSuggestions, addTab, revealPane, switchTool, hint,
                        setGroupViews, setVisiblePane, changeLayout, suggestions,
                        editorSessions, theme, setPaneRatios,
                      }}
                    />
                  )}
                </main>
              </section>
            );
          })}
        </SplitEditors>
      </div>
      {persistenceError && (
        <div className="workspace-storage-status workspace-storage-alert" role="alert">
          {t("Workspace storage")}: {persistenceError}
          <Button variant="outlined" onClick={() => void flushWorkspace().catch(() => {})}>{t("Retry saving")}</Button>
        </div>
      )}
      {fileError && (
        <div className="workspace-storage-status workspace-storage-alert" role="alert">
          {t("Could not open")} {fileError}
          <Button variant="outlined" onClick={dismissFileError}>{t("Dismiss")}</Button>
        </div>
      )}
      {pendingClose && (
        <CloseTabDialog
          name={pendingClose.name}
          onCancel={() => setPendingClose(null)}
          onConfirm={() => {
            closeWorkspaceTab(pendingClose.id, pendingClose.groupId);
            setPendingClose(null);
          }}
        />
      )}
      {update && updateOpen && !pendingClose && <UpdateDialog update={update} beforeInstall={flushWorkspace} onClose={() => setUpdateOpen(false)} onOfferChanged={replaceOffer} />}
      {recentTabsOpen && (
        <RecentTabs
          entries={recentTabs}
          onChoose={selectRecentTab}
          onClose={() => setRecentTabsOpen(false)}
        />
      )}
      {palette && (
        <CommandPalette
          tools={filtered}
          commands={commands}
          query={query}
          onQuery={setQuery}
          onChoose={(tool) => {
            focusSelectedTool.current = true;
            choose(tool);
          }}
          onClose={() => setPalette(false)}
        />
      )}
    </div>
  );
}

function LocalizedApp() {
  const { preferences } = usePreferences();
  return <LocaleProvider preference={preferences.language}>
    {window.location.hash === "#settings" ? (
      <PreferencesWindow />
    ) : window.location.hash === "#quick-panel" ? (
      <QuickPanel />
    ) : (
      <App />
    )}
  </LocaleProvider>;
}

initializeWindowTheme();
createRoot(document.getElementById("root")!).render(
  <React.StrictMode><LocalizedApp /></React.StrictMode>,
);
