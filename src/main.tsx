import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { UpdateDialog } from "./update-dialog";
import type { UpdateResult } from "./preferences";
import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager";
import CodeMirror from "@uiw/react-codemirror";
import { findNext, findPrevious, openSearchPanel } from "@codemirror/search";
import { EditorView } from "@codemirror/view";
import {
  Check,
  ChevronRight,
  ClipboardPaste,
  Copy,
  FileDiff,
  PanelBottom,
  PanelRight,
  PanelLeft,
  Moon,
  Play,
  Search,
  Settings,
  Sun,
  X,
} from "lucide-react";
import { suggestedTools, tools, type Tool } from "./tools";
import {
  defaultPreferences,
  initializeWindowTheme,
  useEditorFont,
  paletteForTheme,
  PreferencesWindow,
  useAutomaticUpdates,
  usePreferences,
  useResolvedTheme,
} from "./preferences";
import { editorThemes } from "./editor-theme";
import { EditorSessions } from "./editor-session";
import { DiffReview } from "./diff-review";
import { diffLineDecorations, parseDiffLines } from "./inline-diff";
import { WorkspaceEditor } from "./workspace-editor";
import { CommandPalette } from "./command-palette";
import { RecentTabs, useRecentTabs } from "./recent-tabs";
import { ToolIcon } from "./tool-icon";
import { editorSearchKeys, focusedWorkspaceEditor } from "./editor-search";
import { editorLanguage } from "./editor-language";
import {
  displayShortcut,
  findShortcutAction,
  shortcutDefinitions,
  type ShortcutAction,
} from "./shortcuts";
import { secondaryInput, ToolOptions, type Parameters } from "./tool-options";
import { SplitEditors } from "./split-editors";
import { TabComparison } from "./tab-comparison";
import {
  useWorkspaceTabs,
  WorkspaceTabBar,
  type WorkspaceTab,
} from "./workspace-tabs";
import { version } from "../package.json";
import {
  Button,
  IconButton,
  SegmentedControl,
} from "./design-system/components";
import "./styles.css";

const isMac = /Mac/i.test(navigator.platform);
type PaneView = "input" | "output" | "both";

const maxAutoRunCharacters = 100_000;
const textEditorExtensions = [EditorView.lineWrapping, editorSearchKeys];
const outputAccessibility = EditorView.contentAttributes.of({
  "aria-label": "Output",
  tabindex: "0",
});
const textOutputExtensions = [...textEditorExtensions, outputAccessibility];
const outputEditorSetup = {
  lineNumbers: true,
  foldGutter: false,
  searchKeymap: false,
  highlightActiveLine: false,
  highlightActiveLineGutter: false,
};
const emptyOutputEditorSetup = { ...outputEditorSetup, lineNumbers: false };

const imageTypes: Record<string, string> = {
  png: "png",
  jpeg: "jpg",
  gif: "gif",
  webp: "webp",
};
const previewHeader = `<!doctype html><meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
  <style>body{font:16px/1.6 system-ui;margin:20px;overflow-wrap:anywhere}img{max-width:100%}
  pre{overflow:auto}table{border-collapse:collapse}td,th{border:1px solid #999;padding:.3rem}</style>`;

function AutoRunTab({
  tab,
  enabled,
  run,
}: {
  tab: WorkspaceTab;
  enabled: boolean;
  run: (id: string) => Promise<boolean>;
}) {
  useEffect(() => {
    if (
      !enabled ||
      tab.manualRunRequired ||
      (!tab.modified && tab.output !== undefined) ||
      tab.error
    )
      return;
    const generating =
      ["random", "lorem"].includes(tab.toolId) ||
      (tab.toolId === "ids" && tab.mode !== "decode");
    const missingOption =
      (tab.toolId === "regex" && !tab.parameters.pattern) ||
      (tab.toolId === "json" && tab.mode === "path" && !tab.parameters.path) ||
      (tab.toolId === "jwt" && tab.mode !== "inspect" && !tab.parameters.key);
    if (
      generating ||
      missingOption ||
      (!tab.input && (tab.toolId !== "diff" || !tab.secondary)) ||
      tab.input.length + tab.secondary.length > maxAutoRunCharacters
    )
      return;
    const timer = window.setTimeout(() => void run(tab.id), 300);
    return () => window.clearTimeout(timer);
  }, [
    tab.id,
    tab.toolId,
    tab.mode,
    tab.input,
    tab.secondary,
    tab.parameters,
    tab.output,
    tab.modified,
    tab.manualRunRequired,
    tab.error,
    enabled,
    run,
  ]);
  return null;
}

