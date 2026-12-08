import { css, cssLanguage } from "@codemirror/lang-css";
import { html, htmlLanguage } from "@codemirror/lang-html";
import { java } from "@codemirror/lang-java";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { php } from "@codemirror/lang-php";
import { python } from "@codemirror/lang-python";
import { rust } from "@codemirror/lang-rust";
import { MariaSQL, MySQL, PLSQL, PostgreSQL, StandardSQL, sql } from "@codemirror/lang-sql";
import { xml } from "@codemirror/lang-xml";
import { yaml } from "@codemirror/lang-yaml";
import { LanguageSupport, StreamLanguage } from "@codemirror/language";
import { less, sCSS } from "@codemirror/legacy-modes/mode/css";
import { go } from "@codemirror/legacy-modes/mode/go";
import { ruby } from "@codemirror/legacy-modes/mode/ruby";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import { parseMixed } from "@lezer/common";
import type { Extension } from "@codemirror/state";

const rubyLanguage = StreamLanguage.define(ruby);
const erbLanguage = htmlLanguage.configure({
  wrap: parseMixed((node, input) => {
    if (!node.type.isTop) return null;
    const ranges: { from: number; to: number }[] = [];
    const source = input.read(node.from, node.to);
    for (const match of source.matchAll(/<%[-=]?[\s\S]*?-?%>/g)) {
      const opening = match[0].match(/^<%[-=]?/)![0].length;
      const closing = match[0].endsWith("-%>") ? 3 : 2;
      ranges.push({ from: match.index + opening, to: match.index + match[0].length - closing });
    }
    return ranges.length ? { parser: rubyLanguage.parser, overlay: ranges } : null;
  }),
});

const languages: Record<string, Extension> = {
  json: json(),
  html: html(),
  erb: new LanguageSupport(erbLanguage),
  css: css(),
  "css-declaration": cssLanguage.configure({ top: "Styles" }),
  less: StreamLanguage.define(less),
  scss: StreamLanguage.define(sCSS),
  javascript: javascript(),
  jsx: javascript({ jsx: true }),
  typescript: javascript({ typescript: true }),
  tsx: javascript({ typescript: true, jsx: true }),
  xml: xml(),
  yaml: yaml(),
  php: php({ plain: true }),
  python: python(),
  rust: rust(),
  go: StreamLanguage.define(go),
  java: java(),
  shell: StreamLanguage.define(shell),
  markdown: markdown(),
  "sql-generic": sql({ dialect: StandardSQL }),
  "sql-mysql": sql({ dialect: MySQL }),
  "sql-mariadb": sql({ dialect: MariaSQL }),
  "sql-postgres": sql({ dialect: PostgreSQL }),
  "sql-plsql": sql({ dialect: PLSQL }),
};
const taggedPhp = php();

const formatLanguages: Record<string, string> = {
  "html-format": "html",
  "css-format": "css",
  "js-format": "javascript",
  "erb-format": "erb",
  "less-format": "less",
  "scss-format": "scss",
  "xml-format": "xml",
};

const inputLanguages: Record<string, string> = {
  "php-runner": "php",
  "rust-runner": "rust",
  json: "json",
  "yaml-json": "yaml",
  "json-yaml": "json",
  "json-csv": "json",
  "php-json": "php",
  "json-php": "json",
  "php-serialize": "php",
  "html-preview": "html",
  "markdown-preview": "markdown",
  "html-jsx": "html",
  "svg-css": "xml",
  "curl-code": "shell",
  "json-code": "json",
};

const outputLanguages: Record<string, string> = {
  "yaml-json": "json",
  "json-yaml": "yaml",
  "csv-json": "json",
  "php-json": "json",
  "json-php": "php",
  "php-unserialize": "php",
  url: "json",
  jwt: "json",
  color: "json",
  "string-inspect": "json",
  cron: "json",
  x509: "json",
  "html-jsx": "jsx",
  "svg-css": "css-declaration",
  "html-preview": "html",
  "markdown-preview": "html",
};

export function editorLanguage(toolId: string, mode: string, source: "input" | "output", input?: string): Extension[] {
  if (toolId === "php-runner" && source === "input" && input?.trimStart().startsWith("<")) return [taggedPhp];
  let language = formatLanguages[toolId];
  if (toolId === "sql-format") language = `sql-${mode || "generic"}`;
  if (toolId === "node-runner" && source === "input") {
    language = { js: "javascript", ts: "typescript", tsx: "tsx", jsx: "jsx" }[mode] ?? "typescript";
  }
  if (!language) {
    language = source === "input" ? inputLanguages[toolId] : outputLanguages[toolId];
  }
  if (source === "output") {
    if (toolId === "json") language = mode === "validate" ? "" : "json";
    if (toolId === "regex" && mode !== "replace") language = "json";
    if (toolId === "curl-code") {
      language = { fetch: "javascript", node: "javascript", python: "python", rust: "rust", go: "go", java: "java" }[mode] ?? "";
    }
    if (toolId === "json-code") language = mode;
  }
  return languages[language] ? [languages[language]] : [];
}
