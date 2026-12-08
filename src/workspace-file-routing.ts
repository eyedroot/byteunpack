import type { Parameters } from "./tool-options";

export type OpenedWorkspaceFile = {
  name: string;
  input: string | null;
  kind: "text" | "image" | "certificate" | null;
  error: string | null;
};

export type RoutedWorkspaceFile = {
  name: string;
  input: string;
  toolId: string;
  mode: string;
  parameters: Parameters;
};

const routes: Record<string, [string, string]> = {
  json: ["json", "format"], geojson: ["json", "format"], topojson: ["json", "format"],
  jsonld: ["json", "format"], webmanifest: ["json", "format"],
  jsonl: ["json", "jsonl"], ndjson: ["json", "jsonl"],
  yaml: ["yaml-json", "format"], yml: ["yaml-json", "format"],
  csv: ["csv-json", "format"], tsv: ["csv-json", "format"], psv: ["csv-json", "format"],
  xml: ["xml-format", "format"], xhtml: ["xml-format", "format"], xsd: ["xml-format", "format"],
  xsl: ["xml-format", "format"], xslt: ["xml-format", "format"], rss: ["xml-format", "format"],
  atom: ["xml-format", "format"], wsdl: ["xml-format", "format"], gpx: ["xml-format", "format"],
  kml: ["xml-format", "format"], xlf: ["xml-format", "format"], xliff: ["xml-format", "format"],
  html: ["html-format", "format"], htm: ["html-format", "format"], erb: ["erb-format", "format"],
  css: ["css-format", "format"], less: ["less-format", "format"], scss: ["scss-format", "format"],
  js: ["js-format", "format"], mjs: ["js-format", "format"], cjs: ["js-format", "format"],
  ts: ["node-runner", "ts"], mts: ["node-runner", "ts"],
  tsx: ["node-runner", "tsx"], jsx: ["node-runner", "jsx"],
  php: ["php-runner", "8.6.0"], phtml: ["php-runner", "8.6.0"], rs: ["rust-runner", "stable"],
  sql: ["sql-format", "generic"], md: ["markdown-preview", ""], markdown: ["markdown-preview", ""],
  mdown: ["markdown-preview", ""], mkd: ["markdown-preview", ""], svg: ["svg-css", "url"],
  jwt: ["jwt", "inspect"], b64: ["base64", "decode"], base64: ["base64", "decode"],
};

export function routeWorkspaceFile(file: OpenedWorkspaceFile): RoutedWorkspaceFile | null {
  if (file.error || file.input === null || file.kind === null) return null;
  const extension = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "";
  let route = Object.hasOwn(routes, extension) ? routes[extension] : ["string-inspect", ""];
  if (file.kind === "image") route = ["base64-image", "encode"];
  else if (file.kind === "certificate") route = ["x509", ""];
  else if (extension === "plist" && /^\s*(?:<\?xml\b|<!DOCTYPE\s+plist\b|<plist\b)/i.test(file.input)) {
    route = ["xml-format", "format"];
  } else if (["map", "har", "ipynb"].includes(extension)) {
    try {
      JSON.parse(file.input);
      route = ["json", "format"];
    } catch {
      route = ["string-inspect", ""];
    }
  }
  const parameters: Parameters = {};
  if (extension === "tsv") parameters.delimiter = "\t";
  if (extension === "psv") parameters.delimiter = "|";
  return { name: file.name, input: file.input, toolId: route[0], mode: route[1], parameters };
}
