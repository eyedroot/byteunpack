const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFile } = require("node:child_process");
const { withApp } = require("./ui-harness.cjs");
const { version: currentVersion } = require("../package.json");
const nextVersion = currentVersion.replace(/\d+$/, (patch) => String(Number(patch) + 1));

test("English is the default and language choices apply across the workspace, Settings and Quick Panel", async () => {
  await withApp(async ({ page, context, url }) => {
    await page.locator('html[lang="en"]').waitFor();
    await page.getByRole("textbox", { name: "Input", exact: true }).waitFor();
    const input = page.locator(".input-pane .cm-content");
    const draft = '{"draft":"原文"}';
    await input.fill(draft);
    const settings = await context.newPage();
    await settings.goto(url + "/#settings");
    const language = settings.locator("select").filter({ has: settings.locator('option[value="zh-Hant"]') });
    assert.equal(await language.inputValue(), "en");
    await language.selectOption("system");
    await page.locator('html[lang="zh-Hant"]').waitFor();
    await page.getByRole("textbox", { name: "輸入", exact: true }).waitFor();
    for (const [locale, inputLabel] of [["zh-Hans", "输入"], ["ja", "入力"], ["ko", "입력"], ["ar", "الإدخال"]]) {
      await language.selectOption(locale);
      await settings.locator(`html[lang="${locale}"]`).waitFor();
      await page.locator(`html[lang="${locale}"]`).waitFor();
      await page.getByRole("textbox", { name: inputLabel, exact: true }).waitFor();
    }
    assert.equal(await input.innerText(), draft);
    await settings.reload();
    assert.equal(await language.inputValue(), "ar");
    await settings.locator('html[lang="ar"][dir="rtl"]').waitFor();
    const panel = await context.newPage();
    await panel.goto(url + "/#quick-panel");
    await panel.locator('html[lang="ar"][dir="rtl"]').waitFor();
    await panel.locator('.quick-input-pane .cm-editor[dir="ltr"]').waitFor();
    assert.match(await panel.locator(".quick-title h1").innerText(), /[\u0600-\u06ff]/);
    await language.selectOption("en");
    await page.locator('html[lang="en"][dir="ltr"]').waitFor();
    await panel.getByRole("heading", { name: "Quick Panel", exact: true }).waitFor();
  }, { locale: "zh-TW" });
});

test("Arabic mirrors workspace controls while keeping editor content left to right", async () => {
  await withApp(async ({ page, context, url }) => {
    await page.locator('html[lang="ar"][dir="rtl"]').waitFor();
    const sidebar = page.locator(".sidebar");
    const workspace = page.locator(".workspace-groups");
    const sidebarBounds = await sidebar.boundingBox();
    const workspaceBounds = await workspace.boundingBox();
    assert.ok(sidebarBounds.x >= workspaceBounds.x + workspaceBounds.width - 1);
    const divider = page.locator(".sidebar-resize");
    const bounds = await divider.boundingBox();
    const x = bounds.x + bounds.width / 2;
    const y = bounds.y + bounds.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 60, y, { steps: 8 });
    await page.mouse.up();
    assert.ok((await sidebar.boundingBox()).width >= sidebarBounds.width + 55);

    const input = page.locator(".input-pane .cm-content");
    const output = page.locator(".output-pane .cm-content");
    const source = '{"language":"العربية","count":3}';
    await input.fill(source);
    assert.equal(await input.evaluate((node) => getComputedStyle(node).direction), "ltr");
    await page.locator(".run-button").click();
    await output.filter({ hasText: '"count": 3' }).waitFor();
    assert.deepEqual(JSON.parse(await output.innerText()), JSON.parse(source));

    const panel = await context.newPage();
    await panel.setViewportSize({ width: 680, height: 480 });
    await panel.goto(url + "/#quick-panel");
    const panelInput = panel.locator(".quick-input-pane");
    const panelOutput = panel.locator(".quick-output-pane");
    const initial = await panelInput.boundingBox();
    assert.ok(initial.x > (await panelOutput.boundingBox()).x);
    await drag(panel, panel.locator(".quick-divider"), panelOutput, 0.5, 0.5);
    assert.ok((await panelInput.boundingBox()).width > initial.width);
  }, { locale: "ar-SA", language: "system" });
});

async function drag(page, source, target, xFraction, yFraction) {
  const from = await source.boundingBox();
  const to = await target.boundingBox();
  assert.ok(from && to, "Drag targets should be visible");
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    to.x + to.width * xFraction,
    to.y + to.height * yFraction,
    { steps: 20 },
  );
  await page.mouse.up();
}

async function replaceInput(group, value) {
  await group.getByRole("button", { name: "Clear input" }).click();
  await group.locator(".input-pane [contenteditable=true]").fill(value);
}

test("native file opens restore first, preserve drafts, and select a new tool tab per file", async () => {
  const text = (name, input) => ({ name, input, kind: "text", error: null });
  const savedTab = {
    id: "tab-1", name: "My draft", toolId: "json", mode: "format", input: '{"draft":true}',
    secondary: "", parameters: {}, error: "",
  };
  await withApp(async ({ page, bridge }) => {
    const tab = (name) => page.getByRole("tab", { name, exact: true });
    await page.getByRole("checkbox", { name: "Auto run" }).check();
    await page.locator(".output-pane .cm-content").filter({ hasText: '"fromFile": true' }).waitFor();
    assert.equal(await tab("settings.json").getAttribute("aria-selected"), "true");

    bridge.workspaceFiles.push(
      text("scores.ts", "const scores: number[] = [2, 3];\nconsole.log(scores[0] + scores[1]);"),
      text("label.tsx", "const title: string = 'Widget';"),
      { name: "archive.zip", input: null, kind: null, error: "Unsupported file format" },
      text("query.sql", "select 1"),
      text("table.tsv", "name\tvalue\nexample\t7"),
    );
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("fixture-event", {
      detail: { event: "workspace-files" },
    })));
    await tab("CSV to JSON · table.tsv").waitFor();
    assert.deepEqual(await page.getByRole("tab").allTextContents(), [
      "My draft", "settings.json", "scores.ts", "label.tsx", "query.sql", "CSV to JSON · table.tsv",
    ]);
    const output = page.locator(".output-pane .cm-content");
    await output.filter({ hasText: '"value": "7"' }).waitFor();
    await page.getByRole("alert").filter({ hasText: "archive.zip" }).waitFor();
    await page.getByRole("button", { name: "Dismiss" }).click();

    await tab("label.tsx").click();
    await page.getByRole("heading", { name: "Node Runner", exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "TSX", exact: true }).getAttribute("aria-pressed"), "true");
    assert.equal(bridge.calls.filter(({ command }) => command === "node_runner_run").length, 0);
    await tab("My draft").click();
    assert.equal(await page.getByRole("textbox", { name: "Input", exact: true }).innerText(), savedTab.input);
  }, {
    restoreWorkspace: true,
    workspaceLayout: {
      tabs: [savedTab], groups: [{ id: "group-1", tabIds: ["tab-1"], activeId: "tab-1" }],
      activeGroupId: "group-1", activeId: "tab-1", splitDirection: null, nextNumber: 2,
    },
    workspaceTabs: [savedTab],
    workspaceFiles: [text("settings.json", '{"fromFile":true}')],
  });
});

test("Node Runner transpiles TypeScript and JSX on Run and marks syntax errors", async () => {
  await withApp(async ({ page, bridge }) => {
    bridge.nodeRunnerRun = ({ source }) => new Promise((resolve) => {
      const node = execFile(process.execPath, ["--input-type=module", "--enable-source-maps", "-"],
        { timeout: 4000 }, (error, stdout, stderr) => resolve({ success: !error, stdout, stderr }));
      node.stdin.end(source);
    });
    await page.getByRole("button", { name: "Node Runner", exact: true }).click();
    const run = page.locator(".run-button");
    const input = page.getByRole("textbox", { name: "Input", exact: true });
    const output = page.locator(".output-pane .cm-content");
    await run.click();
    await output.filter({ hasText: "Sum: 28" }).waitFor({ timeout: 15_000 });

    for (const mode of ["TSX", "JSX"]) {
      await page.getByRole("button", { name: mode, exact: true }).click();
      await input.fill(`/** @jsx element */\nconst element = (_tag, _props, value) => value;\nconst label${mode === "TSX" ? ": string" : ""} = "${mode} output";\nconsole.log(<label>{label}</label>);`);
      await run.click();
      await output.filter({ hasText: `${mode} output` }).waitFor();
    }

    await input.fill("const invalid = ;");
    await run.click();
    await page.locator(".input-pane .cm-lint-marker-error").waitFor();
    assert.equal(bridge.calls.filter(({ command }) => command === "node_runner_run").length, 3);
  });
});

test("Node Runner offers an explicit install and runs the same code after installation", async () => {
  await withApp(async ({ page, bridge }) => {
    let installed = false;
    let failInstall = true;
    let finishInstall;
    bridge.nodeRunnerStatus = () => ({ version: installed ? "26.14.0" : null, installVersion: "26.14.0" });
    bridge.nodeRunnerRun = ({ install }) => {
      if (!install) throw new Error("Node.js is not installed. Choose Install & Run.");
      if (failInstall) {
        failInstall = false;
        throw new Error("Node.js download failed");
      }
      return new Promise((resolve) => {
        finishInstall = () => {
          installed = true;
          resolve({ stdout: "Sum: 28\n", stderr: "", success: true });
        };
      });
    };
    await page.getByRole("button", { name: "Node Runner", exact: true }).click();
    const install = page.getByRole("button", { name: "Install & Run", exact: true });
    const calls = () => bridge.calls.filter(({ command }) => command === "node_runner_run");
    await install.waitFor();
    await page.waitForTimeout(350);
    assert.equal(calls().length, 0);

    await page.keyboard.press("Meta+Enter");
    await page.getByRole("alert").filter({ hasText: "Choose Install & Run" }).waitFor();
    assert.equal(calls()[0].args.install, false);
    await install.click();
    await page.getByRole("alert").filter({ hasText: "download failed" }).waitFor();
    assert.equal(calls()[1].args.install, true);

    await install.click();
    await page.getByRole("status").filter({ hasText: "Installing and running Node.js" }).waitFor();
    await page.keyboard.press("Meta+Enter");
    assert.equal(calls().length, 3);
    finishInstall();
    await page.locator(".output-pane .cm-content").filter({ hasText: "Sum: 28" }).waitFor();
    await page.getByRole("status").filter({ hasText: "Node 26.14.0" }).waitFor();
    assert.equal(calls()[2].args.install, true);

    bridge.nodeRunnerRun = ({ install }) => ({ stdout: "Cached runtime\n", stderr: "", success: true });
    await page.getByRole("button", { name: /^Run/ }).first().click();
    await page.locator(".output-pane .cm-content").filter({ hasText: "Cached runtime" }).waitFor();
    assert.equal(calls()[3].args.install, false);
  });
});

test("Node Runner retries an unavailable runtime check", async () => {
  await withApp(async ({ page, bridge }) => {
    bridge.nodeRunnerStatus = () => { throw new Error("Node check failed"); };
    await page.getByRole("button", { name: "Node Runner", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "Node check failed" }).waitFor();
    bridge.nodeRunnerStatus = () => ({ version: null, installVersion: "26.14.0" });
    await page.getByRole("button", { name: "Retry Node check" }).click();
    await page.getByRole("button", { name: "Install & Run", exact: true }).waitFor();
    assert.equal(bridge.calls.filter(({ command }) => command === "node_runner_run").length, 0);
  });
});

test("file associations display and refresh the system default after a confirmed or canceled change", async () => {
  await withApp(async ({ context, url, bridge }) => {
    let defaultApp = "TextEdit";
    let finishChange;
    bridge.listDefaultFileApps = () => [{
      id: "public.json", name: "JSON", extensions: [".json"], defaultApp,
      isDefault: defaultApp === "ByteUnpack", canSetDefault: true,
    }, {
      id: "public.comma-separated-values-text", name: "CSV", extensions: [".csv"], defaultApp: "Numbers",
      isDefault: false, canSetDefault: true,
    }];
    bridge.setDefaultFileApp = () => new Promise((resolve, reject) => { finishChange = { resolve, reject }; });
    const settings = await context.newPage();
    await settings.setViewportSize({ width: 600, height: 520 });
    await settings.emulateMedia({ colorScheme: "dark" });
    await settings.goto(url + "/#settings");
    await settings.getByRole("button", { name: "File Associations", exact: true }).click();
    const json = settings.locator(".preferences-row").filter({ hasText: ".json" });
    const csv = settings.locator(".preferences-row").filter({ hasText: ".csv" });
    await json.getByText("Default app TextEdit").waitFor();
    assert.equal(bridge.calls.filter(({ command }) => command === "set_default_file_app").length, 0);
    const makeDefault = json.getByRole("button", { name: "Make ByteUnpack the default for JSON" });
    await makeDefault.click();
    assert.equal(await csv.getByRole("button", { name: "Make ByteUnpack the default for CSV" }).isDisabled(), true);
    assert.equal(bridge.calls.filter(({ command }) => command === "set_default_file_app").at(-1).args.id, "public.json");
    finishChange.reject(new Error("The change was canceled"));
    await settings.getByRole("alert").filter({ hasText: "canceled" }).waitFor();
    await json.getByText("Default app TextEdit").waitFor();
    await makeDefault.click();
    defaultApp = "ByteUnpack";
    finishChange.resolve();
    await json.getByRole("button", { name: "JSON uses ByteUnpack by default" }).waitFor();
    assert.equal(await json.getByRole("button", { name: "JSON uses ByteUnpack by default" }).isDisabled(), true);

    defaultApp = "Preview";
    await settings.evaluate(() => window.dispatchEvent(new Event("focus")));
    await json.getByText("Default app Preview").waitFor();
  });
});

