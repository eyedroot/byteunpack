import type { RunnerDiagnostic } from "../runner-diagnostics";

type PhpFailure = {
  message: string;
  diagnostics: RunnerDiagnostic[];
};

const phpError = /^PHP (Parse|Fatal) error:\s*([\s\S]*?) in \/internal\/eval\.php on line (\d+)(?:\r?\n|$)/m;
const htmlErrorStart = /<br\s*\/?>\s*<b>(Parse|Fatal) error<\/b>:/g;
const htmlErrorEnd = / in <b>\/internal\/eval\.php<\/b> on line <b>(\d+)<\/b><br\s*\/?>\s*$/;

export function phpFailure(
  stdout: string,
  stderr: string,
  exitCode: number,
  prependedOpeningTag: boolean,
): PhpFailure {
  const reported = phpError.exec(stderr);
  const status = `PHP exited with status ${exitCode}.`;
  if (!reported) {
    const output = [stdout, stderr].filter(Boolean).join(stdout.endsWith("\n") ? "" : "\n");
    return { message: output ? `${status}\n${output}` : status, diagnostics: [] };
  }

  const runtimeLine = Number(reported[3]);
  const line = runtimeLine - (prependedOpeningTag ? 1 : 0);
  const message = `${reported[1]} error: ${reported[2].trim()}`;
  const tooltip = message.split(/\r?\n/, 1)[0].replace(/ in \/internal\/eval\.php:\d+$/, "");
  const diagnostic = Number.isSafeInteger(line) && line > 0
    ? [{ line, message: tooltip }]
    : [];
  const htmlStarts = [...stdout.matchAll(htmlErrorStart)];
  const htmlStart = htmlStarts.at(-1);
  const htmlEnd = htmlStart ? htmlErrorEnd.exec(stdout.slice(htmlStart.index)) : null;
  const output = htmlStart && htmlStart[1] === reported[1] && htmlEnd && Number(htmlEnd[1]) === runtimeLine
    ? stdout.slice(0, htmlStart.index).trimEnd()
    : stdout.trimEnd();
  const remainingStderr = (stderr.slice(0, reported.index) + stderr.slice(reported.index + reported[0].length)).trim();
  const lineText = diagnostic.length ? ` on line ${line}` : "";
  const details = [output, `${message}${lineText}`, remainingStderr].filter(Boolean).join("\n");
  return { message: `${status}\n${details}`, diagnostics: diagnostic };
}
