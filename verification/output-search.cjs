const { test } = require("node:test");
const assert = require("node:assert/strict");
const { withApp } = require("./ui-harness.cjs");

async function expectHighlighted(pane, token) {
  const span = pane.locator(".cm-line span").filter({ hasText: token }).first();
  await span.waitFor();
  assert.ok(
    await span.evaluate((element) =>
      getComputedStyle(element).color !== getComputedStyle(element.closest(".cm-content")).color
    ),
    `Expected a syntax color for ${token}`,
  );
}

test("SQL highlights input, formatted output, and tab comparison", async () => {
  await withApp(async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.getByRole("button", { name: "SQL", exact: true }).click();
    const input = page.getByRole("textbox", { name: "Input", exact: true });
    const inputPane = page.locator(".input-pane");
    const outputPane = page.locator(".output-pane");
    const operations = page.getByRole("group", { name: "Operation" });
    const modes = ["Generic", "MySQL", "MariaDB", "PostgreSQL", "PL/SQL"];
    for (const [index, mode] of modes.entries()) {
      const number = 4200 + index;
      await operations.getByRole("button", { name: mode, exact: true }).click();
      await input.fill(`select ${number}, 'byteunpack' from events;`);
      await expectHighlighted(inputPane, /^select$/i);
      await page.locator(".run-button").click();
      await expectHighlighted(outputPane, new RegExp(`^${number}$`));
      await expectHighlighted(outputPane, /^select$/i);
      assert.match(await outputPane.locator(".cm-content").innerText(), /from/i);
    }
    await page.getByRole("button", { name: "New tab", exact: true }).click();
    await page.getByRole("button", { name: "Compare tabs", exact: true }).click();
    const comparison = page.getByRole("region", { name: "Compare tabs" });
    const left = comparison.locator(".comparison-pane").first();
    await expectHighlighted(left, /^select$/i);
    await left.getByLabel("Left content").selectOption("output");
    await expectHighlighted(left, /^4204$/);
    await page.emulateMedia({ colorScheme: "dark" });
    await expectHighlighted(left, /^select$/i);
  });
});

test("highlighting follows the input and output formats of a converter", async () => {
  await withApp(async ({ page }) => {
    await page.getByRole("button", { name: "JSON to code", exact: true }).click();
    const autoRun = page.getByRole("checkbox", { name: "Auto run" });
    await autoRun.uncheck();
    const input = page.getByRole("textbox", { name: "Input", exact: true });
    await input.fill('{"enabled":true}');
    await expectHighlighted(page.locator(".input-pane"), /^true$/);
    await page.locator(".run-button").click();
    const output = page.locator(".output-pane");
    await expectHighlighted(output, /^interface$/);
    await page.getByRole("button", { name: "Python", exact: true }).click();
    await expectHighlighted(output, /^interface$/);
    await page.locator(".run-button").click();
    await expectHighlighted(output, /^import$/);
  });
});

test("search the clicked read-only output without modifying its content", async () => {
  await withApp(async ({ page, bridge }) => {
    const input = page.getByRole("textbox", { name: "Input", exact: true });
    await input.fill('{"needle":"first","other":"needle"}');
    await page.locator(".run-button").click();
    await page.locator(".output-pane .cm-line").filter({ hasText: "needle" }).first().waitFor();
    const output = page.locator(".output-pane .cm-content");
    const before = await output.innerText();
    await output.click();
    await page.keyboard.press("Meta+f");
    const search = page.locator(".output-pane .cm-search");
    await search.waitFor();
    assert.equal(await page.locator(".input-pane .cm-search").count(), 0);
    const match = output.locator(".cm-searchMatch-selected");
    await search.locator('input[name="search"]').pressSequentially("needle");
    await page.keyboard.press("Meta+g");
    assert.equal(await match.innerText(), "needle");
    await page.keyboard.press("Meta+g");
    assert.match(await match.locator("..").innerText(), /other/);
    await page.keyboard.press("Meta+Shift+g");
    assert.match(await match.locator("..").innerText(), /first/);
    await page.keyboard.press("Escape");
    await output.click();
    await page.keyboard.type("bad");
    bridge.clipboard = "bad";
    await page.keyboard.press("Meta+v");
    assert.equal(await output.innerText(), before);
  });
});

test("find targets the selected output group and either comparison pane", async () => {
  await withApp(async ({ page }) => {
    const groups = page.locator("[data-workspace-group]");
    const left = groups.first();
    await left.getByRole("textbox", { name: "Input", exact: true }).fill('{"left":"needle"}');
    await left.locator(".run-button").click();
    await left.locator(".output-pane .cm-line").filter({ hasText: "needle" }).first().waitFor();
    await left.getByRole("button", { name: "New tab", exact: true }).click();
    await left.getByRole("textbox", { name: "Input", exact: true }).fill('{"right":"needle"}');
    await left.locator(".run-button").click();
    await left.locator(".output-pane .cm-line").filter({ hasText: "right" }).first().waitFor();
    await page.keyboard.press("Meta+Backslash");
    const right = groups.nth(1);
    await right.waitFor();
    await right.getByRole("group", { name: "Visible pane" }).getByRole("button", { name: "Output" }).click();
    await right.locator(".output-pane .cm-content").click();
    await page.keyboard.press("Meta+f");
    await right.locator(".output-pane .cm-search").waitFor();
    assert.equal(await left.locator(".cm-search").count(), 0);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Compare tabs", exact: true }).click();
    const comparison = page.getByRole("region", { name: "Compare tabs" });
    await comparison.waitFor();
    await comparison.locator(".comparison-pane").nth(1).locator(".cm-content").click();
    await page.keyboard.press("Meta+f");
    await comparison.locator(".comparison-pane").nth(1).locator(".cm-search").waitFor();
    assert.equal(await comparison.locator(".comparison-pane").nth(0).locator(".cm-search").count(), 0);
  });
});
