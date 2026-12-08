const assert = require("node:assert/strict");
const path = require("node:path");
const { withApp } = require("./ui-harness.cjs");
const cases = require("./all-tool-cases.json");

async function catalog() {
  const { createServer } = await import("vite");
  const server = await createServer({
    root: path.resolve(__dirname, ".."),
    server: { middlewareMode: true, hmr: false },
    appType: "custom",
  });
  try {
    return (await server.ssrLoadModule("/src/tools.ts")).tools;
  } finally {
    await server.close();
  }
}

const fieldLabels = {
  path: "JSONPath",
  key: "HMAC secret",
  namespace: "Namespace UUID",
  pattern: "Pattern",
  flags: "Flags",
  replacement: "Replacement",
  base: "Input base",
  delimiter: "Delimiter",
  header: "Header row",
  flatten: "Flatten nested objects",
  transpose: "Transpose rows",
  timezone: "Time zone",
  filter: "Word filter",
  case_sensitive: "Case sensitive",
  correction: "Error correction",
};

async function optionsFor(page, { tool, mode, secondary }) {
  if (secondary == null) return;
  if (tool === "diff") {
    await page.locator(".output-pane [contenteditable=true]").click();
    await page.keyboard.insertText(secondary);
    return;
  }
  let values;
  if (["regex", "csv-json", "json-csv", "string-inspect"].includes(tool)) {
    values =
      tool === "regex" && !secondary.startsWith("{")
        ? { pattern: secondary }
        : JSON.parse(secondary);
  } else {
    const key = {
      json: "path",
      jwt: "key",
      ids: "namespace",
      "number-base": "base",
      cron: "timezone",
      qr: "correction",
    }[tool];
    assert.ok(key, "Missing option control for " + tool);
    values = { [key]: secondary };
  }
  for (const [key, value] of Object.entries(values)) {
    const label =
      tool === "jwt" && !mode.startsWith("hs")
        ? "Public key (PEM)"
        : fieldLabels[key];
    if (typeof value === "boolean") {
      await page
        .getByRole("checkbox", { name: label, exact: true })
        .setChecked(value);
    } else if (["base", "delimiter", "correction"].includes(key)) {
      await page
        .getByRole("combobox", { name: label, exact: true })
        .selectOption(String(value));
    } else {
      await page.getByLabel(label, { exact: true }).fill(String(value));
    }
  }
}

function verifyValue(text, { kind, value }) {
  switch (kind) {
    case "equals":
      return assert.equal(text, value);
    case "json":
      return assert.deepEqual(JSON.parse(text), value);
    case "contains":
      return assert.ok(
        text.includes(value),
        "Missing expected fragment " + JSON.stringify(value),
      );
    case "regex":
      return assert.match(text, new RegExp(value));
    case "error":
      return assert.ok(
        text.length && text.includes(value),
        "Unexpected error: " + text,
      );
    default:
      throw Error("Unknown expected result " + kind);
  }
}

