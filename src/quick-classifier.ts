import { suggestedTools, tools } from "./tools";

export const quickAutoRunLimit = 100_000;

const quickToolIds = [
  "json", "sql-format", "html-format", "xml-format", "css-format",
  "js-format", "yaml-json", "json-yaml", "url", "color", "base64",
  "url-codec", "html-entity", "lines", "string-inspect", "jwt",
];

export const quickTools = quickToolIds.flatMap((id) => {
  const tool = tools.find((entry) => entry.id === id);
  if (!tool) return [];
  const modes = tool.modes.filter(({ value }) => value !== "path" &&
    (id !== "jwt" || value === "inspect"));
  return [{ ...tool, modes }];
});

export function detectQuickTool(input: string): string | null {
  if (input.length > quickAutoRunLimit) return null;
  const value = input.trim();
  if (!value) return null;
  const suggestions = suggestedTools(value).filter((id) => quickToolIds.includes(id));
  if (suggestions.includes("json")) return "json";
  if (suggestions.includes("jwt")) return "jwt";
  if (suggestions.includes("url") && !/\s/.test(value)) return "url";
  if (/^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i.test(value) ||
      /^(?:rgba?|hsla?)\([^\r\n]+\)$/i.test(value)) return "color";
  if (/^select\s+(?:[\s\S]+\s+from\s+\S|\d+(?:\.\d+)?\s*;?$)/i.test(value) ||
      /^with\s+\w+\s+as\s*\(/i.test(value) ||
      /^(?:insert\s+into|update\s+\S+\s+set|delete\s+from|(?:create|alter|drop)\s+(?:table|view|index))\b/i.test(value))
    return "sql-format";
  if (/^(?:<!doctype\s+html|<(?:html|body|head|main|div|span|p|table|ul|li|form|h[1-6]|a|img|br|section|article)\b)/i.test(value))
    return "html-format";
  if (/^<\?xml\b/i.test(value)) return "xml-format";
  if (/^---[^\S\r\n]*\r?\n[\w.-]+[^\S\r\n]*:/.test(value)) return "yaml-json";
  if (/^(?:const|let|var)\s+[\w$]+\s*=[^=]/.test(value)) return "js-format";
  return null;
}
