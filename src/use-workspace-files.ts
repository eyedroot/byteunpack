import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState } from "react";
import { routeWorkspaceFile, type OpenedWorkspaceFile, type RoutedWorkspaceFile } from "./workspace-file-routing";

export function useWorkspaceFiles(ready: boolean, openFiles: (files: RoutedWorkspaceFile[]) => void) {
  const handleFiles = useRef(openFiles);
  handleFiles.current = openFiles;
  const [fileError, setFileError] = useState("");

  useEffect(() => {
    if (!ready) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    let draining = false;
    let pending = false;

    async function drain() {
      pending = true;
      if (draining) return;
      draining = true;
      let firstError = "";
      let errorCount = 0;
      let openedFiles = false;
      try {
        while (!disposed && pending) {
          pending = false;
          const files = await invoke<OpenedWorkspaceFile[]>("take_workspace_files");
          if (disposed || !files.length) continue;
          pending = true;
          openedFiles = true;
          const opened = files.flatMap((file) => {
            const routed = routeWorkspaceFile(file);
            if (routed) return [routed];
            errorCount++;
            if (!firstError) firstError = `${file.name} — ${file.error ?? "Unknown file format"}`;
            return [];
          });
          if (opened.length) handleFiles.current(opened);
        }
        if (!disposed && openedFiles) {
          const remaining = errorCount > 1 ? ` (${errorCount - 1} more)` : "";
          setFileError(firstError ? firstError + remaining : "");
        }
      } catch (reason) {
        if (!disposed) setFileError(String(reason));
      } finally {
        draining = false;
      }
    }

    void listen("workspace-files", () => void drain()).then((stop) => {
      if (disposed) return stop();
      unlisten = stop;
      return drain();
    }).catch((reason) => {
      if (!disposed) setFileError(String(reason));
    });

    return () => { disposed = true; unlisten?.(); };
  }, [ready]);

  return { fileError, dismissFileError: () => setFileError("") };
}
