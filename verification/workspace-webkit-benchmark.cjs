const { performance } = require("node:perf_hooks");
const { withApp } = require("./ui-harness.cjs");

const count = 5;
const mib = 1024 * 1024;

function summarize(label, samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  console.log(`${label.padEnd(30)} p50 ${sorted[2].toFixed(1)} ms  max ${sorted[4].toFixed(1)} ms`);
}

async function scenario(sizeMiB) {
  const line = "2026-12-07T00:00:00Z INFO workspace benchmark example entry\n";
  const body = line.repeat(Math.floor((sizeMiB * mib - 10) / line.length));
  const metadata = ["first", "second"].map((id) => ({
    id, name: id, toolId: "lines", mode: "sort",
  }));
  const tabs = metadata.map((tab) => ({
    ...tab, input: `${tab.id} input\n${body}`, secondary: "",
    output: `${tab.id} output\n${body}`, parameters: {},
  }));
  const workspaceLayout = {
    groups: [{ id: "group-1", tabIds: ["first", "second"], activeId: "first" }],
    activeGroupId: "group-1", splitDirection: null, tabs: metadata,
    activeId: "first", nextNumber: 3,
  };
  const list = [], active = [], selection = [];
  await withApp(async ({ page, bridge }) => {
    const tab = (name) => page.getByRole("tab", { name, exact: true });
    const firstLine = (pane) => page.locator(`.${pane}-pane .cm-line`).first();
    for (let index = 0; index < count; index++) {
      bridge.workspaceLayout = workspaceLayout;
      const start = performance.now();
      await page.reload({ waitUntil: "commit" });
      await tab("first").waitFor({ timeout: 60_000 });
      list.push(performance.now() - start);
      await firstLine("input").getByText("first input", { exact: true }).waitFor({ timeout: 60_000 });
      await firstLine("output").getByText("first output", { exact: true }).waitFor({ timeout: 60_000 });
      active.push(performance.now() - start);

      const switched = performance.now();
      await tab("second").click();
      await firstLine("input").getByText("second input", { exact: true }).waitFor({ timeout: 60_000 });
      await firstLine("output").getByText("second output", { exact: true }).waitFor({ timeout: 60_000 });
      selection.push(performance.now() - switched);
      bridge.calls.length = 0;
    }
  }, { restoreWorkspace: true, workspaceLayout, workspaceTabs: tabs });
  console.log(`\n${sizeMiB} MiB input + ${sizeMiB} MiB output per tab`);
  summarize("Reload to tab list", list);
  summarize("Reload to active pane", active);
  summarize("Select to pane visible", selection);
}

(async () => {
  console.log("WebKit and CodeMirror, five warm reloads per size, simulated native IPC with multiline logs.");
  const sizes = process.argv.slice(2).map(Number);
  for (const size of sizes.length ? sizes : [1, 5, 30]) await scenario(size);
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