test("file associations can retry a failed system query", async () => {
  await withApp(async ({ context, url, bridge }) => {
    bridge.listDefaultFileApps = () => { throw new Error("Could not query defaults"); };
    const settings = await context.newPage();
    await settings.goto(url + "/#settings");
    await settings.getByRole("button", { name: "File Associations", exact: true }).click();
    await settings.getByRole("alert").filter({ hasText: "Could not query defaults" }).waitFor();
    bridge.listDefaultFileApps = () => [{
      id: "public.json", name: "JSON", extensions: [".json"], defaultApp: "TextEdit",
      isDefault: false, canSetDefault: true,
    }];
    await settings.getByRole("button", { name: "Retry", exact: true }).click();
    await settings.getByText("Default app TextEdit").waitFor();
  });
});

test("Quick Panel routes captured text through auto detection and lets the user choose a tool", async () => {
  await withApp(async ({ context, url, bridge }) => {
    const source = '{"project":"ByteUnpack","enabled":true}';
    bridge.quickPanelInput = source;
    const panel = await context.newPage();
    await panel.goto(url + "/#quick-panel");
    const chooser = panel.getByRole("combobox", { name: "Tool", exact: true });
    await chooser.getByRole("option", { name: "Auto detect · JSON" }).waitFor({ state: "attached" });
    const input = panel.getByRole("textbox", { name: "Quick Panel input" });
    const output = panel.locator(".quick-output-pane .cm-content");
    await output.filter({ hasText: '"project": "ByteUnpack"' }).waitFor();
    assert.equal(await input.innerText(), source);
    await panel.getByRole("button", { name: "Copy", exact: true }).click();
    assert.deepEqual(JSON.parse(bridge.clipboard), JSON.parse(source));
    assert.equal(bridge.workspaceTabs.size, 0);

    bridge.quickPanelInput = "aGVsbG8=";
    await panel.evaluate(() => window.dispatchEvent(new CustomEvent("fixture-event", {
      detail: { event: "quick-panel-input" },
    })));
    await panel.getByText("Choose a tool above to process this text").waitFor();
    await chooser.selectOption("base64");
    await panel.getByRole("combobox", { name: "Operation" }).selectOption("decode");
    await output.filter({ hasText: "hello" }).waitFor();
    assert.equal(await input.innerText(), "aGVsbG8=");
    await panel.keyboard.press("Escape");
    assert.ok(bridge.calls.some(({ command }) => command === "hide_quick_panel"));
  });
});

test("Quick Panel resizes side-by-side and stacked editors independently", async () => {
  await withApp(async ({ context, url }) => {
    const panel = await context.newPage();
    await panel.emulateMedia({ colorScheme: "light" });
    await panel.setViewportSize({ width: 680, height: 480 });
    await panel.goto(url + "/#quick-panel");
    const divider = panel.getByRole("separator", { name: "Resize Quick Panel panes" });
    const input = panel.getByRole("region", { name: "Input", exact: true });
    const output = panel.getByRole("region", { name: "Output", exact: true });
    await divider.waitFor();
    const dividerColor = () => divider.evaluate((handle) => getComputedStyle(handle).backgroundColor);
    const transparent = "rgba(0, 0, 0, 0)";
    await panel.mouse.move(5, 5);
    assert.equal(await dividerColor(), transparent);
    await divider.hover();
    assert.notEqual(await dividerColor(), transparent);
    assert.equal(await divider.evaluate((handle) => getComputedStyle(handle).backgroundClip), "padding-box");
    const initialInput = await input.boundingBox();
    const initialOutput = await output.boundingBox();
    assert.ok(Math.abs(initialInput.width - initialOutput.width) < 1);
    await drag(panel, divider, output, 0.8, 0.5);
    assert.equal(await divider.getAttribute("aria-valuenow"), "70");
    assert.ok((await input.boundingBox()).width > initialInput.width);
    assert.ok((await output.boundingBox()).width < initialOutput.width);
    await panel.mouse.move(5, 5);
    assert.equal(await dividerColor(), transparent);

    await divider.press("ArrowLeft");
    assert.equal(await divider.getAttribute("aria-valuenow"), "65");
    await drag(panel, divider, input, 0.2, 0.5);
    assert.equal(await divider.getAttribute("aria-valuenow"), "30");
    assert.ok((await input.boundingBox()).width < initialInput.width);

    await panel.setViewportSize({ width: 410, height: 900 });
    await panel.locator('.quick-divider[aria-orientation="horizontal"]').waitFor();
    assert.equal(await divider.evaluate((handle) => getComputedStyle(handle).cursor), "row-resize");
    const stackedInput = await input.boundingBox();
    const stackedOutput = await output.boundingBox();
    assert.equal(stackedInput.width, stackedOutput.width);
    assert.ok(stackedOutput.y > stackedInput.y + stackedInput.height);
    assert.ok(Math.abs(stackedInput.height - stackedOutput.height) < 1);
    await drag(panel, divider, input, 0.5, 0.2);
    assert.equal(await divider.getAttribute("aria-valuenow"), "30");
    assert.ok((await input.boundingBox()).height < stackedInput.height);
    assert.ok((await output.boundingBox()).height > stackedOutput.height);
    await drag(panel, divider, output, 0.5, 0.9);
    assert.equal(await divider.getAttribute("aria-valuenow"), "70");
    assert.ok((await input.boundingBox()).height > stackedInput.height);
    await divider.press("ArrowUp");
    assert.equal(await divider.getAttribute("aria-valuenow"), "65");
    await divider.press("ArrowDown");
    assert.equal(await divider.getAttribute("aria-valuenow"), "70");

    await panel.setViewportSize({ width: 680, height: 480 });
    await panel.emulateMedia({ colorScheme: "dark" });
    await panel.locator('html[data-theme="dark"]').waitFor({ state: "attached" });
    await panel.getByRole("button", { name: "Close Quick Panel" }).focus();
    await panel.mouse.move(5, 5);
    assert.equal(await dividerColor(), transparent);
    await divider.press("ArrowRight");
    assert.equal(await divider.getAttribute("aria-valuenow"), "35");
    assert.equal(await divider.evaluate((handle) => handle.matches(":focus-visible")), true);
    assert.notEqual(await dividerColor(), transparent);
  });
});

test("Quick Panel header does not select text during a drag while the editor remains selectable", async () => {
  await withApp(async ({ context, url }) => {
    const panel = await context.newPage();
    await panel.goto(url + "/#quick-panel");
    const title = panel.getByRole("heading", { name: "Quick Panel", exact: true });
    const bounds = await title.boundingBox();
    assert.ok(bounds);
    await panel.mouse.move(bounds.x + 1, bounds.y + bounds.height / 2);
    await panel.mouse.down();
    await panel.mouse.move(bounds.x + bounds.width - 1, bounds.y + bounds.height / 2, { steps: 12 });
    await panel.mouse.up();
    assert.equal(await panel.evaluate(() => window.getSelection().toString()), "");
    assert.equal(await panel.locator(".quick-title img").getAttribute("draggable"), "false");

    const example = '{"format":"JSON"}';
    await panel.getByRole("textbox", { name: "Quick Panel input" }).fill(example);
    await panel.keyboard.press("Meta+a");
    assert.equal(await panel.evaluate(() => window.getSelection().toString()), example);
  });
});

test("Quick Panel transparency is opt-in and follows the saved native setting", async () => {
  await withApp(async ({ context, url, bridge }) => {
    const settings = await context.newPage();
    await settings.goto(url + "/#settings");
    const general = settings.getByRole("button", { name: "General", exact: true });
    await general.click();
    const option = settings.getByRole("checkbox", { name: /Transparent Quick Panel/ });
    await option.waitFor();
    assert.equal(await option.isChecked(), false);

    await option.click();
    await option.and(settings.locator(":checked")).waitFor();
    assert.equal(bridge.quickPanelAppearance.transparent, true);
    await settings.reload();
    await general.click();
    await option.and(settings.locator(":checked")).waitFor();

    bridge.setQuickPanelTransparency = () => { throw new Error("Appearance settings could not be saved"); };
    await option.click();
    await settings.getByRole("alert").filter({ hasText: "Appearance settings could not be saved" }).waitFor();
    assert.equal(await option.isChecked(), true);
    bridge.setQuickPanelTransparency = undefined;
    await option.click();
    await option.and(settings.locator(":not(:checked)")).waitFor();
    assert.equal(bridge.quickPanelAppearance.transparent, false);
  });
});

test("Quick Panel shortcut is opt-in and the panel opens without Input Monitoring", async () => {
  await withApp(async ({ context, url, bridge }) => {
    const settings = await context.newPage();
    await settings.goto(url + "/#settings");
    await settings.getByRole("button", { name: "General", exact: true }).click();
    const shortcut = settings.getByRole("checkbox", { name: /Open Quick Panel with/ });
    await shortcut.waitFor();
    assert.equal(await shortcut.isChecked(), false);
    await shortcut.click();
    await shortcut.and(settings.locator(":checked")).waitFor();
    await settings.getByText(/Input Monitoring/, { exact: false }).waitFor();
    assert.equal(bridge.quickPanelShortcut.listening, false);
    const openSystemSettings = settings.getByRole("button", { name: "Open System Settings", exact: true });
    await openSystemSettings.click();
    await settings.waitForFunction(() => !document.querySelector("[role=alert]"));
    assert.ok(bridge.calls.some(({ command }) => command === "open_input_monitoring_settings"));
    const [panel] = await Promise.all([
      context.waitForEvent("page"),
      settings.getByRole("button", { name: "Open Quick Panel" }).click(),
    ]);
    await panel.getByRole("textbox", { name: "Quick Panel input" }).waitFor();
    bridge.quickPanelShortcut.permitted = true;
    bridge.quickPanelShortcut.listening = true;
    await settings.evaluate(() => window.dispatchEvent(new Event("focus")));
    await openSystemSettings.waitFor({ state: "hidden" });
    await shortcut.click();
    await shortcut.and(settings.locator(":not(:checked)")).waitFor();
    assert.equal(bridge.quickPanelShortcut.enabled, false);
  });
});

