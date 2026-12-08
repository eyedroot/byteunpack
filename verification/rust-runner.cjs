const { test } = require("node:test");
const assert = require("node:assert/strict");
const { withApp } = require("./ui-harness.cjs");

// Rust `no_std` wasm32-wasip1 fixture that writes "Rust WASM fixture\n" to stdout.
const wasm = "AGFzbQEAAAABDAJgBH9/f38Bf2AAAAIjARZ3YXNpX3NuYXBzaG90X3ByZXZpZXcxCGZkX3dyaXRlAAADBAMBAQEEBQFwAQEBBQMBABEGDgJ/AUGAgMAAC38AQQALBxMCBm1lbW9yeQIABl9zdGFydAADCoUBAwIACzEAAkAjgYCAgABBlIDAgABqKAIARQ0AAAsjgYCAgABBlIDAgABqQQE2AgAQgYCAgAALTgEBfyOAgICAAEEQayIAJICAgIAAIABBEjYCCCAAQYCAwIAANgIEIABBADYCDEEBIABBBGpBASAAQQxqEICAgIAAGiAAQRBqJICAgIAACwsbAQBBgIDAAAsSUnVzdCBXQVNNIGZpeHR1cmUK";

test("Rust Runner installs on request, executes WASM, and restores version pins per tab", async () => {
  await withApp(async ({ page, bridge }) => {
    const installed = new Set();
    bridge.rustRunnerStatus = ({ version }) => ({
      version: installed.has(version) ? version === "stable" ? "1.100.1" : version : null,
      canInstall: true,
    });
    bridge.rustRunnerCompile = (args) => {
      assert.ok(args.install || installed.has(args.version), "install requires explicit user action");
      installed.add(args.version);
      return { wasm, version: args.version === "stable" ? "1.100.1" : args.version };
    };

    const sidebar = page.getByRole("complementary", { name: "Tools" });
    const runners = sidebar.locator(".tool-group").filter({ has: page.getByText("Run Code", { exact: true }) });
    assert.deepEqual(await runners.locator("button").allTextContents(), ["PHP Runner", "Rust Runner"]);
    const rust = runners.getByRole("button", { name: "Rust Runner", exact: true });
    const sidebarIcon = rust.locator("img");
    await sidebarIcon.waitFor();
    const iconSource = await sidebarIcon.getAttribute("src");
    assert.ok(await sidebarIcon.evaluate((img) => img.complete && img.naturalWidth > 0));
    await rust.click();
    assert.equal(await page.getByRole("tab", { name: "Tab 1", exact: true })
      .locator('[data-tool-icon="rust-runner"] img').getAttribute("src"), iconSource);
    assert.equal(await page.locator('.workbench-heading [data-tool-icon="rust-runner"] img')
      .getAttribute("src"), iconSource);

    const version = page.getByRole("combobox", { name: "Rust version" });
    const edition = page.getByRole("combobox", { name: "Rust edition" });
    const input = page.getByRole("textbox", { name: "Input", exact: true });
    const output = page.locator(".output-pane .cm-content");
    const calls = () => bridge.calls.filter(({ command }) => command === "rust_runner_compile");
    assert.equal(await version.inputValue(), "stable");
    assert.equal(await edition.inputValue(), "2024");
    await page.getByRole("checkbox", { name: "Auto run" }).check();
    const sample = await input.innerText();
    assert.match(sample, /^fn main\(\)[\s\S]*scores\.iter\(\)\.sum\(\)/);
    await page.waitForTimeout(500);
    assert.equal(calls().length, 0);
    const install = page.getByRole("button", { name: /Install & Run/ });
    await install.waitFor();
    assert.equal(await install.locator("kbd").count(), 0);
    await install.click();
    await output.filter({ hasText: "Rust WASM fixture" }).waitFor({ timeout: 10_000 });
    assert.equal(calls()[0].args.install, true);
    assert.equal(calls()[0].args.version, "stable");
    assert.equal(calls()[0].args.edition, "2024");
    assert.equal(calls()[0].args.source.trimEnd(), sample.trimEnd());
    await page.getByRole("status").filter({ hasText: "Rust 1.100.1" }).waitFor();

    await version.selectOption({ label: "Specific version" });
    const pinnedVersion = page.getByRole("textbox", { name: "Rust version number" });
    await pinnedVersion.fill("1.85.1");
    await edition.selectOption("2021");
    await install.waitFor();
    await install.click();
    await page.getByRole("status").filter({ hasText: "Rust 1.85.1" }).waitFor();
    assert.equal(calls().at(-1).args.version, "1.85.1");
    assert.equal(calls().at(-1).args.edition, "2021");
    assert.equal(calls().at(-1).args.install, true);

    const group = page.locator("[data-workspace-group]").first();
    await group.getByRole("button", { name: "New tab", exact: true }).click();
    assert.equal(await version.inputValue(), "stable");
    assert.equal(await edition.inputValue(), "2024");
    await page.getByRole("tab", { name: "Tab 1", exact: true }).click();
    assert.equal(await pinnedVersion.inputValue(), "1.85.1");
    assert.equal(await edition.inputValue(), "2021");

    await page.evaluate(() => window.dispatchEvent(new CustomEvent("fixture-event", {
      detail: { event: "workspace-flush-request", payload: 72 },
    })));
    await page.waitForFunction(() => window.__lastWorkspaceFlush === 72);
    await page.reload();
    await pinnedVersion.waitFor();
    assert.equal(await pinnedVersion.inputValue(), "1.85.1");
    assert.equal(await edition.inputValue(), "2021");
    await page.getByRole("tab", { name: "Tab 2", exact: true }).click();
    assert.equal(await version.inputValue(), "stable");
    assert.equal(await edition.inputValue(), "2024");
  }, { restoreWorkspace: true });
});

test("Rust Runner displays compiler errors and cancels an in-flight compile", async () => {
  await withApp(async ({ page, bridge }) => {
    bridge.rustRunnerStatus = () => ({ version: "1.100.1", canInstall: true });
    bridge.rustRunnerCompile = () => { throw new Error("Rust compiler: mismatched types"); };
    await page.getByRole("button", { name: "Rust Runner", exact: true }).click();
    await page.locator(".run-button").click();
    await page.getByRole("alert").filter({ hasText: "mismatched types" }).waitFor();

    let finish;
    bridge.rustRunnerCompile = () => new Promise((resolve) => { finish = resolve; });
    bridge.rustRunnerCancel = () => finish?.({ wasm, version: "1.100.1" });
    await page.locator(".run-button").click();
    await page.getByRole("button", { name: "Cancel", exact: true }).waitFor();
    const compileCount = bridge.calls.filter(({ command }) => command === "rust_runner_compile").length;
    await page.keyboard.press("Meta+Enter");
    await page.waitForTimeout(100);
    assert.equal(bridge.calls.filter(({ command }) => command === "rust_runner_compile").length, compileCount);
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.waitForTimeout(100);
    assert.ok(bridge.calls.some(({ command }) => command === "rust_runner_cancel"));
    assert.doesNotMatch(await page.locator(".output-pane").innerText(), /Rust WASM fixture/);
  });
});
