const { test } = require("node:test");
const assert = require("node:assert/strict");
const { withApp } = require("./ui-harness.cjs");

test("PHP Runner executes real versioned WebAssembly and reuses installed runtimes offline", async () => {
  await withApp(async ({ page, bridge }) => {
    const selectTool = () => page.getByRole("button", { name: "PHP Runner", exact: true }).click();
    const version = page.getByRole("combobox", { name: "PHP version" });
    const input = page.getByRole("textbox", { name: "Input", exact: true });
    const output = page.locator(".output-pane .cm-content");
    const run = () => page.locator(".run-button").click();

    await selectTool();
    assert.equal(await version.inputValue(), "8.6.0");
    await page.getByRole("checkbox", { name: "Auto run" }).check();
    assert.match(await input.innerText(), /^<\?php[\s\S]*array_sum/);
    await page.waitForTimeout(400);
    assert.doesNotMatch(await output.innerText(), /Sum: 28/);
    await run();
    await output.filter({ hasText: "Sum: 28" }).waitFor({ timeout: 30_000 });
    await input.fill("<?php echo 'Automatic execution would be a regression';");
    await page.waitForTimeout(400);
    assert.doesNotMatch(await output.innerText(), /Automatic execution would be a regression/);
    for (const id of ["8.6.0", "8.5", "8.4", "8.3", "8.2", "8.1", "8.0", "7.4"]) {
      const alreadyDownloaded = bridge.phpRuntimeRequests.length;
      await version.selectOption(id);
      assert.equal(bridge.phpRuntimeRequests.length, alreadyDownloaded);
      const marker = `Runner ${id}`;
      await input.fill(`<?php echo '${marker} '; echo PHP_VERSION, ' ', array_sum([1, 2, 3]);`);
      assert.equal(bridge.phpRuntimeRequests.length, alreadyDownloaded);
      await run();
      const text = output.filter({ hasText: marker });
      await text.waitFor({ timeout: 30_000 });
      const result = await text.innerText();
      const actualVersion = result.trim().split(/\s+/)[2];
      if (id === "8.6.0") assert.equal(actualVersion, "8.6.0");
      else assert.ok(actualVersion.startsWith(id + "."), result);
      assert.match(result, / 6\s*$/);
      assert.equal(bridge.phpRuntimeRequests.length, alreadyDownloaded +
        (id === "8.6.0" || id === "8.5" ? 0 : 1));
    }

    const downloaded = bridge.phpRuntimeRequests.length;
    bridge.offlinePhpRuntimes = true;
    await page.reload();
    await selectTool();
    await version.selectOption("7.4");
    await input.fill("echo 'Offline ', PHP_VERSION;");
    await run();
    await output.filter({ hasText: /^Offline 7\.4\./ }).waitFor({ timeout: 30_000 });
    assert.equal(bridge.phpRuntimeRequests.length, downloaded);

    await version.selectOption("8.5");
    await input.fill("echo '<?php';");
    await run();
    await output.filter({ hasText: "<?php" }).waitFor();
    await input.fill("<?php echo ;");
    await run();
    await page.getByRole("alert").filter({ hasText: /syntax|parse|unexpected/i }).waitFor();
    await input.fill("<?php while (true) {}");
    await run();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.getByRole("button", { name: "Run", exact: false }).first().waitFor();
    await input.fill("echo 'Still responsive';");
    await run();
    await output.filter({ hasText: "Still responsive" }).waitFor();
  }, { phpRuntimeFixtures: true });
});

test("PHP Runner marks parse errors on the original line and distinguishes callable names", async () => {
  await withApp(async ({ page }) => {
    await page.getByRole("button", { name: "PHP Runner", exact: true }).click();
    const input = page.getByRole("textbox", { name: "Input", exact: true });
    const run = page.locator(".run-button");
    const mark = page.locator(".input-pane .cm-lintRange-error");
    const marker = page.locator(".input-pane .cm-lint-marker-error");
    const footer = page.getByRole("alert");
    const code = [
      "class Scores { public function items(): array { return [3, 5, 8, 12]; } }",
      "function total(array $items): int { return array_sum($items); }",
      "$scores = (new Scores())->items();",
      "if (!empty($scores)) {",
      "    echo total($scores)",
      "}",
    ].join("\n");

    await input.fill("<?php\n" + code);
    await run.click();
    await marker.waitFor();
    assert.equal((await mark.textContent()).trim(), "}");
    assert.ok(await mark.evaluate((node) => node.closest(".cm-line") === node.closest(".cm-content").children[6]));
    assert.doesNotMatch(await footer.textContent(), /<br|<b>|&quot;/);
    await marker.hover();
    await page.locator(".cm-tooltip").filter({ hasText: /expecting/ }).waitFor();

    const colors = await input.evaluate((editor) => {
      const tokenColor = (token, index) => {
        const spans = Array.from(editor.children[index].querySelectorAll("span"));
        const span = spans.find((node) => node.textContent === token);
        return span ? getComputedStyle(span).color : null;
      };
      return [tokenColor("array_sum", 2), tokenColor("items", 3)];
    });
    assert.ok(colors.every(Boolean));
    assert.notEqual(colors[0], colors[1]);

    await input.fill(code);
    await marker.waitFor({ state: "hidden" });
    await run.click();
    await marker.waitFor();
    assert.ok(await mark.evaluate((node) => node.closest(".cm-line") === node.closest(".cm-content").children[5]));

    await input.fill(code.replace("echo total($scores)", "echo total($scores);"));
    await marker.waitFor({ state: "hidden" });
    await run.click();
    await page.locator(".output-pane .cm-content").filter({ hasText: "28" }).waitFor();
    assert.equal(await marker.count(), 0);
  }, { phpRuntimeFixtures: true });
});