test("Color paints the converted swatch and still copies the JSON result", async () => {
  await withApp(async ({ page, bridge }) => {
    await page.getByRole("button", { name: "Color", exact: true }).click();
    const input = page.getByRole("textbox", { name: "Input", exact: true });
    await input.fill("#7a8b6c");
    await page.locator(".run-button").click();
    const swatch = page.getByRole("img", { name: "Color preview #7A8B6C" });
    await swatch.waitFor();
    assert.equal(
      await swatch.locator(".color-preview-fill").evaluate((fill) => getComputedStyle(fill).backgroundColor),
      "rgb(122, 139, 108)",
    );
    await page.locator(".output-pane").getByRole("button", { name: "Copy", exact: true }).click();
    assert.equal(JSON.parse(bridge.clipboard).hex, "#7A8B6C");
    await input.fill("rgb(122 139 108 / 0.5)");
    await page.locator(".run-button").click();
    const translucent = page.getByRole("img", { name: "Color preview #7A8B6C80" });
    await translucent.waitFor();
    assert.match(
      await translucent.locator(".color-preview-fill").evaluate((fill) => getComputedStyle(fill).backgroundColor),
      /^rgba\(122, 139, 108, 0\.5/,
    );
  });
});

test("workspace restores only visible tabs and flushes the last edit before quit", async () => {
  await withApp(async ({ page, bridge }) => {
    const tabLoads = () => bridge.calls
      .filter(({ command }) => command === "workspace_load_tab")
      .map(({ args }) => args.id);
    const group = page.locator("[data-workspace-group]").first();
    const first = group.getByRole("tab", { name: "Tab 1", exact: true });
    const input = group.getByRole("textbox", { name: "Input", exact: true });
    await input.fill('{"first":1}');
    await group.locator(".run-button").click();
    await group.locator(".output-pane .cm-content").filter({ hasText: '"first": 1' }).waitFor();
    await group.getByRole("button", { name: "New tab", exact: true }).click();
    await input.fill('{"second":2}');
    await group.getByRole("tab", { name: "Tab 2", exact: true }).dblclick();
    await group.getByRole("textbox", { name: "Tab name" }).fill("Second");
    await group.getByRole("textbox", { name: "Tab name" }).press("Enter");
    const second = group.getByRole("tab", { name: "Second", exact: true });
    const flush = async (requestId) => {
      await page.evaluate((payload) => window.dispatchEvent(new CustomEvent("fixture-event", {
        detail: { event: "workspace-flush-request", payload },
      })), requestId);
      await page.waitForFunction((id) => window.__lastWorkspaceFlush === id, requestId);
    };
    await flush(31);
    assert.ok(bridge.calls.some(({ command, args }) =>
      command === "workspace_flush_complete" && args.requestId === 31 && args.error === null));
    assert.equal(bridge.workspaceTabs.get("tab-2").input, '{"second":2}');

    await page.reload();
    await second.waitFor();
    await input.waitFor();
    assert.equal(await input.innerText(), '{"second":2}');
    assert.deepEqual(tabLoads(), ["tab-2"]);
    await first.click();
    await group.locator(".output-pane .cm-content").filter({ hasText: '"first": 1' }).waitFor();
    assert.deepEqual(tabLoads(), ["tab-2", "tab-1"]);

    await page.getByRole("button", { name: "Compare tabs", exact: true }).click();
    const comparison = page.getByRole("region", { name: "Compare tabs" });
    await comparison.waitFor();
    assert.deepEqual(tabLoads(), ["tab-2", "tab-1"]);
  }, { restoreWorkspace: true });
});

test("split workspace restores both visible tabs and loads comparison targets on demand", async () => {
  const tabs = ["visible-1", "visible-2", "hidden"].map((id) => ({
    id, name: id, toolId: "json", mode: "format",
    input: JSON.stringify({ id }), secondary: "", parameters: {},
  }));
  const workspaceLayout = {
    groups: [
      { id: "group-1", tabIds: ["visible-1", "hidden"], activeId: "visible-1" },
      { id: "group-2", tabIds: ["visible-2"], activeId: "visible-2" },
    ],
    tabs: tabs.map(({ id, name, toolId, mode }) => ({ id, name, toolId, mode })),
    activeId: "visible-2", activeGroupId: "group-2", splitDirection: "horizontal", nextNumber: 4,
  };
  await withApp(async ({ page, bridge }) => {
    const loaded = () => bridge.calls.filter(({ command }) => command === "workspace_load_tab")
      .map(({ args }) => args.id);
    const groups = page.locator("[data-workspace-group]");
    for (const [index, tab] of tabs.slice(0, 2).entries()) {
      const input = groups.nth(index).locator(".input-pane .cm-content");
      await input.filter({ hasText: tab.id }).waitFor();
    }
    assert.deepEqual(loaded().sort(), ["visible-1", "visible-2"]);
    await page.getByRole("button", { name: "Compare tabs", exact: true }).click();
    const comparison = page.getByRole("region", { name: "Compare tabs" });
    await comparison.getByLabel("Left tab").selectOption("hidden");
    await comparison.locator(".comparison-pane").first().locator(".cm-content")
      .filter({ hasText: '"hidden"' }).waitFor();
    assert.deepEqual(loaded().sort(), ["hidden", "visible-1", "visible-2"]);
  }, { restoreWorkspace: true, workspaceLayout, workspaceTabs: tabs });
});

test("default tabs keep their width and the tab strip scrolls only horizontally", async () => {
  await withApp(async ({ page }) => {
    const groups = page.locator("[data-workspace-group]");
    const group = groups.first();
    const tabs = group.locator(".workspace-tab");
    const tabList = group.getByRole("tablist", { name: "Workspace tabs" });
    const tabWidth = (index) =>
      tabs.nth(index).evaluate((tab) => tab.getBoundingClientRect().width);
    const verticalOverflow = (list) =>
      list.evaluate((element) => element.scrollHeight - element.clientHeight);
    const addTab = group.getByRole("button", { name: "New tab", exact: true });

    await page.emulateMedia({ colorScheme: "light" });
    await tabs.first().waitFor();
    const firstWidth = await tabWidth(0);
    assert.equal(await verticalOverflow(tabList), 0, "Single tab should fit vertically");
    await addTab.click();
    assert.equal(await tabWidth(0), firstWidth);
    assert.equal(await tabWidth(1), firstWidth);
    await group.getByRole("tab", { name: "Tab 1", exact: true }).click();
    assert.equal(await tabWidth(0), firstWidth);
    assert.equal(await tabWidth(1), firstWidth);

    for (let index = 0; index < 7; index++) await addTab.click();
    await page.setViewportSize({ width: 780, height: 560 });
    await page.emulateMedia({ colorScheme: "dark" });
    const activeTab = group.getByRole("tab", { selected: true });
    await activeTab.press("Home");
    await activeTab.press("End");
    const lastTab = group.getByRole("tab", { name: "Tab 9", exact: true });
    assert.ok(await lastTab.evaluate((tab) => tab === document.activeElement));
    assert.equal(await lastTab.getAttribute("aria-selected"), "true");
    assert.ok(await tabList.evaluate((element) => element.scrollLeft > 0));
    assert.equal(await verticalOverflow(tabList), 0, "Overflowing tabs should still fit vertically");

    await page.keyboard.press("Meta+Backslash");
    await groups.nth(1).waitFor();
    for (const list of await page.getByRole("tablist", { name: "Workspace tabs" }).all()) {
      assert.equal(await verticalOverflow(list), 0, "Split tab strips should fit vertically");
    }
  });
});

test("tool-specific drafts, keyboard palette and tab rename survive navigation", async () => {
  await withApp(async ({ page }) => {
    const group = page.locator("[data-workspace-group]").first();
    await replaceInput(group, '{"alpha":1}');
    await page.getByRole("button", { name: "Base64", exact: true }).click();
    await replaceInput(group, "hello");
    await page.getByRole("button", { name: "JSON", exact: true }).click();
    assert.equal(
      await group.locator(".input-pane .cm-content").innerText(),
      '{"alpha":1}',
    );
    await page.keyboard.press("Meta+k");
    const palette = page.getByRole("combobox", {
      name: "Search tools and commands",
    });
    await palette.fill("yaml");
    await palette.press("ArrowDown");
    await palette.press("Enter");
    await group
      .getByRole("heading", { name: "JSON to YAML", exact: true })
      .waitFor();
    await page.getByRole("button", { name: "Base64", exact: true }).click();
    assert.equal(
      await group.locator(".input-pane .cm-content").innerText(),
      "hello",
    );
    await page.keyboard.press("Meta+t");
    const newTab = group.getByRole("tab", { name: "Tab 2", exact: true });
    await newTab.dblclick();
    await group.getByRole("textbox", { name: "Tab name" }).fill("Candidate");
    await group.getByRole("textbox", { name: "Tab name" }).press("Enter");
    await group.getByRole("tab", { name: "Candidate", exact: true }).waitFor();
    await replaceInput(group, "other");
    await group.getByRole("tab", { name: "Tab 1", exact: true }).click();
    assert.equal(
      await group.locator(".input-pane .cm-content").innerText(),
      "hello",
    );
    await page.keyboard.press("Meta+Shift+BracketRight");
    assert.equal(
      await group.locator(".input-pane .cm-content").innerText(),
      "other",
    );
  });
});

test("Command-W confirms before closing a tab with content and Escape keeps the draft", async () => {
  await withApp(async ({ page }) => {
    const input = page.getByRole("textbox", { name: "Input", exact: true });
    await input.fill('{"keep":true}');
    await page.getByRole("button", { name: "New tab", exact: true }).click();
    await input.fill('{"draft":true}');

    const dialog = page.getByRole("alertdialog", { name: "Close tab?" });
    await page.keyboard.press("Meta+w");
    await dialog.waitFor();
    await dialog.getByText("Tab 2", { exact: false }).waitFor();
    await dialog.getByRole("button", { name: "Cancel", exact: true }).and(page.locator(":focus")).waitFor();
    await page.keyboard.press("Meta+w");
    await page.keyboard.press("Meta+t");
    assert.equal(await dialog.count(), 1);
    assert.equal(await page.locator(".workspace-tab").count(), 2);

    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await input.innerText(), '{"draft":true}');

    await page.setViewportSize({ width: 780, height: 600 });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.locator('html[data-theme="dark"]').waitFor();
    await page.keyboard.press("Meta+w");
    await dialog.getByRole("button", { name: "Close Tab", exact: true }).click();
    await page.getByRole("tab", { name: "Tab 2", exact: true }).waitFor({ state: "detached" });
    assert.equal(await input.innerText(), '{"keep":true}');
  });
});

test("the tab button and context menu protect drafts from a different tool", async () => {
  await withApp(async ({ page }) => {
    const tab = page.getByRole("tab", { name: "Tab 2", exact: true });
    const input = page.getByRole("textbox", { name: "Input", exact: true });
    await page.getByRole("button", { name: "New tab", exact: true }).click();
    await input.fill('{"draft":true}');
    const sidebar = page.getByRole("complementary", { name: "Tools" });
    await sidebar.getByRole("button", { name: "CSS", exact: true }).click();

    const dialog = page.getByRole("alertdialog", { name: "Close tab?" });
    await page.getByRole("button", { name: "Close Tab 2", exact: true }).click();
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await sidebar.getByRole("button", { name: "JSON", exact: true }).click();
    assert.equal(await input.innerText(), '{"draft":true}');

    await tab.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Close tab", exact: true }).click();
    await dialog.getByRole("button", { name: "Close Tab", exact: true }).click();
    await tab.waitFor({ state: "detached" });
  });
});

test("closing an unopened restored tab requests confirmation and Cancel preserves its saved input", async () => {
  const tabs = [
    { id: "tab-1", name: "Active", toolId: "json", mode: "format" },
    { id: "tab-2", name: "Saved draft", toolId: "json", mode: "format" },
  ];
  const savedInput = '{"savedDraft":true}';
  await withApp(async ({ page, bridge }) => {
    const saved = page.getByRole("tab", { name: "Saved draft", exact: true });
    await page.getByRole("button", { name: "Close Saved draft", exact: true }).click();
    assert.ok(!bridge.calls.some(({ command, args }) => command === "workspace_load_tab" && args.id === "tab-2"));
    const dialog = page.getByRole("alertdialog", { name: "Close tab?" });
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await saved.click();
    await page.getByRole("textbox", { name: "Input", exact: true }).filter({ hasText: savedInput }).waitFor();
  }, {
    restoreWorkspace: true,
    workspaceLayout: {
      tabs, groups: [{ id: "group-1", tabIds: ["tab-1", "tab-2"], activeId: "tab-1" }],
      activeGroupId: "group-1", activeId: "tab-1", splitDirection: null, nextNumber: 3,
    },
    workspaceTabs: tabs.map((tab) => ({
      ...tab, input: tab.id === "tab-2" ? savedInput : "", secondary: "", parameters: {},
    })),
  });
});

test("tab close confirmation can be disabled in General settings", async () => {
  await withApp(async ({ page, context, url }) => {
    const settings = await context.newPage();
    const general = settings.getByRole("button", { name: "General", exact: true });
    const option = settings.getByRole("checkbox", { name: /Confirm before closing tabs/ });
    await settings.goto(url + "/#settings");
    await general.click();
    assert.equal(await option.isChecked(), true);
    await option.uncheck();
    await settings.reload();
    await general.click();
    assert.equal(await option.isChecked(), false);

    await page.bringToFront();
    await page.getByRole("button", { name: "New tab", exact: true }).click();
    await page.getByRole("textbox", { name: "Input", exact: true }).fill('{"draft":true}');
    await page.keyboard.press("Meta+w");
    await page.getByRole("tab", { name: "Tab 2", exact: true }).waitFor({ state: "detached" });
    assert.equal(await page.getByRole("alertdialog").count(), 0);
  });
});

test("group drag, shared split, move, close and divider", async () => {
  await withApp(async ({ page }) => {
    const groups = page.locator("section[data-workspace-group]");
    const group = (index) => groups.nth(index);
    const tab = (index, name) =>
      group(index).getByRole("tab", { name, exact: true });
    await replaceInput(group(0), '{"old":1}');
    await group(0).getByRole("button", { name: "New tab" }).click();
    await replaceInput(group(0), '{"new":2}');
    await tab(0, "Tab 1").click();
    await drag(
      page,
      tab(0, "Tab 2"),
      group(0).locator("[data-workspace-panel]"),
      0.94,
      0.4,
    );
    await group(1).waitFor();
    assert.match(
      await group(0).locator(".input-pane .cm-content").innerText(),
      /old/,
    );
    assert.match(
      await group(1).locator(".input-pane .cm-content").innerText(),
      /new/,
    );
    const divider = page.getByRole("separator", {
      name: "Resize editor groups",
    });
    const before = await divider.getAttribute("aria-valuenow");
    await divider.focus();
    await divider.press("ArrowRight");
    assert.notEqual(await divider.getAttribute("aria-valuenow"), before);
    await drag(page, tab(1, "Tab 2"), tab(0, "Tab 1"), 0.3, 0.5);
    await group(1).waitFor({ state: "detached" });
    assert.equal(await group(0).getByRole("tab").count(), 2);
    await page.keyboard.press("Meta+Alt+Backslash");
    await group(1).waitFor();
    assert.equal(await divider.getAttribute("aria-orientation"), "horizontal");
    await replaceInput(group(1), '{"shared":true}');
    assert.match(
      await group(0).locator(".input-pane .cm-content").innerText(),
      /shared/,
    );
    await group(1).getByRole("button", { name: "New tab" }).click();
    await replaceInput(group(1), '{"independent":true}');
    assert.match(
      await group(0).locator(".input-pane .cm-content").innerText(),
      /shared/,
    );
    await page.keyboard.press("Meta+w");
    await page.getByRole("alertdialog", { name: "Close tab?" })
      .getByRole("button", { name: "Close Tab", exact: true }).click();
    await page.keyboard.press("Meta+w");
    await group(1).waitFor({ state: "detached" });
    assert.match(
      await group(0).locator(".input-pane .cm-content").innerText(),
      /shared/,
    );
  });
});