async function runCase(page, bridge, entry, tool) {
  await page.reload();
  await page
    .locator("aside")
    .getByRole("button", { name: tool.name, exact: true })
    .click();
  const mode = tool.modes.find((m) => m.value === entry.mode);
  if (tool.modes.length > 5)
    await page
      .getByLabel("Operation", { exact: true })
      .selectOption(mode.value);
  else
    await page
      .getByRole("group", { name: "Operation" })
      .getByRole("button", { name: mode.label, exact: true })
      .click();
  await optionsFor(page, entry);
  bridge.clipboard = entry.input;
  if (entry.input)
    await page
      .locator(".input-pane")
      .getByRole("button", { name: "Paste", exact: true })
      .click();
  const index = bridge.calls.length;
  await page.locator(".run-button").click();
  const alert = page.getByRole("alert");
  const copy = page
    .locator(tool.id === "diff" ? ".diff-result" : ".output-pane")
    .getByRole("button", { name: "Copy", exact: true });
  if (entry.expect.kind === "error") {
    await alert.waitFor();
    verifyValue(await alert.innerText(), entry.expect);
  } else {
    await page.waitForFunction(() =>
      Boolean(
        document.querySelector(
          "[role=alert], .diff-result pre, .output-pane .pane-actions button + button",
        ),
      ),
    );
    if (await alert.count()) throw Error(await alert.innerText());
    if (tool.id === "diff")
      await page.getByRole("button", { name: "Patch", exact: true }).click();
    if (["html-preview", "markdown-preview"].includes(tool.id)) {
      const preview = page.locator("iframe.tool-preview");
      assert.equal(await preview.getAttribute("sandbox"), "");
      const body = preview.contentFrame().locator("body");
      assert.ok(
        (await body.innerText()).trim(),
        "The preview should render text",
      );
      assert.ok(
        (
          await preview
            .contentFrame()
            .locator('meta[http-equiv="Content-Security-Policy"]')
            .getAttribute("content")
        ).includes("default-src 'none'"),
      );
    } else if (await page.locator(".image-result img").count()) {
      await page.waitForFunction(
        () => document.querySelector(".image-result img")?.naturalWidth > 0,
      );
    } else {
      const visibleOutput =
        tool.id === "diff"
          ? page.locator(".diff-result pre")
          : page.locator(".output-pane .cm-content");
      assert.ok(
        (await visibleOutput.innerText()).trim(),
        "Empty output in the editor",
      );
    }
    bridge.clipboard = null;
    await copy.click();
    verifyValue(bridge.clipboard, entry.expect);
    const firstLine = page.locator(".output-pane .cm-content .cm-line").first();
    if (tool.id === "diff") {
      assert.equal(
        await page.locator(".diff-result pre").textContent(),
        bridge.clipboard,
      );
    } else if (await firstLine.count()) {
      assert.equal(
        await firstLine.textContent(),
        bridge.clipboard.split("\n")[0],
      );
    } else if (await page.locator(".image-result img").count()) {
      assert.equal(
        await page.locator(".image-result img").getAttribute("src"),
        bridge.clipboard,
      );
    } else {
      assert.ok(
        (
          await page.locator("iframe.tool-preview").getAttribute("srcdoc")
        ).endsWith(bridge.clipboard),
      );
    }
  }
  const calls = bridge.calls
    .slice(index)
    .filter((c) => c.command === "run_tool");
  assert.equal(calls.length, 1, "One click should run once");
  const args = calls[0].args;
  assert.equal(args.tool, tool.id);
  assert.equal(args.options.mode, entry.mode);
  assert.equal(args.input, entry.input);
}

async function main() {
  // Code runners use dedicated WebAssembly execution suites.
  const tools = (await catalog()).filter(({ id }) => !["php-runner", "rust-runner"].includes(id));
  for (const tool of tools)
    for (const mode of tool.modes) {
      assert.ok(
        cases.some(
          (c) =>
            c.tool === tool.id &&
            c.mode === mode.value &&
            c.expect.kind !== "error",
        ),
        "Missing successful test: " + tool.id + "/" + mode.value,
      );
    }
  const failures = [];
  const passed = new Map();
  await withApp(async ({ page, bridge }) => {
    for (const entry of cases) {
      try {
        await runCase(
          page,
          bridge,
          entry,
          tools.find((t) => t.id === entry.tool),
        );
        passed.set(entry.tool, (passed.get(entry.tool) ?? 0) + 1);
      } catch (error) {
        const finding =
          entry.tool + "/" + entry.mode + ": " + error.message.slice(0, 550);
        console.error(finding);
        failures.push(finding);
      }
    }
  });
  for (const tool of tools) {
    const total = cases.filter((c) => c.tool === tool.id).length;
    console.log(
      tool.name +
        " | " +
        tool.modes.length +
        " modes | " +
        (passed.get(tool.id) ?? 0) +
        "/" +
        total,
    );
  }
  console.log(
    "WebKit + Rust: " +
      (cases.length - failures.length) +
      "/" +
      cases.length +
      " cases, " +
      tools.length +
      " tools, " +
      tools.reduce((n, t) => n + t.modes.length, 0) +
      " modes",
  );
  assert.equal(failures.length, 0);
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
