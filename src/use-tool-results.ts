import { useCallback, useRef, useState, type RefObject } from "react";
import { invoke } from "@tauri-apps/api/core";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { secondaryInput } from "./tool-options";
import { runPhp, type PhpRunnerVersion } from "./php-runner/runtime";
import { runRust } from "./rust-runner/runtime";
import { runNode } from "./node-runner/runtime";
import { RunnerExecutionError } from "./runner-diagnostics";
import type { WorkspaceTab, useWorkspaceTabs } from "./workspace-tabs";

const imageTypes: Record<string, string> = {
  png: "png",
  jpeg: "jpg",
  gif: "gif",
  webp: "webp",
};

export function useToolResults(
  currentTabs: RefObject<WorkspaceTab[]>,
  patchTab: ReturnType<typeof useWorkspaceTabs>["patchTab"],
) {
  const [savedTab, setSavedTab] = useState<string | null>(null);
  const [copiedTab, setCopiedTab] = useState<string | null>(null);
  const [phpStatus, setPhpStatus] = useState<Record<string, string>>({});
  const phpRuns = useRef(new Map<string, AbortController>());
  const [rustStatus, setRustStatus] = useState<Record<string, string>>({});
  const [rustVersions, setRustVersions] = useState<Record<string, string>>({});
  const rustRuns = useRef(new Map<string, AbortController>());
  const [nodeBusy, setNodeBusy] = useState<ReadonlySet<string>>(new Set());
  const nodeRuns = useRef(new Set<string>());
  const runRequests = useRef(new Map<string, number>());
  const nextRunRequest = useCallback((id: string) => {
    const request = (runRequests.current.get(id) ?? 0) + 1;
    runRequests.current.set(id, request);
    return request;
  }, []);

  const runSplitTab = useCallback(
    async (id: string, installRunner = false, revealDiagnostics?: () => void) => {
      const tab = currentTabs.current.find((item) => item.id === id);
      if (!tab || tab.unloaded) return false;
      if (tab.toolId === "rust-runner" && rustRuns.current.has(id)) return false;
      if (tab.toolId === "node-runner" && nodeRuns.current.has(id)) return false;
      phpRuns.current.get(id)?.abort();
      rustRuns.current.get(id)?.abort();
      const controller = new AbortController();
      if (tab.toolId === "php-runner") phpRuns.current.set(id, controller);
      if (tab.toolId === "rust-runner") rustRuns.current.set(id, controller);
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
        let output: string;
        if (tab.toolId === "php-runner") {
          output = await runPhp(tab.mode as PhpRunnerVersion, tab.input, {
              signal: controller.signal,
              onStatus: (status) => setPhpStatus((current) => ({ ...current, [id]: status })),
            });
        } else if (tab.toolId === "rust-runner") {
          const result = await runRust(tab.mode, String(tab.parameters.edition ?? "2024"), tab.input, {
            install: installRunner,
            signal: controller.signal,
            onStatus: (status) => setRustStatus((current) => ({ ...current, [id]: status })),
          });
          output = result.output;
          if (stillCurrent()) setRustVersions((current) => ({ ...current, [id]: result.version }));
        } else if (tab.toolId === "node-runner") {
          nodeRuns.current.add(id);
          setNodeBusy(new Set(nodeRuns.current));
          output = await runNode(tab.mode, tab.input, installRunner);
        } else {
          output = await invoke<string>("run_tool", {
            tool: tab.toolId,
            input: tab.input,
            options: {
              mode: tab.mode,
              secondary: secondaryInput(tab.toolId, tab.mode, tab.parameters, tab.secondary),
            },
          });
        }
        if (!stillCurrent()) return false;
        patchTab(id, {
          output,
          outputMode: tab.mode,
          modified: false,
          manualRunRequired: false,
          error: "",
          diagnostics: undefined,
        });
        return true;
      } catch (reason) {
        if (!controller.signal.aborted && stillCurrent()) {
          if (reason instanceof RunnerExecutionError) {
            patchTab(id, { error: reason.message, diagnostics: reason.diagnostics });
            if (reason.diagnostics.length) revealDiagnostics?.();
          } else {
            patchTab(id, { error: String(reason), diagnostics: undefined });
          }
        }
        return false;
      } finally {
        if (tab.toolId === "node-runner") {
          nodeRuns.current.delete(id);
          setNodeBusy(new Set(nodeRuns.current));
        }
        if (phpRuns.current.get(id) === controller) {
          phpRuns.current.delete(id);
          setPhpStatus((current) => {
            const next = { ...current };
            delete next[id];
            return next;
          });
        }
        if (rustRuns.current.get(id) === controller) {
          rustRuns.current.delete(id);
          setRustStatus((current) => {
            const next = { ...current };
            delete next[id];
            return next;
          });
        }
      }
    },
    [nextRunRequest, patchTab],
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

  return {
    phpStatus,
    cancelPhp: (id: string) => phpRuns.current.get(id)?.abort(),
    rustStatus,
    rustVersions,
    nodeBusy,
    cancelRust: (id: string) => rustRuns.current.get(id)?.abort(),
    nextRunRequest,
    runSplitTab,
    copiedTab,
    setCopiedTab,
    savedTab,
    setSavedTab,
    copyTab,
    saveTab,
  };
}