test("context menu group actions and comparison show selected tab input and diff", async () => {
  await withApp(async ({ page }) => {
    const groups = page.locator("section[data-workspace-group]");
    const group = (index) => groups.nth(index);
    const tab = (index, name) =>
      group(index).getByRole("tab", { name, exact: true });
    const menu = async (index, name, action) => {
      await tab(index, name).click({ button: "right" });
      await page.getByRole("menuitem", { name: action, exact: true }).click();
    };
    await replaceInput(group(0), "before");
    await group(0).getByRole("button", { name: "New tab" }).click();
    await replaceInput(group(0), "after");
    await page.getByRole("button", { name: "Compare tabs" }).click();
    const comparison = page.getByRole("region", { name: "Compare tabs" });
    await comparison.waitFor();
    const compareTab = tab(0, "Compare");
    assert.equal(await compareTab.getAttribute("aria-selected"), "true");
    assert.equal(await group(0).getByRole("tab").count(), 3);
    assert.equal(await comparison.getByLabel("Left tab").getByRole("option", { name: "Compare", exact: true }).count(), 0);
    assert.match(await comparison.innerText(), /before/);
    assert.match(await comparison.innerText(), /after/);
    await comparison.getByRole("button", { name: "Show diff" }).click();
    await comparison
      .locator(".comparison-diff")
      .getByText(/before/)
      .waitFor();
    await comparison.getByRole("button", { name: "Swap" }).click();
    assert.equal(await comparison.getByLabel("Left tab").inputValue(), "tab-2");
    await tab(0, "Tab 2").click();
    assert.equal(await group(0).getByRole("textbox", { name: "Input", exact: true }).innerText(), "after");
    await compareTab.click();
    await comparison.waitFor();
    assert.equal(await comparison.getByLabel("Left tab").inputValue(), "tab-2");
    await comparison.locator(".comparison-diff").getByText(/before/).waitFor();
    await page.getByRole("button", { name: "Compare tabs" }).click();
    assert.equal(await group(0).getByRole("tab").count(), 3);
    await comparison.getByLabel("Comparison layout").selectOption("vertical");
    assert.equal(
      await comparison.getByRole("separator").getAttribute("aria-orientation"),
      "horizontal",
    );
    await comparison.getByRole("button", { name: "Close comparison" }).click();
    assert.equal(await tab(0, "Compare").count(), 0);
    assert.equal(await group(0).getByRole("textbox", { name: "Input", exact: true }).innerText(), "after");
    await menu(0, "Tab 2", "Split Down");
    await group(1).waitFor();
    await group(1).getByRole("button", { name: "New tab" }).click();
    await menu(1, "Tab 3", "Move to Other Group");
    assert.equal(await group(0).getByRole("tab").count(), 3);
    await menu(0, "Tab 3", "Unsplit");
    await group(1).waitFor({ state: "detached" });
  });
});

test("Compare tab closes independently with the tab button and keyboard shortcut", async () => {
  await withApp(async ({ page }) => {
    const input = page.getByRole("textbox", { name: "Input", exact: true });
    await input.fill("first draft");
    await page.getByRole("button", { name: "New tab" }).click();
    await input.fill("second draft");
    const compareButton = page.getByRole("button", { name: "Compare tabs", exact: true });
    await compareButton.click();
    await page.getByRole("tab", { name: "Compare", exact: true }).waitFor();
    await page.getByRole("button", { name: "Close Compare", exact: true }).click();
    assert.equal(await page.getByRole("tab", { name: "Compare", exact: true }).count(), 0);
    assert.equal(await input.innerText(), "second draft");
    await compareButton.click();
    await page.getByRole("tab", { name: "Compare", exact: true }).waitFor();
    await page.keyboard.press("Meta+w");
    assert.equal(await page.getByRole("tab", { name: "Compare", exact: true }).count(), 0);
    assert.equal(await input.innerText(), "second draft");
    await page.getByRole("tab", { name: "Tab 1", exact: true }).click();
    assert.equal(await input.innerText(), "first draft");
  });
});

test("closing the final comparison source leaves a usable workspace", async () => {
  await withApp(async ({ page }) => {
    await page.getByRole("button", { name: "New tab" }).click();
    await page.getByRole("button", { name: "Compare tabs" }).click();
    await page.getByRole("tab", { name: "Tab 1", exact: true }).click();
    await page.keyboard.press("Meta+w");
    await page.getByRole("tab", { name: "Tab 2", exact: true }).click();
    await page.keyboard.press("Meta+w");
    await page.getByRole("heading", { name: "JSON", exact: true }).waitFor();
    assert.equal(await page.getByRole("tab", { name: "Compare", exact: true }).count(), 0);
    assert.equal(await page.getByRole("tab").count(), 1);
  });
});

test("sidebar resizing and settings, theme, font and shortcut persistence", async () => {
  await withApp(async ({ page, context, url }) => {
    const sidebar = page.getByRole("separator", {
      name: "Resize tool sidebar",
    });
    const before = Number(await sidebar.getAttribute("aria-valuenow"));
    await sidebar.focus();
    await sidebar.press("ArrowRight");
    assert.equal(
      Number(await sidebar.getAttribute("aria-valuenow")),
      before + 10,
    );
    const settings = await context.newPage();
    await settings.goto(url + "/#settings");
    await settings
      .getByRole("heading", { name: "Settings", exact: true })
      .waitFor();
    await settings
      .getByRole("combobox", { name: /^Theme/ })
      .selectOption("dark");
    const forest = settings.getByRole("button", { name: /Forest/ });
    await forest.click();
    assert.equal(await forest.getAttribute("aria-pressed"), "true");
    const font = settings.getByLabel("Editor font", { exact: true });
    await font.fill("Nonexistent ByteUnpack Font");
    await font.press("Enter");
    await settings
      .getByText("Font unavailable. Using a fallback font.")
      .waitFor();
    await settings.reload();
    assert.equal(
      await settings.getByRole("combobox", { name: /^Theme/ }).inputValue(),
      "dark",
    );
    assert.equal(
      await settings
        .getByRole("button", { name: /Forest/ })
        .getAttribute("aria-pressed"),
      "true",
    );
    assert.equal(
      await settings.getByLabel("Editor font", { exact: true }).inputValue(),
      "Nonexistent ByteUnpack Font",
    );
    await settings
      .getByRole("navigation", { name: "Settings sections" })
      .getByRole("button", { name: "Keyboard shortcuts" })
      .click();
    const rename = settings.locator("#shortcut-renameTab");
    await rename.click();
    await rename.press("Meta+Alt+KeyR");
    assert.match(await rename.inputValue(), /⌘.*⌥.*R/);
    await settings.reload();
    await settings
      .getByRole("navigation", { name: "Settings sections" })
      .getByRole("button", { name: "Keyboard shortcuts" })
      .click();
    assert.match(
      await settings.locator("#shortcut-renameTab").inputValue(),
      /⌘.*⌥.*R/,
    );
    await settings.getByRole("button", { name: "Reset", exact: true }).click();
    assert.equal(
      await settings.locator("#shortcut-renameTab").inputValue(),
      "",
    );
  });
});

test("settings shortcut opens settings and changed shortcut works in the app", async () => {
  await withApp(async ({ page, context }) => {
    await page.keyboard.press("Meta+,");
    await expectPageCount(context, 2);
    const settings = context.pages().find((candidate) => candidate !== page);
    await settings
      .getByRole("heading", { name: "Settings", exact: true })
      .waitFor();
    await settings
      .getByRole("navigation", { name: "Settings sections" })
      .getByRole("button", { name: "Keyboard shortcuts" })
      .click();
    const rename = settings.locator("#shortcut-renameTab");
    await rename.click();
    await rename.press("Meta+Alt+KeyR");
    await settings.getByText("Shortcut saved.").waitFor();
    await page.bringToFront();
    await page.keyboard.press("Meta+Alt+KeyR");
    const name = page.getByRole("textbox", { name: "Tab name" });
    await name.waitFor();
    await name.fill("Renamed with shortcut");
    await name.press("Enter");
    await page.getByRole("tab", { name: "Renamed with shortcut" }).waitFor();
  });
});

async function expectPageCount(context, count) {
  for (let i = 0; i < 40 && context.pages().length < count; i++) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(context.pages().length, count);
}

test("auto-run formats both groups independently and recovers after invalid input", async () => {
  await withApp(async ({ page }) => {
    const groups = page.locator("section[data-workspace-group]");
    const first = groups.first();
    await page.locator(".auto-toggle").click();
    assert.equal(
      await page.getByRole("checkbox", { name: /Auto run/ }).isChecked(),
      true,
    );
    await replaceInput(first, '{"first":1}');
    await first.getByRole("button", { name: "Save", exact: true }).waitFor();
    assert.match(
      await first.locator(".output-pane .cm-content").innerText(),
      /"first": 1/,
    );
    await first.getByRole("button", { name: "New tab" }).click();
    await replaceInput(first, '{"second":2}');
    await first.getByRole("tab", { name: "Tab 1" }).click();
    await drag(
      page,
      first.getByRole("tab", { name: "Tab 2" }),
      first.locator("[data-workspace-panel]"),
      0.95,
      0.4,
    );
    const second = groups.nth(1);
    await second.locator(".input-pane").waitFor();
    assert.equal(await first.locator(".output-pane").isVisible(), false);
    assert.equal(await second.locator(".output-pane").isVisible(), false);
    const view = (group, name) =>
      group
        .getByRole("group", { name: "Visible pane" })
        .getByRole("button", { name, exact: true });
    await view(second, "Output").click();
    assert.equal(await first.locator(".output-pane").isVisible(), false);
    assert.equal(await second.locator(".input-pane").isVisible(), false);
    await view(first, "Both").click();
    await view(second, "Both").click();
    await second.getByRole("button", { name: "Save", exact: true }).waitFor();
    assert.match(
      await second.locator(".output-pane .cm-content").innerText(),
      /"second": 2/,
    );
    await replaceInput(second, '{"invalid":');
    await second.getByRole("alert").waitFor();
    assert.match(
      await first.locator(".output-pane .cm-content").innerText(),
      /"first": 1/,
    );
    await replaceInput(second, '{"fixed":3}');
    await second.locator(".output-pane .cm-content").filter({ hasText: '"fixed": 3' }).waitFor();
    assert.equal(await second.getByText("Modified", { exact: true }).count(), 0);
  });
});

test("all theme previews persist and update the open editor", async () => {
  await withApp(async ({ page, context, url }) => {
    const settings = await context.newPage();
    await settings.goto(url + "/#settings");
    const theme = settings.getByRole("combobox", { name: /^Theme/ });
    assert.deepEqual(await theme.locator("option").allTextContents(), [
      "System",
      "Light",
      "Dark",
    ]);
    assert.equal(await settings.locator(".theme-preview-option").count(), 6);
    for (const [mode, palette] of [
      ["light", "Paper"],
      ["light", "Glacier"],
      ["light", "Sand"],
      ["dark", "Graphite"],
      ["dark", "Midnight"],
      ["dark", "Forest"],
    ]) {
      await theme.selectOption(mode);
      const choice = settings.getByRole("button", {
        name: new RegExp(palette),
      });
      await choice.click();
      assert.equal(await choice.getAttribute("aria-pressed"), "true");
      await page.waitForFunction(
        ([expectedTheme, expectedPalette]) =>
          document.documentElement.dataset.theme === expectedTheme &&
          document.documentElement.dataset.palette === expectedPalette,
        [mode, palette.toLowerCase()],
      );
    }
    await settings.reload();
    assert.equal(await theme.inputValue(), "dark");
    assert.equal(
      await settings
        .getByRole("button", { name: /Sand/ })
        .getAttribute("aria-pressed"),
      "true",
    );
    assert.equal(
      await settings
        .getByRole("button", { name: /Forest/ })
        .getAttribute("aria-pressed"),
      "true",
    );
  });
});

test("find and open file shortcuts target the active editor group", async () => {
  await withApp(async ({ page }) => {
    const groups = page.locator("section[data-workspace-group]");
    const first = groups.first();
    await replaceInput(first, "left document");
    await first.getByRole("button", { name: "New tab" }).click();
    await replaceInput(first, "right document");
    await first.getByRole("tab", { name: "Tab 1" }).click();
    await drag(
      page,
      first.getByRole("tab", { name: "Tab 2" }),
      first.locator("[data-workspace-panel]"),
      0.95,
      0.4,
    );
    const second = groups.nth(1);
    await second.getByRole("tab", { name: "Tab 2" }).click();
    await page.keyboard.press("Meta+f");
    await second.locator(".cm-search").waitFor({ timeout: 1500 });
    assert.equal(await first.locator(".cm-search").count(), 0);
    await page.keyboard.press("Escape");
    await second.getByRole("tab", { name: "Tab 2" }).click();
    const chooserPromise = page.waitForEvent("filechooser");
    await page.keyboard.press("Meta+o");
    const chooser = await chooserPromise;
    assert.equal(
      await chooser
        .element()
        .evaluate((element) =>
          element
            .closest("[data-workspace-group]")
            .getAttribute("data-workspace-group"),
        ),
      await second.getAttribute("data-workspace-group"),
    );
    await chooser.setFiles({
      name: "input.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("loaded into right"),
    });
    await second
      .locator(".input-pane .cm-content")
      .getByText("loaded into right")
      .waitFor();
    assert.equal(
      await first.locator(".input-pane .cm-content").innerText(),
      "left document",
    );
  });
});

