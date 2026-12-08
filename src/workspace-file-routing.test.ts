import { describe, expect, it } from "vitest";
import macosConfig from "../src-tauri/tauri.macos.conf.json";
import { routeWorkspaceFile, type OpenedWorkspaceFile } from "./workspace-file-routing";

function file(name: string, input: string, kind: OpenedWorkspaceFile["kind"] = "text"): OpenedWorkspaceFile {
  return { name, input, kind, error: null };
}

describe("workspace file routing", () => {
  it.each([
    ["record.JSON", "json", "format"], ["events.ndjson", "json", "jsonl"],
    ["settings.yml", "yaml-json", "format"], ["data.csv", "csv-json", "format"],
    ["service.wsdl", "xml-format", "format"], ["view.erb", "erb-format", "format"],
    ["page.html", "html-format", "format"], ["style.scss", "scss-format", "format"],
    ["main.mjs", "js-format", "format"], ["main.ts", "node-runner", "ts"],
    ["main.mts", "node-runner", "ts"], ["component.tsx", "node-runner", "tsx"],
    ["component.jsx", "node-runner", "jsx"], ["main.php", "php-runner", "8.6.0"],
    ["main.rs", "rust-runner", "stable"], ["query.sql", "sql-format", "generic"],
    ["readme.md", "markdown-preview", ""], ["image.svg", "svg-css", "url"],
    ["unknown.log", "string-inspect", ""],
    ["unknown.constructor", "string-inspect", ""],
  ])("routes %s to %s", (name, toolId, mode) => {
    expect(routeWorkspaceFile(file(name, "hello"))).toMatchObject({ name, input: "hello", toolId, mode });
  });

  it("configures table delimiters", () => {
    expect(routeWorkspaceFile(file("data.tsv", "a\tb"))?.parameters).toEqual({ delimiter: "\t" });
    expect(routeWorkspaceFile(file("data.psv", "a|b"))?.parameters).toEqual({ delimiter: "|" });
  });

  it("routes verified content before its extension", () => {
    expect(routeWorkspaceFile(file("photo.dat", "data:image/png;base64,AA==", "image")))
      .toMatchObject({ toolId: "base64-image", mode: "encode" });
    expect(routeWorkspaceFile(file("certificate.pem", "certificate", "certificate")))
      .toMatchObject({ toolId: "x509" });
    expect(routeWorkspaceFile(file("document.plist", "<?xml version='1.0'?><plist/>")))
      .toMatchObject({ toolId: "xml-format" });
    expect(routeWorkspaceFile(file("result.har", "{\"log\":{}}")))
      .toMatchObject({ toolId: "json" });
    expect(routeWorkspaceFile(file("result.har", "not json")))
      .toMatchObject({ toolId: "string-inspect" });
  });

  it("does not create a tab for a failed read", () => {
    expect(routeWorkspaceFile({ name: "bad", input: null, kind: null, error: "Unsupported file" })).toBeNull();
  });

  it("routes every advertised Finder extension to a file-specific tool", () => {
    for (const association of macosConfig.bundle.fileAssociations) {
      for (const extension of association.ext) {
        expect(routeWorkspaceFile(file(`sample.${extension}`, "sample"))?.toolId, extension)
          .not.toBe("string-inspect");
      }
    }
  });
});
