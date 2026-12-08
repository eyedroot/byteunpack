import { useEffect } from "react";
import type { WorkspaceTab } from "./workspace-tabs";
import { maxAutoRunCharacters } from "./workbench";

export function AutoRunTab({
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
      tab.toolId === "php-runner" ||
      tab.toolId === "rust-runner" ||
      tab.toolId === "node-runner" ||
      tab.unloaded ||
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