test("edited or loaded input preserves the previous output until Run succeeds", async () => {
  await withApp(async ({ page, bridge }) => {
    const group = page.locator("[data-workspace-group]").first();
    const output = group.locator(".output-pane .cm-content");
    const heading = group.locator(".workbench-heading");
    const modified = heading.getByText("Modified", { exact: true });
    const run = heading.locator(".run-button");

    await replaceInput(group, '{"first":1}');
    await run.click();
    await output.filter({ hasText: '"first": 1' }).waitFor();
    assert.equal(await modified.count(), 0);

    await replaceInput(group, '{"second":2}');
    await modified.waitFor();
    assert.match(await output.innerText(), /"first": 1/);
    await run.click();
    await output.filter({ hasText: '"second": 2' }).waitFor();
    assert.equal(await modified.count(), 0);

    await replaceInput(group, '{"broken":');
    await run.click();
    await group.getByRole("alert").waitFor();
    assert.match(await output.innerText(), /"second": 2/);
    await modified.waitFor();

    await page.locator(".auto-toggle").click();
    assert.equal(await page.getByRole("checkbox", { name: /Auto run/ }).isChecked(), true);
    const chooserPromise = page.waitForEvent("filechooser");
    await group.getByRole("button", { name: "Open file", exact: true }).click();
    const chooser = await chooserPromise;
    await chooser.setFiles({
      name: "next.json",
      mimeType: "application/json",
      buffer: Buffer.from('{"loaded":3}'),
    });
    await group.locator(".input-pane .cm-content").filter({ hasText: '{"loaded":3}' }).waitFor();
    await modified.waitFor();
    const runCalls = bridge.calls.filter((call) => call.command === "run_tool").length;
    await page.waitForTimeout(750);
    assert.equal(bridge.calls.filter((call) => call.command === "run_tool").length, runCalls);
    assert.match(await output.innerText(), /"second": 2/);
    await run.click();
    await output.filter({ hasText: '"loaded": 3' }).waitFor();
    assert.equal(await modified.count(), 0);
  });
});

test("an empty result can be distinguished from pending input, copied and saved", async () => {
  await withApp(async ({ page, bridge }) => {
    await page.getByRole("button", { name: "Base64", exact: true }).click();
    const output = page.locator(".output-pane");
    const copy = output.getByRole("button", { name: "Copy" });
    assert.equal(await copy.isEnabled(), false);
    await page.locator(".run-button").click();
    await output.getByText("0 characters", { exact: true }).waitFor();
    bridge.clipboard = "previous content";
    await copy.click();
    assert.equal(bridge.clipboard, "");
    await output.getByRole("button", { name: "Save", exact: true }).click();
    await output.getByRole("button", { name: "Saved", exact: true }).waitFor();
    assert.equal(bridge.saves.at(-1).content, "");
  });
});

test("automatic updates check at startup, and Settings can reopen the same offer", async () => {
  await withApp(async ({ page, context, url, bridge }) => {
    const checks = () =>
      bridge.calls.filter((c) => c.command === "check_for_updates").length;
    assert.equal(checks(), 0);
    const settings = await context.newPage();
    await settings.goto(url + "/#settings");
    await settings
      .getByRole("button", { name: "General", exact: true })
      .click();
    const toggle = settings.getByRole("checkbox", {
      name: /Check for updates automatically/,
    });
    const check = settings.getByRole("button", {
      name: "Check now",
      exact: true,
    });
    bridge.update = {
      current: currentVersion,
      latest: nextVersion,
      updateAvailable: true,
      releaseUrl: "https://github.com/eyedroot/byteunpack/releases",
    };
    await toggle.check();
    const dialog = page.getByRole("dialog", { name: "ByteUnpack update available" });
    await dialog.waitFor();
    assert.equal(checks(), 1);
    await dialog.getByRole("button", { name: "Later" }).click();
    await dialog.waitFor({ state: "hidden" });
    await page.setViewportSize({ width: 780, height: 560 });
    const offerButton = page.getByRole("button", { name: `ByteUnpack ${nextVersion} is available` });
    await offerButton.waitFor();
    const offerBounds = await offerButton.boundingBox();
    const workspaceBounds = await page.locator(".body").boundingBox();
    assert.ok(offerBounds && workspaceBounds && offerBounds.y + offerBounds.height <= workspaceBounds.y);
    await offerButton.press("Enter");
    await dialog.waitFor();
    assert.equal(checks(), 1, "Reopening a known offer should not check again");
    await dialog.getByRole("button", { name: "Later" }).click();
    bridge.update = new Error("Offline");
    await page.reload();
    await dialog.waitFor();
    assert.equal(checks(), 2, "Startup should check again and retain a known offer offline");
    await dialog.getByRole("button", { name: "Later" }).click();
    await toggle.uncheck();
    await check.click();
    await settings
      .getByText(/Could not check for updates: .*Offline/)
      .waitFor();
    bridge.update = {
      current: currentVersion,
      latest: nextVersion,
      updateAvailable: true,
      releaseUrl: "https://github.com/eyedroot/byteunpack/releases",
    };
    await check.click();
    await dialog.getByRole("button", { name: "View release" }).click();
    assert.ok(bridge.calls.some((call) => call.command === "open_releases"));
    assert.ok(bridge.calls.some((call) => call.command === "show_main_window"));
    assert.equal(checks(), 4);
    await dialog.getByRole("button", { name: "Later" }).click();
    await offerButton.waitFor();
    bridge.update = { current: currentVersion, latest: currentVersion, updateAvailable: false };
    await toggle.check();
    await offerButton.waitFor({ state: "hidden" });
    assert.equal(checks(), 5);
  });
});

test("signed updates show progress, cancel and retry, then install on explicit confirmation", async () => {
  await withApp(async ({ page, context, url, bridge }) => {
    bridge.update = {
      current: currentVersion,
      latest: `v${nextVersion}`,
      updateAvailable: true,
      canInstall: true,
      notes: "A sample update",
    };
    const settings = await context.newPage();
    await settings.goto(url + "/#settings");
    await settings.getByRole("button", { name: "General", exact: true }).click();
    await settings.getByRole("button", { name: "Check now", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByText("A sample update", { exact: true }).waitFor();
    assert.ok(await dialog.locator("img").evaluate((image) => image.naturalWidth > 0));
    const download = dialog.getByRole("button", { name: "Download Update" });
    let resolveDownload;
    bridge.downloadUpdate = async (_, progress) => {
      await progress({ downloaded: 64, total: 100 });
      return new Promise((resolve) => { resolveDownload = resolve; });
    };
    bridge.cancelUpdate = () => resolveDownload({ status: "canceled" });
    await download.click();
    await dialog.getByText("64%", { exact: true }).waitFor();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await dialog.waitFor({ state: "hidden" });
    const firstDownload = bridge.calls.find((call) => call.command === "download_update");
    assert.equal(
      bridge.calls.find((call) => call.command === "cancel_update").args.requestId,
      firstDownload.args.requestId,
    );
    await page.getByRole("button", { name: `ByteUnpack v${nextVersion} is available` }).click();
    bridge.downloadUpdate = async () => { throw Error("Signature verification failed"); };
    await download.click();
    await dialog.getByRole("alert").filter({ hasText: "Signature verification failed" }).waitFor();
    bridge.downloadUpdate = async () => ({ status: "ready" });
    await download.click();
    const install = dialog.getByRole("button", { name: "Install and Restart" });
    await install.waitFor();
    assert.equal(bridge.calls.filter((call) => call.command === "install_update").length, 0);
    let finishInstall;
    bridge.installUpdate = () => new Promise((resolve) => { finishInstall = resolve; });
    await install.click();
    await dialog.getByRole("heading", { name: "Installing update" }).waitFor();
    const lastDownload = bridge.calls.filter((call) => call.command === "download_update").at(-1);
    const installed = bridge.calls.find((call) => call.command === "install_update");
    assert.equal(installed.args.requestId, lastDownload.args.requestId);
    assert.notEqual(installed.args.requestId, firstDownload.args.requestId);
    finishInstall(false);
    await dialog.getByRole("heading", { name: "Update installed" }).waitFor();
    await dialog.getByText("Quit and reopen ByteUnpack to finish the update.").waitFor();
    assert.equal(await install.count(), 0);
  });
});

test("a changed update offer replaces the stale version before download and a withdrawn offer clears it", async () => {
  await withApp(async ({ page, context, url, bridge }) => {
    const initial = {
      current: currentVersion,
      latest: `v${nextVersion}`,
      updateAvailable: true,
      canInstall: true,
      notes: "Previous release notes",
    };
    const replacement = { ...initial, latest: "v9.9.9", notes: "New release notes" };
    bridge.update = initial;
    const settings = await context.newPage();
    await settings.goto(url + "/#settings");
    await settings.getByRole("button", { name: "General", exact: true }).click();
    await settings.getByRole("button", { name: "Check now", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "ByteUnpack update available" });
    await dialog.getByText("Previous release notes").waitFor();
    bridge.downloadUpdate = async () => ({ status: "changed", update: replacement });
    await dialog.getByRole("button", { name: "Download Update" }).click();
    await dialog.getByText("New release notes").waitFor();
    assert.ok((await dialog.innerText()).includes("9.9.9"));
    assert.equal(bridge.calls.filter((call) => call.command === "download_update").length, 1);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("byteunpack-available-update")).latest), "v9.9.9");
    await dialog.getByRole("button", { name: "Later" }).click();
    await page.getByRole("button", { name: "ByteUnpack v9.9.9 is available" }).click();
    await dialog.getByText("New release notes").waitFor();
    bridge.downloadUpdate = async () => ({ status: "changed", update: null });
    await dialog.getByRole("button", { name: "Download Update" }).click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await page.getByRole("button", { name: "ByteUnpack v9.9.9 is available" }).count(), 0);
    assert.equal(await page.evaluate(() => localStorage.getItem("byteunpack-available-update")), "null");
  });
});

test("a QR code can be exported as PNG, opened as a file and decoded to its original text", async () => {
  await withApp(async ({ page, bridge }) => {
    await page.locator("aside").getByRole("button", { name: /QR/ }).click();
    const payload = "ByteUnpack 파일 왕복 123";
    await page.locator(".input-pane [contenteditable=true]").fill(payload);
    await page.locator(".run-button").click();
    await page.locator(".output-pane img").waitFor();
    await page
      .locator(".output-pane")
      .getByRole("button", { name: "Save", exact: true })
      .click();
    await page.getByRole("button", { name: "Saved", exact: true }).waitFor();
    const { content, filename, encoding } = bridge.saves.at(-1);
    assert.equal(encoding, "base64");
    assert.match(filename, /\.png$/);
    const bytes = Buffer.from(content.split(";base64,")[1], "base64");
    assert.equal(bytes.subarray(1, 4).toString(), "PNG");
    await page.getByRole("button", { name: "Read image", exact: true }).click();
    const chooserEvent = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Open file", exact: true }).click();
    await (
      await chooserEvent
    ).setFiles({ name: filename, mimeType: "image/png", buffer: bytes });
    await page.waitForFunction(() =>
      document
        .querySelector(".input-pane .cm-content")
        ?.textContent?.includes("data:image/png;base64,"),
    );
    await page.locator(".run-button").click();
    await page
      .locator(".output-pane .cm-line")
      .getByText(payload, { exact: true })
      .waitFor();
  });
});