function App() {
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
  const [comparing, setComparing] = useState(false);
  const comparisonVisible = comparing && tabs.length > 1;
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
  const runRequests = useRef(new Map<string, number>());
  const nextRunRequest = useCallback((id: string) => {
    const request = (runRequests.current.get(id) ?? 0) + 1;
    runRequests.current.set(id, request);
    return request;
  }, []);

  useEffect(() => {
    const onDrag = (event: Event) =>
      setDropTarget((event as CustomEvent).detail);
    window.addEventListener("workspace-tab-drag", onDrag);
    return () => window.removeEventListener("workspace-tab-drag", onDrag);
  }, []);

  const runSplitTab = useCallback(
    async (id: string) => {
      const tab = currentTabs.current.find((item) => item.id === id);
      if (!tab) return false;
      const request = nextRunRequest(id);
      const stillCurrent = () => {
        const latest = currentTabs.current.find((item) => item.id === id);
        return (
          latest &&
          latest.input === tab.input &&
          latest.toolId === tab.toolId &&
          latest.mode === tab.mode &&
          latest.parameters === tab.parameters &&
          latest.secondary === tab.secondary &&
          runRequests.current.get(id) === request
        );
      };
      try {
        const output = await invoke<string>("run_tool", {
          tool: tab.toolId,
          input: tab.input,
          options: {
            mode: tab.mode,
            secondary: secondaryInput(
              tab.toolId,
              tab.mode,
              tab.parameters,
              tab.secondary,
            ),
          },
        });
        if (!stillCurrent()) return false;
        patchTab(id, {
          output,
          outputMode: tab.mode,
          modified: false,
          manualRunRequired: false,
          error: "",
        });
        return true;
      } catch (reason) {
        if (stillCurrent())
          patchTab(id, { error: String(reason) });
        return false;
      }
    },
    [nextRunRequest, patchTab],
  );
  const [paneRatios, setPaneRatios] = useState<Record<string, number>>({});
  const [groupViews, setGroupViews] = useState<Record<string, PaneView>>({});
  const [visiblePane, setVisiblePane] = useState<"input" | "output">("input");
  const [savedTab, setSavedTab] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<{
    tabId: string;
    toolIds: string[];
  } | null>(null);
  const [palette, setPalette] = useState(false);
  const [recentTabsOpen, setRecentTabsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [copiedTab, setCopiedTab] = useState<string | null>(null);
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
          rect.left + parseFloat(getComputedStyle(header).paddingInlineStart);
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
  }, []);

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
  const automaticUpdate = useAutomaticUpdates(preferences.autoUpdate);
  const [update, setUpdate] = useState<UpdateResult | null>(null);
  const [updateOpen, setUpdateOpen] = useState(false);
  useEffect(() => {
    if (automaticUpdate === undefined) return;
    setUpdate(automaticUpdate);
    setUpdateOpen(automaticUpdate !== null);
  }, [automaticUpdate]);
  useEffect(() => {
    let active = true;
    const unlisten = listen<UpdateResult>("update-checked", ({ payload }) => {
      if (!active) return;
      if (payload.updateAvailable) {
        setUpdate(payload);
        setUpdateOpen(true);
      } else {
        setUpdate(null);
        setUpdateOpen(false);
      }
    });
    return () => {
      active = false;
      void unlisten.then((dispose) => dispose()).catch(() => {});
    };
  }, []);
  const { autoRun, layout } = preferences;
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
  const selected = tools.find((tool) => tool.id === selectedId)!;
  const filtered = useMemo(
    () =>
      tools.filter((tool) =>
        `${tool.name} ${tool.description} ${tool.group}`
          .toLowerCase()
          .includes(query.toLowerCase()),
      ),
    [query],
  );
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
      nextRunRequest(id);
      patchTab(id, { ...patch, modified: true, error: "" });
      setSavedTab((tab) => (tab === id ? null : tab));
      setCopiedTab((tab) => (tab === id ? null : tab));
      setSuggestions((current) => (current?.tabId === id ? null : current));
    },
    [invalidateInputRequest, nextRunRequest, patchTab],
  );

  const resetWorkspaceView = useCallback(() => {
    setComparing(false);
    setVisiblePane("input");
    setSavedTab(null);
    setCopiedTab(null);
    setSuggestions(null);
    setPalette(false);
    setQuery("");
  }, []);

  const newWorkspaceTab = useCallback(() => {
    resetWorkspaceView();
    revealPane(activeId, activeGroupId, "input");
    addTab(selectedId, mode);
  }, [
    activeGroupId,
    activeId,
    addTab,
    resetWorkspaceView,
    revealPane,
    selectedId,
    mode,
  ]);

  const switchWorkspaceTab = useCallback(
    (id: string) => {
      if (id === activeId && !comparisonVisible) return;
      resetWorkspaceView();
      selectTab(id);
    },
    [activeId, comparisonVisible, resetWorkspaceView, selectTab],
  );

  const closeWorkspaceTab = useCallback(
    (id: string) => {
      if (groups.length === 1 && tabs.length === 1) return;
      if (activeId === id) resetWorkspaceView();
      if (tabs.length === 2) setComparing(false);
      closeTab(id);
    },
    [activeId, closeTab, resetWorkspaceView, tabs.length, groups.length],
  );

  const showComparison = useCallback(() => {
    if (tabs.length < 2) return;
    setComparing(true);
    setPalette(false);
    setQuery("");
  }, [tabs.length]);

  const choose = useCallback(
    (tool: Tool, preferredMode?: string) => {
      invalidateInputRequest(activeId);
      if (tool.id !== selectedId) nextRunRequest(activeId);
      switchTool(activeId, tool.id, preferredMode ?? tool.modes[0].value);
      setCopiedTab(null);
      setSavedTab(null);
      setComparing(false);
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
    [activeGroupId, activeId, invalidateInputRequest, nextRunRequest, revealPane, selectedId, switchTool],
  );

  const runManually = useCallback(
    async (id: string, groupId: string) => {
      const tab = currentTabs.current.find((item) => item.id === id);
      if ((await runSplitTab(id)) && tab?.toolId !== "diff")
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

  const resultStillCurrent = useCallback((tab: WorkspaceTab) => {
    const latest = currentTabs.current.find((item) => item.id === tab.id);
    return latest?.toolId === tab.toolId && latest.output === tab.output;
  }, []);

  const copyTab = useCallback(
    async (tab: WorkspaceTab) => {
      if (tab.output === undefined) return;
      try {
        await writeText(tab.output);
        if (!resultStillCurrent(tab)) return;
        setCopiedTab(tab.id);
        window.setTimeout(
          () => setCopiedTab((id) => (id === tab.id ? null : id)),
          1600,
        );
      } catch (reason) {
        if (resultStillCurrent(tab))
          patchTab(tab.id, {
            error: `Could not copy result: ${String(reason)}`,
          });
      }
    },
    [patchTab, resultStillCurrent],
  );

  const openSettings = useCallback(() => {
    void invoke("open_settings").catch((reason) =>
      patchTab(activeId, { error: String(reason) }),
    );
  }, [activeId, patchTab]);

  const saveTab = useCallback(
    async (tab: WorkspaceTab) => {
      if (tab.output === undefined) return;
      const imageType = ["base64-image", "qr"].includes(tab.toolId)
        ? /^data:image\/(png|jpeg|gif|webp);base64,/.exec(tab.output)?.[1]
        : undefined;
      const isPreview =
        tab.toolId === "html-preview" || tab.toolId === "markdown-preview";
      const extension = imageType
        ? imageTypes[imageType]
        : isPreview
          ? "html"
          : "txt";
      try {
        const saved = await invoke<boolean>("save_output", {
          content: tab.output,
          filename: `byteunpack-${tab.toolId}.${extension}`,
          encoding: imageType ? "base64" : "utf8",
        });
        if (saved && resultStillCurrent(tab)) setSavedTab(tab.id);
      } catch (reason) {
        if (resultStillCurrent(tab))
          patchTab(tab.id, { error: String(reason) });
      }
    },
    [patchTab, resultStillCurrent],
  );
  const save = useCallback(() => saveTab(activeTab), [activeTab, saveTab]);

  const changeLayout = useCallback(
    (value: typeof layout) => {
      if (value === "single") setComparing(false);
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
        ? () => closeWorkspaceTab(activeId)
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
    pasteInput: !comparisonVisible
      ? () => void pasteTab(activeId, activeGroupId)
      : undefined,
    copyOutput:
      !comparisonVisible && hasActiveOutput
        ? () => void copyTab(activeTab)
        : undefined,
    saveOutput:
      !comparisonVisible && hasActiveOutput ? () => void save() : undefined,
    openFile: !comparisonVisible
      ? () => filePicker.current?.click()
      : undefined,
    singlePane: () => changeLayout("single"),
    splitHorizontal: () => changeLayout("horizontal"),
    splitVertical: () => changeLayout("vertical"),
    compareTabs:
      !comparisonVisible && tabs.length > 1 ? showComparison : undefined,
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
    splitGroupRight: () => splitTab(activeId, activeGroupId, "horizontal"),
    splitGroupDown: () => splitTab(activeId, activeGroupId, "vertical"),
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
      if (event.isComposing || updateOpen) return;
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
  }, [actions, preferences.shortcuts, recentTabsOpen, updateOpen]);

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

  function moveSplit(
    event: React.PointerEvent<HTMLDivElement>,
    groupId: string,
    direction: "horizontal" | "vertical",
  ) {
    if (
      !event.currentTarget.hasPointerCapture(event.pointerId) ||
      !event.currentTarget.parentElement
    )
      return;
    const bounds = event.currentTarget.parentElement.getBoundingClientRect();
    const position =
      direction === "vertical"
        ? (event.clientY - bounds.top) / bounds.height
        : (event.clientX - bounds.left) / bounds.width;
    setPaneRatios((ratios) => ({
      ...ratios,
      [groupId]: Math.max(20, Math.min(80, position * 100)),
    }));
  }

  const commandQuery = query.trim().toLowerCase();
  const commands = shortcutDefinitions
    .filter(
      ({ id, label, scope }) =>
        scope === "app" &&
        actions[id] &&
        label.toLowerCase().includes(commandQuery),
    )
    .map(({ id, label }) => ({
      name: label,
      shortcut: hint(id),
      action: actions[id]!,
    }));

  function renderWorkbench(tab: WorkspaceTab, groupId: string) {
    const splitWorkspace = groups.length > 1;
    const groupView =
      groupViews[groupId] ?? (tab.toolId === "diff" ? "both" : "input");
    const paneLayout = splitWorkspace
      ? groupView === "both"
        ? layout === "single"
          ? "horizontal"
          : layout
        : "single"
      : layout;
    const activePane = splitWorkspace ? groupView : visiblePane;
    const paneChoices: { value: PaneView; label: string }[] = [
      { value: "input", label: tab.toolId === "diff" ? "Original" : "Input" },
      { value: "output", label: tab.toolId === "diff" ? "Changed" : "Output" },
    ];
    if (splitWorkspace) paneChoices.push({ value: "both", label: "Both" });
    const split = paneRatios[groupId] ?? 50;
    const {
      id: activeId,
      toolId: selectedId,
      mode,
      input,
      secondary,
      parameters,
      error,
    } = tab;
    const hasOutput = tab.output !== undefined;
    const modified = tab.modified === true;
    const largeInputPending =
      (modified || !hasOutput) &&
      input.length + secondary.length > maxAutoRunCharacters;
    const output = tab.output ?? "";
    const diffLines =
      selectedId === "diff" && hasOutput ? parseDiffLines(output) : null;
    const selected = tools.find((tool) => tool.id === selectedId)!;
    const generating =
      ["random", "lorem"].includes(selected.id) ||
      (selected.id === "ids" && mode !== "decode");
    const isPreview =
      selected.id === "html-preview" || selected.id === "markdown-preview";
    const imageType = ["base64-image", "qr"].includes(selected.id)
      ? /^data:image\/(png|jpeg|gif|webp);base64,/.exec(output)?.[1]
      : undefined;
    const language = [...editorLanguage(selectedId, mode, "input"), ...textEditorExtensions];
    const inputSessionKey = `${groupId}/${activeId}/${selectedId}/input`;
    const changedSessionKey = `${groupId}/${activeId}/${selectedId}/changed`;
    const applyInput = (value: string) => editTab(activeId, { input: value });
    const changeMode = (value: string) =>
      editTab(
        activeId,
        selectedId === "jwt"
          ? { mode: value, parameters: {} }
          : { mode: value },
      );
    const run = () => runManually(activeId, groupId);
    const paste = () => pasteTab(activeId, groupId);
    const copy = () => copyTab(tab);
    const save = () => saveTab(tab);
    const saved = savedTab === activeId;
    const copied = copiedTab === activeId;
    const useSuggestion = (tool: Tool, preferredMode?: string) => {
      const destination =
        tool.id === selectedId ? undefined : tab.drafts?.[tool.id];
      const nextMode =
        preferredMode ?? destination?.mode ?? tool.modes[0].value;
      setSuggestions(null);
      if (destination?.input || destination?.secondary) {
        addTab(tool.id, nextMode, groupId, input);
        revealPane(activeId, groupId, "input");
        return;
      }
      if (tool.id !== selectedId) switchTool(activeId, tool.id, nextMode);
      editTab(activeId, { input, mode: nextMode });
      revealPane(activeId, groupId, "input");
    };
    return (
      <section className="workbench">
        <header className="workbench-heading">
          <div className="heading-line">
            <div className="tool-icon">
              <ToolIcon toolId={selected.id} />
            </div>
            <div className="tool-title">
              <h1>{selected.name}</h1>
              {!splitWorkspace && <p>{selected.description}</p>}
            </div>
          </div>
          <div className="run-actions">
            {modified && (
              <span
                className="run-status"
                role="status"
                title={
                  hasOutput ? "Showing the previous output" : "Changes are ready to run"
                }
              >
                Modified
              </span>
            )}
            <Button
              variant="primary"
              className="run-button"
              onClick={() => void run()}
            >
              <Play size={13} fill="currentColor" />
              {generating ? "Generate" : "Run"}
              {hint("runTool") && <kbd>{hint("runTool")}</kbd>}
            </Button>
          </div>
        </header>
        <div className="toolbar">
          {selected.modes.length > 5 ? (
            <select
              className="mode-select"
              aria-label="Operation"
              value={mode}
              onChange={(event) => changeMode(event.target.value)}
            >
              {selected.modes.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          ) : (
            <SegmentedControl
              label="Operation"
              className="modes"
              value={mode}
              options={selected.modes}
              onChange={changeMode}
            />
          )}
          {!splitWorkspace && (
            <select
              className="mode-select layout-select"
              aria-label="Editor layout"
              value={layout}
              onChange={(event) =>
                changeLayout(event.target.value as typeof layout)
              }
            >
              <option value="horizontal">Side by side</option>
              <option value="vertical">Stacked</option>
              <option value="single">Single pane</option>
            </select>
          )}
          {(splitWorkspace || layout === "single") && (
            <SegmentedControl
              className="single-pane-tabs"
              label="Visible pane"
              value={activePane}
              options={paneChoices}
              onChange={(view) => {
                if (splitWorkspace) {
                  setGroupViews((views) => ({ ...views, [groupId]: view }));
                } else if (view !== "both") {
                  setVisiblePane(view);
                }
              }}
            />
          )}
        </div>
        <ToolOptions
          tool={selectedId}
          mode={mode}
          values={parameters}
          update={(key, value) => {
            editTab(activeId, { parameters: { ...parameters, [key]: value } });
          }}
        />
        {suggestions?.tabId === activeId && (
          <div className="suggestions">
            <span>Looks like</span>
            {suggestions.toolIds.map((id) => (
              <button
                key={id}
                onClick={() =>
                  useSuggestion(
                    tools.find((tool) => tool.id === id)!,
                    ["base64", "base64-image", "qr"].includes(id)
                      ? "decode"
                      : undefined,
                  )
                }
              >
                {tools.find((tool) => tool.id === id)?.name}
                <ChevronRight size={12} />
              </button>
            ))}
            <button
              className="suggest-close"
              aria-label="Dismiss suggestions"
              onClick={() => setSuggestions(null)}
            >
              <X size={14} />
            </button>
          </div>
        )}
        <div
          className={`panes layout-${paneLayout}`}
          data-visible={activePane}
          style={
            {
              "--split-first": `${split}fr`,
              "--split-second": `${100 - split}fr`,
            } as React.CSSProperties
          }
        >
          <div className="pane input-pane">
            <div className="pane-title">
              <div>{selected.id === "diff" ? "Original" : "Input"}</div>
              <div className="pane-actions">
                <Button
                  onClick={(event) =>
                    event.currentTarget
                      .closest(".workspace-group")
                      ?.querySelector<HTMLInputElement>('input[type="file"]')
                      ?.click()
                  }
                  title={
                    hint("openFile")
                      ? `Open file (${hint("openFile")})`
                      : "Open file"
                  }
                >
                  Open file
                </Button>
                <Button onClick={() => void paste()}>
                  <ClipboardPaste size={14} /> Paste
                </Button>
                <IconButton
                  className="clear-input"
                  onClick={() => {
                    editTab(activeId, { input: "" });
                    setSuggestions(null);
                  }}
                  aria-label="Clear input"
                >
                  <X />
                </IconButton>
              </div>
            </div>
            <div className="editor">
              <WorkspaceEditor
                key={inputSessionKey}
                sessionKey={inputSessionKey}
                sessions={editorSessions}
                value={input}
                height="100%"
                theme={editorThemes[theme]}
                extensions={[
                  ...language,
                  ...(diffLines && !modified
                    ? diffLineDecorations(diffLines.original, "removed")
                    : []),
                  EditorView.contentAttributes.of({
                    "aria-label":
                      selected.id === "diff" ? "Original input" : "Input",
                  }),
                ]}
                onChange={applyInput}
                placeholder={selected.placeholder}
                basicSetup={{
                  foldGutter: false,
                  searchKeymap: false,
                  highlightActiveLine: false,
                  highlightActiveLineGutter: false,
                }}
              />
            </div>
            <div className="pane-bottom">
              {input.length.toLocaleString()} characters
            </div>
          </div>
          {paneLayout !== "single" && (
            <div
              className="split-handle"
              role="separator"
              tabIndex={0}
              aria-label="Resize editor panes"
              aria-orientation={
                paneLayout === "vertical" ? "horizontal" : "vertical"
              }
              aria-valuemin={20}
              aria-valuemax={80}
              aria-valuenow={Math.round(split)}
              onPointerDown={(event) => {
                event.currentTarget.setPointerCapture(event.pointerId);
                moveSplit(event, groupId, paneLayout);
              }}
              onPointerMove={(event) => moveSplit(event, groupId, paneLayout)}
              onKeyDown={(event) => {
                const direction =
                  paneLayout === "vertical"
                    ? ["ArrowUp", "ArrowDown"]
                    : ["ArrowLeft", "ArrowRight"];
                const index = direction.indexOf(event.key);
                if (index < 0) return;
                event.preventDefault();
                setPaneRatios((ratios) => ({
                  ...ratios,
                  [groupId]: Math.max(
                    20,
                    Math.min(
                      80,
                      (ratios[groupId] ?? 50) + (index === 0 ? -5 : 5),
                    ),
                  ),
                }));
              }}
            />
          )}
          <div
            className="pane output-pane"
            data-empty={!hasOutput && selected.id !== "diff"}
          >
            <div className="pane-title">
              <div>{selected.id === "diff" ? "Changed" : "Output"}</div>
              <div className="pane-actions">
                {selected.id === "diff" ? (
                  <Button onClick={() => editTab(activeId, { secondary: "" })}>
                    <X size={14} /> Clear
                  </Button>
                ) : (
                  <>
                    {hasOutput && (
                      <Button onClick={() => void save()}>
                        {saved ? "Saved" : "Save"}
                      </Button>
                    )}
                    <Button onClick={() => void copy()} disabled={!hasOutput}>
                      {copied ? <Check size={14} /> : <Copy size={14} />}{" "}
                      {copied ? "Copied" : "Copy"}
                    </Button>
                  </>
                )}
              </div>
            </div>
            <div className="editor">
              {selected.id === "diff" ? (
                <WorkspaceEditor
                  key={changedSessionKey}
                  sessionKey={changedSessionKey}
                  sessions={editorSessions}
                  value={secondary}
                  height="100%"
                  theme={editorThemes[theme]}
                  extensions={[
                    ...language,
                    ...(diffLines && !modified
                      ? diffLineDecorations(diffLines.changed, "added")
                      : []),
                    EditorView.contentAttributes.of({
                      "aria-label": "Changed input",
                    }),
                  ]}
                  onChange={(value) => {
                    editTab(activeId, { secondary: value });
                  }}
                  placeholder="Paste changed text"
                  basicSetup={{
                    foldGutter: false,
                    searchKeymap: false,
                    highlightActiveLine: false,
                    highlightActiveLineGutter: false,
                  }}
                />
              ) : isPreview && hasOutput ? (
                <iframe
                  className="tool-preview"
                  title={selected.name}
                  sandbox=""
                  srcDoc={previewHeader + output}
                />
              ) : imageType ? (
                <div className="image-result">
                  <img src={output} alt={selected.name + " result"} />
                </div>
              ) : (
                <CodeMirror
                  key={`output-${activeId}-${selectedId}`}
                  value={output}
                  height="100%"
                  theme={editorThemes[theme]}
                  extensions={
                    [...editorLanguage(selectedId, tab.outputMode ?? mode, "output"), ...textOutputExtensions]
                  }
                  editable={false}
                  readOnly
                  placeholder={
                    hasOutput
                      ? ""
                      : "Output appears here after you run the tool"
                  }
                  basicSetup={
                    hasOutput ? outputEditorSetup : emptyOutputEditorSetup
                  }
                />
              )}
            </div>
            <div className="pane-bottom">
              {selected.id === "diff"
                ? `${secondary.length.toLocaleString()} characters`
                : hasOutput
                  ? `${output.length.toLocaleString()} characters`
                  : "No result"}
            </div>
          </div>
        </div>
        {diffLines && (
          <DiffReview
            lines={diffLines}
            patch={output}
            canJump={!modified}
            onCopy={() => void copy()}
          />
        )}
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
        {(copied || saved || largeInputPending) && (
          <div className="workbench-footer" role="status">
            {copied
              ? "Output copied"
              : saved
                ? "Output saved"
                : "Large input. Press Run to process."}
          </div>
        )}
      </section>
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
            aria-label="Toggle tool sidebar"
            title="Toggle tool sidebar"
            aria-controls="tool-sidebar"
            onClick={toggleSidebar}
          >
            <PanelLeft />
          </IconButton>
          <div
            className="brand"
            data-tauri-drag-region={isMac ? undefined : "deep"}
          >
            <span className="brand-mark" aria-hidden="true">
              ⌁
            </span>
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
            <span>Find tools and commands</span>
            {hint("toolSearch") && <kbd>{hint("toolSearch")}</kbd>}
          </Button>
          <label
            className="auto-toggle"
            title="Process input automatically as you type"
          >
            <input
              type="checkbox"
              checked={autoRun}
              onChange={(event) =>
                updatePreferences({ autoRun: event.target.checked })
              }
            />
            <span className="switch" /> Auto run
          </label>
          <Button
            className="compare-tabs-button"
            aria-label="Compare tabs"
            disabled={tabs.length < 2}
            title={
              tabs.length < 2 ? "Open another tab to compare" : "Compare tabs"
            }
            onClick={showComparison}
          >
            <FileDiff size={15} /> <span>Compare</span>
          </Button>
          <IconButton
            aria-label={theme === "dark" ? "Use light theme" : "Use dark theme"}
            onClick={() =>
              updatePreferences({ theme: theme === "dark" ? "light" : "dark" })
            }
          >
            {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
          </IconButton>
          <IconButton
            aria-label="Settings"
            title={
              hint("settings") ? `Settings (${hint("settings")})` : "Settings"
            }
            onClick={openSettings}
          >
            <Settings size={17} />
          </IconButton>
        </div>
      </header>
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
          aria-label="Tools"
        >
          <div className="sidebar-tools">
            {[...new Set(tools.map((tool) => tool.group))].map((group) => (
              <div className="tool-group" key={group}>
                <div className="group-name">{group}</div>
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
                      <span>{tool.name}</span>
                    </Button>
                  ))}
              </div>
            ))}
          </div>
          <div className="sidebar-footer">v{version}</div>
        </aside>
        <div
          className="sidebar-resize"
          role="separator"
          tabIndex={0}
          aria-label="Resize tool sidebar"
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
                e.clientX -
                  (e.currentTarget.parentElement?.getBoundingClientRect()
                    .left ?? 0),
              );
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault();
              sizeSidebar(sidebarWidth + (e.key === "ArrowRight" ? 10 : -10));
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
                    autoRun &&
                    !(comparisonVisible && group.id === activeGroupId)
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
                    setComparing(false);
                    revealPane(tab.id, group.id, "input");
                    addTab(tab.toolId, tab.mode, group.id);
                  }}
                  onSelect={(id) => {
                    setComparing(false);
                    selectTab(id, group.id);
                  }}
                  onClose={(id) => {
                    setComparing(false);
                    closeTab(id, group.id);
                  }}
                  onReorder={reorderTab}
                  onMove={moveGroupTab}
                  otherGroupId={groups.find((item) => item.id !== group.id)?.id}
                  onUnsplit={unsplitGroup}
                  onSplit={(id, source, direction, move) => {
                    setComparing(false);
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
                          ? "Split down"
                          : dropTarget.direction === "horizontal"
                            ? "Split right"
                            : "Move to group"}
                      </span>
                    </div>
                  )}
                  {comparisonVisible && group.id === activeGroupId ? (
                    <TabComparison
                      tabs={tabs}
                      activeId={activeId}
                      theme={theme}
                      layout={layout === "vertical" ? "vertical" : "horizontal"}
                      onExit={() => setComparing(false)}
                      onLayoutChange={changeLayout}
                      swapButtonRef={swapButton}
                      diffButtonRef={diffButton}
                      swapHint={hint("swapComparison")}
                      diffHint={hint("toggleDiff")}
                    />
                  ) : (
                    renderWorkbench(tab, group.id)
                  )}
                </main>
              </section>
            );
          })}
        </SplitEditors>
      </div>
      {update?.updateAvailable && (
        <button
          className="update-pill"
          onClick={() => setUpdateOpen(true)}
        >
          ByteUnpack {update.latest} is available
        </button>
      )}
      {update && updateOpen && <UpdateDialog update={update} onClose={() => setUpdateOpen(false)} />}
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
          onChoose={choose}
          onClose={() => setPalette(false)}
        />
      )}
    </div>
  );
}

initializeWindowTheme();
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {window.location.hash === "#settings" ? <PreferencesWindow /> : <App />}
  </React.StrictMode>,
);
