import { invoke } from "@tauri-apps/api/core";
import { RunnerExecutionError, type RunnerDiagnostic } from "../runner-diagnostics";

type NodeResult = { stdout: string; stderr: string; success: boolean };
export type NodePreparation = { version: string | null; installVersion: string | null };

export function checkNode(): Promise<NodePreparation> {
  return invoke("node_runner_status");
}

export async function compileNodeSnippet(mode: string, input: string) {
  const extension = ["js", "ts", "tsx", "jsx"].includes(mode) ? mode : "ts";
  const ts = await import("typescript");
  const result = ts.transpileModule(input, {
    fileName: `snippet.${extension}`,
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      jsx: ts.JsxEmit.React,
      inlineSourceMap: true,
    },
  });
  const errors = result.diagnostics?.filter(({ category }) => category === ts.DiagnosticCategory.Error) ?? [];
  if (errors.length) {
    const diagnostics: RunnerDiagnostic[] = [];
    const messages = errors.map(({ messageText, file, start }) => {
      const message = ts.flattenDiagnosticMessageText(messageText, "\n");
      if (file && start !== undefined) {
        const { line, character } = file.getLineAndCharacterOfPosition(start);
        diagnostics.push({ message, line: line + 1, column: character + 1 });
      }
      return message;
    });
    throw new RunnerExecutionError(messages.join("\n"), diagnostics);
  }
  return result.outputText;
}

export async function runNode(mode: string, input: string, install = false) {
  if (new TextEncoder().encode(input).byteLength > 1024 * 1024) {
    throw new Error("Choose a Node snippet under 1 MB");
  }
  const source = await compileNodeSnippet(mode, input);
  const result = await invoke<NodeResult>("node_runner_run", { source, install });
  if (!result.success) {
    const stderr = result.stderr.trim();
    const jsxHelp = (mode === "tsx" || mode === "jsx") && stderr.includes("React is not defined")
      ? "JSX snippets need React.createElement in scope or an inline @jsx factory.\n\n"
      : "";
    const message = jsxHelp + (stderr || "Node.js exited with an error");
    const match = /\bsnippet\.(?:tsx?|jsx?):(\d+):(\d+)\b/.exec(stderr);
    const errorLine = stderr.split("\n").find((line) => /(?:\w*Error|Error \[.+\]):/.test(line));
    const diagnostics = match
      ? [{ message: errorLine ?? message, line: Number(match[1]), column: Number(match[2]) }]
      : [];
    throw new RunnerExecutionError(message, diagnostics);
  }
  const separator = result.stdout && result.stderr && !result.stdout.endsWith("\n") ? "\n" : "";
  return result.stdout + separator + result.stderr;
}