test("system appearance uses the shared palettes and aligns editor and toolbar controls", async () => {
  await withApp(async ({ page, context }) => {
    for (const [colorScheme, palette] of [
      ["light", "paper"],
      ["dark", "graphite"],
    ]) {
      await page.emulateMedia({ colorScheme });
      await page.reload();
      await page
        .locator(`html[data-theme="${colorScheme}"][data-palette="${palette}"]`)
        .waitFor();
      await page.waitForFunction(() => {
        const editor = document.querySelector(".input-pane .cm-editor");
        const line = editor?.querySelector(".cm-line");
        const gutter = [...(editor?.querySelectorAll(".cm-lineNumbers .cm-gutterElement") ?? [])]
          .find((element) => getComputedStyle(element).visibility === "visible");
        return line && gutter &&
          Math.abs(line.getBoundingClientRect().top - gutter.getBoundingClientRect().top) <= 1;
      });
      const metrics = await page.evaluate(() => {
        const toolbar = document
          .querySelector(".titlebar")
          .getBoundingClientRect();
        const control = document
          .querySelector(".search-trigger")
          .getBoundingClientRect();
        const sidebar = getComputedStyle(document.querySelector(".sidebar"));
        const editor = document.querySelector(".input-pane .cm-editor");
        const line = editor.querySelector(".cm-line").getBoundingClientRect();
        const gutter = [
          ...editor.querySelectorAll(".cm-lineNumbers .cm-gutterElement"),
        ]
          .find((element) => getComputedStyle(element).visibility === "visible")
          .getBoundingClientRect();
        return {
          height: toolbar.height,
          controlDelta: Math.abs(
            control.top + control.height / 2 - toolbar.top - toolbar.height / 2,
          ),
          backdrop: sidebar.backdropFilter || sidebar.webkitBackdropFilter,
          lineDelta: Math.abs(line.top - gutter.top),
        };
      });
      assert.equal(metrics.height, 48);
      assert.ok(metrics.controlDelta <= 1);
      assert.match(metrics.backdrop, /blur\(/);
      assert.ok(metrics.lineDelta <= 1);
    }
    const sidebar = page.getByRole("complementary", { name: "Tools" });
    const toggle = page.getByRole("button", { name: "Toggle tool sidebar" });
    await toggle.click();
    assert.equal(await sidebar.isVisible(), false);
    await toggle.click();
    assert.equal(await sidebar.isVisible(), true);
    const [settings] = await Promise.all([
      context.waitForEvent("page"),
      page.getByRole("button", { name: "Settings", exact: true }).click(),
    ]);
    await settings.locator('[data-preview-palette="paper"]').waitFor();
    const swatch = await settings
      .locator('[data-preview-palette="paper"]')
      .evaluate((element) => getComputedStyle(element).backgroundColor);
    await page.emulateMedia({ colorScheme: "light" });
    await page.locator('html[data-palette="paper"]').waitFor();
    const paper = await page
      .locator(".input-pane .cm-editor")
      .evaluate((element) => getComputedStyle(element).backgroundColor);
    assert.equal(swatch, paper);
  });
});

test("the sidebar meets the workspace while preserving the resize hit area", async () => {
  await withApp(async ({ page }) => {
    const sidebar = page.getByRole("complementary", { name: "Tools" });
    const handle = page.getByRole("separator", { name: "Resize tool sidebar" });
    const workspace = page.locator(".workspace-groups");

    async function assertJoined() {
      const edge = await sidebar.boundingBox();
      const start = await workspace.boundingBox();
      assert.ok(Math.abs(edge.x + edge.width - start.x) <= 1);
    }

    await assertJoined();
    const footer = sidebar.locator(".sidebar-footer");
    await footer.getByText(`v${currentVersion}`, { exact: true }).waitFor();
    for (const colorScheme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme });
      await page.locator(`html[data-theme="${colorScheme}"]`).waitFor();
      assert.equal(
        await footer.evaluate(
          (element) => getComputedStyle(element).backgroundColor,
        ),
        "rgba(0, 0, 0, 0)",
      );
    }
    const footerY = (await footer.boundingBox()).y;
    await sidebar.locator(".sidebar-tools").evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    assert.equal((await footer.boundingBox()).y, footerY);
    const before = Number(await handle.getAttribute("aria-valuenow"));
    const target = await handle.boundingBox();
    const x = target.x + target.width / 2;
    const y = target.y + target.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 30, y, { steps: 5 });
    await page.mouse.up();
    assert.ok(Number(await handle.getAttribute("aria-valuenow")) > before);
    await assertJoined();

    await page.getByRole("button", { name: "New tab", exact: true }).click();
    await page.keyboard.press("Meta+Backslash");
    await workspace.locator("[data-workspace-group]").nth(1).waitFor();
    await assertJoined();
  });
});

test("clipboard input stays with its requesting tab and Run reveals the result", async () => {
  await withApp(async ({ page, bridge }) => {
    const groups = page.locator("[data-workspace-group]");
    const left = groups.first();
    await left.getByRole("button", { name: "New tab", exact: true }).click();
    await drag(
      page,
      left.getByRole("tab", { name: "Tab 2", exact: true }),
      left.locator("[data-workspace-panel]"),
      0.95,
      0.4,
    );
    const right = groups.nth(1);
    await right.waitFor();

    let releaseClipboard;
    let signalReadStarted;
    const readStarted = new Promise((resolve) => {
      signalReadStarted = resolve;
    });
    bridge.readClipboard = () =>
      new Promise((resolve) => {
        releaseClipboard = resolve;
        signalReadStarted();
      });
    await right.getByRole("button", { name: "Paste", exact: true }).click();
    await readStarted;
    await replaceInput(left, '{"left":1}');
    releaseClipboard('{"right":2}');
    await right
      .locator(".input-pane .cm-content")
      .getByText('{"right":2}')
      .waitFor();
    assert.equal(
      await left.locator(".input-pane .cm-content").innerText(),
      '{"left":1}',
    );

    await right.locator(".run-button").click();
    await right
      .locator(".output-pane .cm-content")
      .getByText('"right": 2')
      .waitFor();
    assert.equal(await left.locator(".input-pane").isVisible(), true);

    await right
      .getByRole("group", { name: "Visible pane" })
      .getByRole("button", { name: "Input", exact: true })
      .click();
    await replaceInput(right, '{"broken":');
    await right.locator(".run-button").click();
    await right.getByRole("alert").waitFor();
    assert.equal(await right.locator(".input-pane").isVisible(), true);
  });
});

test("clipboard suggestions carry the input to the new tool and preserve existing drafts", async () => {
  await withApp(async ({ page, bridge }) => {
    const group = page.locator("[data-workspace-group]").first();
    const sidebar = page.getByRole("complementary", { name: "Tools" });
    await sidebar.getByRole("button", { name: "Base64", exact: true }).click();
    await replaceInput(group, "Unrelated Base64 draft");
    await sidebar.getByRole("button", { name: "JSON", exact: true }).click();
    bridge.clipboard = "SGVsbG8=";
    await group.getByRole("button", { name: "Paste", exact: true }).click();
    await group
      .locator(".suggestions")
      .getByRole("button", { name: "Base64" })
      .click();

    assert.equal(
      await group
        .getByRole("tab", { name: "Tab 2" })
        .getAttribute("aria-selected"),
      "true",
    );
    assert.equal(
      await group.locator(".input-pane .cm-content").innerText(),
      "SGVsbG8=",
    );
    assert.equal(
      await group
        .getByRole("button", { name: "Decode", exact: true })
        .getAttribute("aria-pressed"),
      "true",
    );
    await group.getByRole("tab", { name: "Tab 1" }).click();
    await sidebar.getByRole("button", { name: "Base64", exact: true }).click();
    assert.equal(
      await group.locator(".input-pane .cm-content").innerText(),
      "Unrelated Base64 draft",
    );
  });
});

test("tab switches preserve the input caret and undo history", async () => {
  await withApp(async ({ page }) => {
    const group = page.locator("[data-workspace-group]").first();
    const input = group.getByRole("textbox", { name: "Input", exact: true });
    await input.pressSequentially("abcd");
    await input.press("ArrowLeft");
    await input.press("ArrowLeft");
    await group.getByRole("button", { name: "New tab", exact: true }).click();
    await group.getByRole("tab", { name: "Tab 1", exact: true }).click();
    await input.focus();
    await input.press("KeyX");
    assert.equal(await input.innerText(), "abxcd");
    await input.press("Meta+z");
    assert.equal(await input.innerText(), "abcd");
    await input.press("Meta+z");
    await input.locator(".cm-placeholder").waitFor();
  });
});

test("the tab uses its underline for keyboard focus after renaming", async () => {
  await withApp(async ({ page }) => {
    const tab = (name) => page.getByRole("tab", { name, exact: true });
    const nameInput = page.getByRole("textbox", { name: "Tab name" });
    const original = tab("Tab 1");
    const outline = (element) =>
      element.evaluate((node) => getComputedStyle(node).outlineStyle);

    await original.click();
    assert.equal(await outline(original), "none");
    await original.dblclick();
    await nameInput.fill("Discarded");
    await nameInput.press("Escape");
    await original.and(page.locator(":focus")).waitFor();
    assert.equal(await outline(original), "none");

    await page.emulateMedia({ colorScheme: "dark" });
    await page.locator('html[data-theme="dark"]').waitFor();
    await original.dblclick();
    await nameInput.fill("Restored");
    const editingStyle = await nameInput.evaluate((node) => {
      const style = getComputedStyle(node);
      return [style.outlineStyle, style.borderTopWidth];
    });
    await nameInput.press("Enter");
    const renamed = tab("Restored");
    await renamed.and(page.locator(":focus")).waitFor();
    assert.equal(await outline(renamed), "none");
    assert.deepEqual(editingStyle, ["none", "0px"]);

    await page.getByRole("button", { name: "New tab", exact: true }).click();
    await tab("Tab 2").press("ArrowLeft");
    await renamed.and(page.locator(":focus-visible")).waitFor();
    const underline = await renamed.evaluate((node) => ({
      shadow: getComputedStyle(node.closest(".workspace-tab")).boxShadow,
      color: getComputedStyle(node).getPropertyValue("--focus-ring").trim(),
    }));
    const focusRgb = underline.color.slice(1).match(/../g).map((part) => parseInt(part, 16));
    assert.ok(underline.shadow.includes(`rgb(${focusRgb.join(", ")})`));
    assert.equal(await outline(renamed), "none");
  });
});

test("sidebar and editor scrolling stay below the title bar", async () => {
  await withApp(async ({ page }) => {
    await page.setViewportSize({ width: 1010, height: 560 });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.locator('html[data-theme="dark"]').waitFor();
    const group = page.locator("[data-workspace-group]").first();
    const input = JSON.stringify(Array.from({ length: 80 }, (_, id) => id), null, 2);
    await replaceInput(group, input);
    await group.locator(".run-button").click();
    await group.getByRole("button", { name: "Save", exact: true }).waitFor();
    const titlebar = page.locator(".titlebar");
    const initialBounds = await titlebar.boundingBox();

    for (const selector of [
      ".sidebar-tools",
      ".input-pane .cm-scroller",
      ".output-pane .cm-scroller",
    ]) {
      const panel = page.locator(selector);
      await panel.evaluate((node) => { node.scrollTop = 0; });
      await panel.hover();
      await page.mouse.wheel(0, 180);
      await page.waitForFunction(
        (target) => document.querySelector(target).scrollTop > 0,
        selector,
      );
      await panel.evaluate((node) => { node.scrollTop = node.scrollHeight; });
      await page.mouse.wheel(0, 1200);
      await panel.evaluate((node) => { node.scrollTop = 0; });
      await page.mouse.wheel(0, -1200);
      assert.deepEqual(await titlebar.boundingBox(), initialBounds);
      assert.equal(await page.evaluate(() => window.scrollY), 0);
    }

    assert.equal(
      await page.locator("html").evaluate((root) => getComputedStyle(root).overscrollBehaviorY),
      "none",
    );
  });
});

test("the macOS drag regions leave toolbar controls interactive after resizing", async () => {
  await withApp(async ({ page, bridge }) => {
    if (
      (await page.locator(".app-shell").getAttribute("data-platform")) !== "mac"
    )
      return;
    async function regionsAfter(callCount) {
      for (let attempt = 0; attempt < 50; attempt += 1) {
        const calls = bridge.calls
          .slice(callCount)
          .filter((call) => call.command === "set_drag_regions");
        if (calls.length) return calls.at(-1).args.regions;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      assert.fail("macOS title bar geometry was never sent");
    }
    for (const width of [1250, 810]) {
      const callCount = bridge.calls.length;
      await page.setViewportSize({ width, height: 800 });
      const regions = await regionsAfter(callCount);
      assert.ok(regions.length > 0);
      const title = page.locator(".titlebar");
      const bounds = await title.boundingBox();
      const topControls = await title
        .locator("button, label")
        .evaluateAll((elements) =>
          elements.map((element) => {
            const { left, top, width, height } =
              element.getBoundingClientRect();
            return { x: left + width / 2, y: top + height / 2 };
          }),
        );
      const contains = (region, point) =>
        point.x >= region.x &&
        point.x < region.x + region.width &&
        point.y >= region.y &&
        point.y < region.y + region.height;
      assert.ok(
        regions.every(
          (region) =>
            region.y >= bounds.y &&
            region.y + region.height <= bounds.y + bounds.height,
        ),
      );
      assert.ok(
        topControls.every(
          (control) => !regions.some((region) => contains(region, control)),
        ),
      );
    }
    await page.getByRole("button", { name: "Toggle tool sidebar" }).click();
    assert.equal(
      await page.getByRole("complementary", { name: "Tools" }).isVisible(),
      false,
    );
  });
});

test("the text diff marks the two source lines and jumps to a distant change", async () => {
  await withApp(async ({ page }) => {
    const group = page.locator("[data-workspace-group]").first();
    await page
      .locator(".sidebar")
      .getByRole("button", { name: "Text diff", exact: true })
      .click();
    const ahead = Array.from(
      { length: 150 },
      (_, index) => "Unchanged " + index,
    );
    await group
      .getByRole("textbox", { name: "Original input", exact: true })
      .fill([...ahead, "status: queued", "unchanged last line"].join("\n"));
    await group
      .getByRole("textbox", { name: "Changed input", exact: true })
      .fill([...ahead, "status: sent", "unchanged last line"].join("\n"));
    await group.locator(".run-button").click();
    await group
      .getByRole("button", { name: "First change", exact: true })
      .click();

    const original = group
      .locator(".input-pane .cm-diff-removed")
      .filter({ hasText: "status: queued" });
    const changed = group
      .locator(".output-pane .cm-diff-added")
      .filter({ hasText: "status: sent" });
    await original.waitFor();
    await changed.waitFor();
    assert.equal(await original.count(), 1);
    assert.equal(await changed.count(), 1);
    assert.notEqual(
      await original.evaluate(
        (element) => getComputedStyle(element).backgroundColor,
      ),
      await changed.evaluate(
        (element) => getComputedStyle(element).backgroundColor,
      ),
    );
    assert.equal(await group.locator(".diff-result pre").isVisible(), false);
    await group.getByRole("button", { name: "Patch", exact: true }).click();
    assert.match(
      await group.locator(".diff-result pre").innerText(),
      /\+status: sent/,
    );
    await group
      .getByRole("textbox", { name: "Changed input", exact: true })
      .fill("Replacement");
    await group.getByText("Modified", { exact: true }).waitFor();
    assert.match(await group.locator(".diff-result pre").innerText(), /\+status: sent/);
    assert.equal(await group.getByRole("button", { name: "First change", exact: true }).isEnabled(), false);
    assert.equal(await group.locator(".cm-diff-line").count(), 0);
  });
});

test("sidebar tool icons follow the tabs and docking previews show the landing zone", async () => {
  await withApp(async ({ page }) => {
    const groups = page.locator("[data-workspace-group]");
    const left = groups.first();
    const sidebar = page.locator(".sidebar");
    const icon = (element) =>
      element
        .locator("[data-tool-icon]")
        .first()
        .getAttribute("data-tool-icon");
    assert.notEqual(
      await icon(sidebar.getByRole("button", { name: "JSON", exact: true })),
      await icon(sidebar.getByRole("button", { name: "CSS", exact: true })),
    );
    await left.getByRole("button", { name: "New tab", exact: true }).click();
    await sidebar.getByRole("button", { name: "CSS", exact: true }).click();
    const cssTab = left.getByRole("tab", { name: "Tab 2", exact: true });
    assert.equal(
      await icon(cssTab),
      await icon(sidebar.getByRole("button", { name: "CSS", exact: true })),
    );

    async function beginDrag(tab) {
      const box = await tab.boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
    }
    const panel = await left.locator("[data-workspace-panel]").boundingBox();
    await beginDrag(cssTab);
    await page.mouse.move(
      panel.x + 0.96 * panel.width,
      panel.y + 0.4 * panel.height,
      { steps: 10 },
    );
    await page.locator(".workspace-drag-ghost").waitFor();
    await page
      .locator(".tab-drop-preview.drop-right")
      .getByText("Split right")
      .waitFor();
    await page.mouse.up();
    const right = groups.nth(1);
    await right.waitFor();
    assert.equal(await page.locator(".workspace-drag-ghost").count(), 0);
    assert.equal(
      await icon(right.getByRole("tab", { name: "Tab 2", exact: true })),
      await icon(sidebar.getByRole("button", { name: "CSS", exact: true })),
    );

    const leftPanel = await left
      .locator("[data-workspace-panel]")
      .boundingBox();
    await beginDrag(right.getByRole("tab", { name: "Tab 2", exact: true }));
    await page.mouse.move(
      leftPanel.x + 0.55 * leftPanel.width,
      leftPanel.y + 0.5 * leftPanel.height,
      { steps: 10 },
    );
    await page
      .locator(".tab-drop-preview.drop-center")
      .getByText("Move to group")
      .waitFor();
    await page.mouse.up();
    await right.waitFor({ state: "detached" });
    assert.equal(await left.getByRole("tab").count(), 2);
  });
});

test("Cmd+E lists unopened restored tabs, including tabs with the same file name", async () => {
  const tabs = ["active", "first-file", "second-file"].map((id) => ({
    id,
    name: id === "active" ? "Active tab" : "latest.json",
    toolId: "json",
    mode: "format",
    input: JSON.stringify({ id }),
    secondary: "",
    parameters: {},
  }));
  const group = { id: "group-1", tabIds: tabs.map((tab) => tab.id), activeId: "active" };
  const workspaceLayout = {
    tabs: tabs.map(({ id, name, toolId, mode }) => ({ id, name, toolId, mode })),
    groups: [group],
    activeId: group.activeId,
    activeGroupId: group.id,
    splitDirection: null,
    nextNumber: 4,
  };
  await withApp(async ({ page, bridge }) => {
    const input = page.getByRole("textbox", { name: "Input", exact: true });
    await input.filter({ hasText: "active" }).waitFor();
    await page.keyboard.press("Meta+e");
    const modal = page.getByRole("dialog", { name: "Recent tabs" });
    await modal.waitFor();
    assert.equal(await modal.getByRole("option").count(), 3);
    await modal.getByRole("combobox").fill("latest.json");
    const options = modal.getByRole("option");
    assert.equal(await options.count(), 2);
    const loaded = () => bridge.calls.filter(({ command }) => command === "workspace_load_tab")
      .map(({ args }) => args.id);
    assert.deepEqual(loaded(), ["active"]);
    await options.nth(1).click();
    await input.filter({ hasText: "second-file" }).waitFor();
    assert.deepEqual(loaded(), ["active", "second-file"]);
  }, { restoreWorkspace: true, workspaceLayout, workspaceTabs: tabs });
});

test("Cmd+E selects the previous tab by recent use and searches across split groups", async () => {
  await withApp(async ({ page }) => {
    const groups = page.locator("[data-workspace-group]");
    const left = groups.first();
    const tab = (name) => page.getByRole("tab", { name, exact: true });
    await left.getByRole("button", { name: "New tab", exact: true }).click();
    await left.getByRole("button", { name: "New tab", exact: true }).click();
    await tab("Tab 2").click();
    await tab("Tab 1").click();
    await page.keyboard.press("Meta+e");
    const modal = page.getByRole("dialog", { name: "Recent tabs" });
    await modal.waitFor();
    assert.match(
      await modal.getByRole("option", { selected: true }).innerText(),
      /Tab 2/,
    );
    const recentSearch = modal.getByRole("combobox");
    await recentSearch.press("ArrowDown");
    assert.match(await modal.getByRole("option", { selected: true }).innerText(), /Tab 3/);
    await recentSearch.press("ArrowUp");
    await recentSearch.press("Enter");
    await tab("Tab 2").and(page.locator(":focus")).waitFor();
    assert.equal(await tab("Tab 2").getAttribute("aria-selected"), "true");

    await drag(
      page,
      tab("Tab 3"),
      left.locator("[data-workspace-panel]"),
      0.96,
      0.4,
    );
    const right = groups.nth(1);
    await right.waitFor();
    await tab("Tab 1").click();
    await page.keyboard.press("Meta+e");
    const filter = modal.getByRole("combobox");
    await filter.fill("tab 3");
    assert.equal(await modal.getByRole("option").count(), 1);
    assert.match(await modal.getByRole("option").innerText(), /Group 2/);
    await filter.press("Escape");
    await tab("Tab 1").and(page.locator(":focus")).waitFor();
    await page.keyboard.press("Meta+e");
    await filter.fill("tab 3");
    await filter.press("Enter");
    await tab("Tab 3").and(page.locator(":focus")).waitFor();
    assert.equal(
      await right.evaluate((element) =>
        element.classList.contains("is-active"),
      ),
      true,
    );
  });
});

test("code runners follow Format and share their language icon across views", async () => {
  await withApp(async ({ page }) => {
    const sidebar = page.getByRole("complementary", { name: "Tools" });
    assert.deepEqual((await sidebar.locator(".group-name").allTextContents()).slice(0, 3),
      ["Format", "Run Code", "Convert"]);
    const runners = sidebar.locator(".tool-group").filter({
      has: page.getByText("Run Code", { exact: true }),
    });
    const php = runners.getByRole("button", { name: "PHP Runner", exact: true });
    const sidebarIcon = php.locator("img");
    await sidebarIcon.waitFor();
    const source = await sidebarIcon.getAttribute("src");
    assert.ok(await sidebarIcon.evaluate((img) => img.complete && img.naturalWidth > 0));
    await php.click();
    const tabIcon = page.getByRole("tab", { name: "Tab 1", exact: true })
      .locator('[data-tool-icon="php-runner"] img');
    const headingIcon = page.locator('.workbench-heading [data-tool-icon="php-runner"] img');
    assert.equal(await tabIcon.getAttribute("src"), source);
    assert.equal(await headingIcon.getAttribute("src"), source);
  });
});

test("language icons and conversion arrows share an aligned slot in rows and tabs", async () => {
  await withApp(async ({ page }) => {
    await page.setViewportSize({ width: 780, height: 640 });
    const toggleSidebar = page.getByRole("button", { name: "Toggle tool sidebar" });
    await toggleSidebar.click();
    const sidebar = page.getByRole("complementary", { name: "Tools" });
    const row = (name) => sidebar.getByRole("button", { name, exact: true });
    const tab = (name) => page.getByRole("tab", { name, exact: true });
    const layout = (item, label) =>
      item.evaluate((element, labelSelector) => {
        const origin = element.getBoundingClientRect().left;
        const icon = element.querySelector("[data-tool-icon]").getBoundingClientRect();
        const text = element.querySelector(labelSelector).getBoundingClientRect();
        return { iconLeft: icon.left - origin, iconWidth: icon.width, textLeft: text.left - origin };
      }, label);

    const json = row("JSON");
    const conversion = row("PHP to JSON");
    const jsonRowLayout = await layout(json, ":scope > span:last-child");
    assert.equal(jsonRowLayout.iconWidth, 20);
    for (const name of ["HTML", "Line sort & dedupe", "PHP to JSON", "JSON to PHP"]) {
      assert.deepEqual(await layout(row(name), ":scope > span:last-child"), jsonRowLayout);
    }

    assert.ok(await json.locator(".tool-format").evaluate((img) => img.complete && img.naturalWidth > 0));
    const sharedArrow = await conversion.locator(".tool-conversion-icon").innerHTML();
    for (const name of [
      "PHP to JSON", "JSON to PHP", "YAML to JSON", "JSON to YAML",
      "JSON to CSV", "CSV to JSON", "ASCII to Hex", "Hex to ASCII",
      "HTML to JSX", "SVG to CSS", "cURL to code", "JSON to code",
    ]) {
      const icon = row(name).locator("[data-tool-icon]");
      assert.equal(await icon.locator("img").count(), 0);
      assert.equal(await icon.locator("svg").count(), 1);
      assert.equal(await icon.locator(".tool-conversion-icon").innerHTML(), sharedArrow);
    }

    const original = tab("Tab 1");
    const originalLayout = await layout(original, ".workspace-tab-label");
    assert.equal(originalLayout.iconWidth, jsonRowLayout.iconWidth);
    assert.equal(await original.locator(".tool-format").getAttribute("src"), await json.locator(".tool-format").getAttribute("src"));
    await conversion.click();
    const forward = tab("PHP to JSON · Tab 1");
    assert.deepEqual(await layout(forward, ".workspace-tab-label"), originalLayout);
    assert.equal(await forward.locator(".tool-conversion-icon").innerHTML(), sharedArrow);

    await forward.dblclick();
    const edit = page.getByRole("textbox", { name: "Tab name" });
    await edit.fill("Example");
    await edit.press("Enter");
    await tab("PHP to JSON · Example").waitFor();
    await toggleSidebar.click();
    await row("JSON to PHP").click();
    await tab("JSON to PHP · Example").waitFor();

    await page.keyboard.press("Meta+e");
    const recent = page.getByRole("option").filter({ hasText: "JSON to PHP" });
    assert.equal(await recent.locator(".tool-conversion-icon").innerHTML(), sharedArrow);
  });
});

test("the sidebar links to GitHub alongside the version at the minimum width", async () => {
  await withApp(async ({ page, bridge, url }) => {
    const sidebar = page.getByRole("complementary", { name: "Tools" });
    const link = sidebar.getByRole("link", { name: "Star on GitHub", exact: true });
    const resize = page.getByRole("separator", { name: "Resize tool sidebar", exact: true });
    for (let step = 0; step < 7; step++) await resize.press("ArrowLeft");
    assert.equal(await resize.getAttribute("aria-valuenow"), "150");
    assert.equal(await link.getAttribute("href"), "https://github.com/eyedroot/byteunpack");
    await sidebar.getByText(`v${currentVersion}`, { exact: true }).waitFor();
    assert.ok(await link.evaluate((element) => {
      const footer = element.parentElement;
      return footer.scrollWidth <= footer.clientWidth;
    }));

    await link.press("Enter");
    assert.equal(bridge.calls.filter(({ command }) => command === "open_github_repository").length, 1);
    assert.equal(page.url(), `${url}/`);
  });
});

test("DNS is manual, repeats serially, and stops without losing results", async () => {
  await withApp(async ({ page, bridge }) => {
    await page.clock.install();
    const requests = () => bridge.calls.filter(({ command }) => command === "network_run");
    const button = (name) => page.getByRole("button", { name, exact: true });
    await button("DNS Lookup").click();
    await page.getByRole("checkbox", { name: "Auto run" }).check();
    await page.getByRole("textbox", { name: "Domain or IP address" }).fill("example.com");
    await page.clock.fastForward(1000);
    assert.equal(requests().length, 0);
    assert.ok(!bridge.calls.some(({ command, args }) => command === "run_tool" && args.tool === "dns-lookup"));
    bridge.networkRun = async () => ({ output: "192.0.2.1", elapsedMs: 12 });
    await page.keyboard.press("Meta+Enter");
    const results = page.getByRole("region", { name: "Results" });
    await results.getByText(/192\.0\.2\.1/).waitFor();
    const first = requests()[0].args;
    assert.equal(first.host, "example.com");
    assert.equal(first.record, "A");
    assert.equal(first.short, true);
    await page.clock.fastForward(60000);
    assert.equal(requests().length, 1);
    await button("Clear").click();
    await page.getByLabel("Short answers").uncheck();
    await page.getByLabel("Record type").selectOption("MX");
    await page.getByLabel("Repeat").selectOption("5");
    let finish;
    bridge.networkRun = () => new Promise((resolve) => { finish = resolve; });
    await page.locator(".run-button").click();
    await button("Stop").waitFor();
    await page.clock.fastForward(10000);
    assert.equal(requests().length, 2);
    assert.equal(requests()[1].args.record, "MX");
    assert.equal(requests()[1].args.short, false);
    finish({ output: "mail-one", elapsedMs: 10000 });
    await results.getByText(/mail-one/).waitFor();
    bridge.networkRun = async () => ({ output: "mail-two", elapsedMs: 30 });
    await page.clock.fastForward(5100);
    await results.getByText(/mail-two/).waitFor();
    await button("Stop").click();
    await page.clock.fastForward(15000);
    assert.equal(requests().length, 3);
    await button("Copy").click();
    assert.match(bridge.clipboard, /mail-two[\s\S]*mail-one/);
  });
});

test("network tools cancel on switch and run only the selected diagnostic", async () => {
  await withApp(async ({ page, bridge }) => {
    const button = (name) => page.getByRole("button", { name, exact: true });
    const input = page.getByRole("textbox", { name: "Domain or IP address" });
    let finish;
    bridge.networkRun = () => new Promise((resolve) => { finish = resolve; });
    let canceled;
    const cancelRequest = new Promise((resolve) => { canceled = resolve; });
    bridge.networkCancel = ({ requestId }) => {
      finish({ output: "late reply", elapsedMs: 10 });
      canceled(requestId);
    };
    await button("Ping").click();
    await input.fill("127.0.0.1");
    await input.press("Enter");
    await button("Stop").waitFor();
    await button("Traceroute").click();
    const first = bridge.calls.find(({ command }) => command === "network_run");
    assert.equal(first.args.tool, "ping");
    assert.equal(await cancelRequest, first.args.requestId);
    bridge.networkRun = async ({ tool }) => ({
      output: tool === "traceroute" ? "1 127.0.0.1" : "Download: 10.00 Mbps",
      elapsedMs: 250,
    });
    await input.fill("127.0.0.1");
    await page.locator(".run-button").click();
    await page.getByRole("table", { name: "Route hops" }).getByText("127.0.0.1", { exact: true }).waitFor();
    await button("Internet Speed").click();
    await page.getByText(/networkQuality/).waitFor();
    assert.equal(await input.count(), 0);
    await page.locator(".run-button").click();
    await page.getByText("10.00 Mbps", { exact: true }).waitFor();
    await button("Ping").click();
    assert.equal(await input.inputValue(), "127.0.0.1");
    assert.equal(await page.getByText(/late reply/).count(), 0);
    assert.deepEqual(bridge.calls.filter(({ command }) => command === "network_run")
      .map(({ args }) => args.tool), ["ping", "traceroute", "speed-test"]);
  });
});

test("Ping displays replies before completion and keeps them after Stop", async () => {
  await withApp(async ({ page, bridge }) => {
    const button = (name) => page.getByRole("button", { name, exact: true });
    await button("Ping").click();
    await page.getByLabel("Domain or IP address").fill("127.0.0.1");
    let complete;
    const pending = new Promise((resolve) => { complete = resolve; });
    bridge.networkRun = async (_, progress) => {
      await progress("icmp_seq=0");
      await pending;
      await progress("icmp_seq=0\nicmp_seq=1");
      return { output: "late summary", elapsedMs: 900 };
    };
    bridge.networkCancel = () => complete();
    await page.locator(".run-button").click();
    await button("Raw").click();
    const results = page.getByRole("region", { name: "Results" }).locator("pre");
    await results.filter({ hasText: "icmp_seq=0" }).waitFor();
    await button("Stop").click();
    await button("Copy").click();
    assert.equal(bridge.clipboard, "icmp_seq=0");
    assert.equal(await results.innerText(), "icmp_seq=0");
  });
});

test("Ping compares completed runs by host and clears saved history", async () => {
  await withApp(async ({ page, bridge }) => {
    const button = (name) => page.getByRole("button", { name, exact: true });
    await button("Ping").click();
    await page.getByLabel("Domain or IP address").fill("example.com");
    for (const ms of [10, 25]) {
      const output = `64 bytes from 192.0.2.1: icmp_seq=0 ttl=55 time=${ms} ms\nRequest timeout for icmp_seq 1\n50.0% packet loss`;
      bridge.networkRun = async () => ({ output, elapsedMs: 2000 });
      await page.locator(".run-button").click();
      await page.locator(".ping-run").first().getByText("Completed").waitFor();
      await page.locator(".ping-replies:visible").first().getByText(ms.toFixed(3) + " ms").waitFor();
    }
    assert.equal(await page.locator(".ping-run").count(), 2);
    await page.getByText("+15.000 ms").waitFor();
    await page.getByText("Timeout", { exact: true }).first().waitFor();
    await button("JSON").click();
    await button("Ping").click();
    assert.equal(await page.locator(".ping-run").count(), 2);
    await button("Clear").click();
    await page.getByText("No results yet").waitFor();
  });
});

test("Network compares matching results, restores history, and keeps raw data available", async () => {
  await withApp(async ({ page, bridge }) => {
    const button = (name) => page.getByRole("button", { name, exact: true });
    const run = async (output) => {
      bridge.networkRun = async () => ({ output, elapsedMs: 152 });
      const count = await page.locator(".network-history details").count();
      await page.locator(".run-button").click();
      await page.locator(".network-history details").nth(count).waitFor();
    };
    const host = page.getByLabel("Domain or IP address");
    await button("DNS Lookup").click();
    await host.fill("example.com");
    await run("192.0.2.1\n192.0.2.2");
    await host.fill("other.example");
    await run("192.0.2.4");
    await host.fill("example.com");
    await run("192.0.2.2\n192.0.2.3");
    const newest = page.locator(".network-history details").first();
    await newest.getByText("Added", { exact: true }).waitFor();
    await newest.getByText("Removed", { exact: true }).waitFor();
    assert.ok(!(await newest.innerText()).includes("192.0.2.4"));
    await button("Raw").click();
    assert.match(await page.locator(".network-results pre").innerText(), /192\.0\.2\.3[\s\S]*192\.0\.2\.4/);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("fixture-event", {
      detail: { event: "workspace-flush-request", payload: 81 },
    })));
    await page.waitForFunction(() => window.__lastWorkspaceFlush === 81);
    await page.reload();
    await newest.getByText("Removed", { exact: true }).waitFor();
    assert.equal(bridge.calls.filter(({ command }) => command === "network_run").length, 3);
    await button("Clear").click();
    await page.getByText("No results yet").waitFor();
    await button("Traceroute").click();
    await host.fill("example.com");
    await run("1 192.0.2.1 3 ms\n2 *");
    await run("1 192.0.2.1 5 ms\n2 192.0.2.2 10 ms");
    await newest.getByText("+2.000 ms").waitFor();
    await newest.getByText(/Previously/).waitFor();
    await button("Internet Speed").click();
    await run("Download: 12.00 Mbps\nIdle latency: 7.00 ms");
    await run("Download: 22.00 Mbps\nIdle latency: 5.00 ms");
    await newest.getByText("+10.00 Mbps", { exact: true }).waitFor();
    await newest.getByText("-2.00 ms", { exact: true }).waitFor();
    assert.equal(await newest.getByRole("listitem").count(), 4);
  }, { restoreWorkspace: true });
});

test("Hash checks, string counts and cron times supplement the original output", async () => {
  await withApp(async ({ page }) => {
    const run = async (tool, value) => {
      await page.getByRole("button", { name: tool, exact: true }).click();
      await page.getByRole("textbox", { name: "Input", exact: true }).fill(value);
      await page.locator(".run-button").click();
      await page.locator(".inspection-summary").waitFor();
    };
    await run("Hash", "abc");
    const digest = page.getByLabel("Compare expected digest");
    await digest.fill(" abcd ");
    await page.getByText("Digests do not match").waitFor();
    await digest.fill(" BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD ");
    await page.getByText("Digests match").waitFor();
    await page.getByRole("textbox", { name: "Input", exact: true }).fill("changed");
    await page.getByText("Run to compare").waitFor();
    await run("String inspector", "한글");
    assert.deepEqual(await page.locator(".inspection-metrics dd").allTextContents(), ["2","6","1","1"]);
    await run("Cron parser", "0 9 * * 1-5");
    assert.equal(await page.locator(".inspection-cron time").count(), 6);
    await page.locator(".output-pane .cm-content").filter({ hasText: "upcoming" }).waitFor();
  });
});

test("MCP settings control access, register individual agents, and copy a stdio configuration", async () => {
  await withApp(async ({ context, bridge, url }) => {
    bridge.mcp = {
      command: "/Applications/ByteUnpack.app/Contents/MacOS/byteunpack-desktop",
      enabled: false,
      clients: [
        { id: "codex", name: "Codex", path: ".codex/config.toml", installed: false },
        { id: "claude", name: "Claude Code", path: ".claude.json", installed: false },
        { id: "cursor", name: "Cursor", path: ".cursor/mcp.json", installed: false, error: "Conflicting entry" },
        { id: "gemini", name: "Gemini CLI", path: ".gemini/settings.json", installed: false },
      ],
    };
    const settings = await context.newPage();
    await settings.setViewportSize({ width: 720, height: 620 });
    await settings.goto(url + "/#settings");
    const button = (name) => settings.getByRole("button", { name, exact: true });
    await button("MCP Server").click();
    const toggle = settings.getByRole("checkbox", { name: /Enable MCP server/ });
    await toggle.click();
    await toggle.and(settings.locator(":checked")).waitFor();
    assert.equal(bridge.mcp.enabled, true);
    assert.equal(await button("Install Cursor").isDisabled(), true);
    for (const client of bridge.mcp.clients.filter((client) => !client.error)) {
      await button("Install " + client.name).click();
      await button("Remove " + client.name).waitFor();
      assert.equal(client.installed, true);
    }
    await button("Copy configuration").click();
    await button("Copied").waitFor();
    assert.deepEqual(JSON.parse(bridge.clipboard), {
      mcpServers: { byteunpack: { command: bridge.mcp.command, args: ["--mcp"] } },
    });
    await toggle.click();
    await toggle.and(settings.locator(":not(:checked)")).waitFor();
    assert.equal(bridge.mcp.enabled, false);
    await button("Remove Codex").click();
    await button("Install Codex").waitFor();
    assert.deepEqual(bridge.mcp.clients.filter((client) => client.installed).map((client) => client.id), ["claude", "gemini"]);
  });
});

test("Cmd+K focuses the selected tool in the active group and Escape restores focus", async () => {
  await withApp(async ({ page, bridge }) => {
    const search = page.getByRole("combobox", { name: "Search tools and commands" });
    const active = page.locator(".workspace-group.is-active");
    const editor = active.locator(".input-pane .cm-content");
    await page.locator(".search-trigger").focus();
    await page.keyboard.press("Meta+k");
    await search.fill("JSON");
    await search.press("Enter");
    await editor.and(page.locator(":focus")).waitFor();
    await page.keyboard.type("abc");
    assert.equal(await editor.innerText(), "abc");
    await page.keyboard.press("Meta+k");
    await search.press("Escape");
    await editor.and(page.locator(":focus")).waitFor();
    const ids = await page.locator("aside [data-tool-icon]").evaluateAll((icons) =>
      icons.map((icon) => icon.dataset.toolIcon));
    assert.equal(ids.length, 54);
    for (const id of ids) {
      await page.keyboard.press("Meta+k");
      const option = page.locator(`[role=option] [data-tool-icon="${id}"]`).locator("..");
      await option.click();
      const target = id === "speed-test" ? ".run-button" :
        ["dns-lookup", "ping", "traceroute"].includes(id) ? ".network-host input" : ".input-pane .cm-content";
      await active.locator(target + ":focus").waitFor();
    }
    assert.equal(bridge.calls.filter(({ command }) => command === "network_run").length, 0);
    await page.keyboard.press("Meta+k");
    await search.fill("DNS Lookup");
    await search.press("Enter");
    await page.keyboard.type("example.com");
    assert.equal(await active.locator(".network-host input").inputValue(), "example.com");
    await page.keyboard.press("Meta+k");
    await search.fill("DNS Lookup");
    await search.press("Enter");
    await active.locator(".network-host input:focus").waitFor();
    await page.keyboard.press("Meta+Backslash");
    const right = page.locator(".workspace-group").nth(1);
    await right.waitFor();
    await right.locator(".network-host input").click();
    await page.keyboard.press("Meta+k");
    await search.fill("SQL");
    await search.press("Enter");
    await page.keyboard.type("select 1");
    assert.equal(await right.locator(".input-pane .cm-content").innerText(), "select 1");
  });
});
