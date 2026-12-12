const { webkit } = require("playwright");
const { execFile } = require("node:child_process");
const { readFile, readdir } = require("node:fs/promises");
const path = require("node:path");
const { version: currentVersion } = require("../package.json");

const root = path.resolve(__dirname, "..");
const url = "http://byteunpack.test";
function runTool({ tool, input, options }) {
  const args = ["run", tool];
  for (const field of ["mode", "secondary"]) {
    if (options[field] != null) args.push("--" + field + "=" + options[field]);
  }
  return new Promise((resolve, reject) => {
    const child = execFile(
      path.join(root, "target/debug/byteunpack"),
      args,
      { timeout: 20000, maxBuffer: 64 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) reject(new Error(stderr.trim() || error.message));
        else resolve(stdout);
      },
    );
    child.stdin.on("error", (error) => {
      if (error.code !== "EPIPE") reject(error);
    });
    child.stdin.end(input);
  });
}

async function withApp(test, {
  restoreWorkspace = false,
  workspaceLayout = null,
  workspaceTabs = [],
  workspaceFiles = [],
  phpRuntimeFixtures = false,
  locale = "en-US",
  language,
} = {}) {
  const dist = path.join(root, "dist");
  const files = [
    "index.html",
    "update-icon.png",
    ...(await readdir(path.join(dist, "assets"))).map(
      (name) => "assets/" + name,
    ),
  ];
  const resources = new Map(
    await Promise.all(
      files.map(async (file) => [file, await readFile(path.join(dist, file))]),
    ),
  );
  const browser = await webkit.launch();
  try {
    const context = await browser.newContext({
      viewport: { width: 1350, height: 850 },
      locale,
    });
    context.setDefaultTimeout(5000);
    const bridge = {
      clipboard: "",
      calls: [],
      saves: [],
      workspaceLayout,
      workspaceTabs: new Map(workspaceTabs.map((tab) => [tab.id, tab])),
      workspaceFiles: [...workspaceFiles],
      update: { current: currentVersion, latest: null, updateAvailable: false },
      quickPanelInput: null,
      quickPanelShortcut: { supported: true, enabled: false, permitted: false, listening: false },
      quickPanelAppearance: { transparent: false, transparencySupported: true },
      phpRuntimeRequests: [],
      offlinePhpRuntimes: false,
    };
    const pageErrors = [];
    context.on("page", (page) =>
      page.on("pageerror", (error) => pageErrors.push(error.message)),
    );
    await context.route("**/*", async (route) => {
      const resource = new URL(route.request().url());
      if (phpRuntimeFixtures && resource.origin === "https://cdn.jsdelivr.net") {
        const match = /^\/npm\/(@php-wasm\/web-\d-\d)@3\.1\.68\/(asyncify\/\d+_\d+_\d+\/php_\d_\d\.wasm)$/.exec(resource.pathname);
        if (!match) return route.abort();
        bridge.phpRuntimeRequests.push(resource.href);
        if (bridge.offlinePhpRuntimes) return route.abort();
        return route.fulfill({
          path: path.join(root, "node_modules", match[1], match[2]),
          contentType: "application/wasm",
          headers: { "Access-Control-Allow-Origin": "*" },
        });
      }
      if (resource.origin !== url) return route.abort();
      const file =
        resource.pathname === "/" ? "index.html" : resource.pathname.slice(1);
      if (phpRuntimeFixtures && /^php-runtimes\/(?:manifest\.json|[\d.]+\/(?:loader\.mjs|[\d_]+\/php_[\d_]+\.wasm))$/.test(file)) {
        const contentType = {
          ".json": "application/json",
          ".mjs": "application/javascript",
          ".wasm": "application/wasm",
        }[path.extname(file)];
        return route.fulfill({ path: path.join(dist, file), contentType });
      }
      if (!resources.has(file)) return route.abort();
      const mime = {
        ".html": "text/html",
        ".js": "application/javascript",
        ".css": "text/css",
        ".png": "image/png",
      };
      await route.fulfill({
        body: resources.get(file),
        contentType: mime[path.extname(file)],
      });
    });
    await context.exposeBinding(
      "desktopInvoke",
      async ({ page }, command, args = {}) => {
        async function sendProgress(run) {
          const callbackId = Number(args.onProgress.replace("__CHANNEL__:", ""));
          let index = 0;
          const send = (payload) => page.evaluate((detail) => {
            window.dispatchEvent(new CustomEvent("fixture-channel", { detail }));
          }, { callbackId, ...payload });
          try {
            return await run(args, (progress) =>
              send({ message: progress, index: index++ })
            );
          } finally {
            await send({ end: true, index });
          }
        }
        bridge.calls.push({ command, args });
        switch (command) {
          case "run_tool":
            return runTool(args);
          case "set_native_language":
            return;
          case "take_workspace_files":
            return bridge.workspaceFiles.splice(0, 4);
          case "mcp_status":
            return bridge.mcp;
          case "set_mcp_enabled":
            bridge.mcp.enabled = args.enabled;
            return bridge.mcp;
          case "set_mcp_installed": {
            const client = bridge.mcp.clients.find((item) => item.id === args.id);
            if (!client || client.error) throw new Error("Invalid agent");
            client.installed = args.installed;
            return bridge.mcp;
          }
          case "network_run":
            if (!bridge.networkRun) throw new Error("Network fixture is not configured");
            if (!args.onProgress) return bridge.networkRun(args);
            return sendProgress(bridge.networkRun);
          case "network_cancel":
            return bridge.networkCancel?.(args);
          case "node_runner_status":
            return bridge.nodeRunnerStatus?.() ?? { version: "26.14.0", installVersion: "26.14.0" };
          case "node_runner_run":
            if (!bridge.nodeRunnerRun) throw new Error("Node execution fixture is not configured");
            return bridge.nodeRunnerRun(args);
          case "rust_runner_status":
            if (!bridge.rustRunnerStatus) throw new Error("Rust status fixture is not configured");
            return bridge.rustRunnerStatus(args);
          case "rust_runner_compile":
            if (!bridge.rustRunnerCompile) throw new Error("Rust compiler fixture is not configured");
            return bridge.rustRunnerCompile(args);
          case "rust_runner_cancel":
            return bridge.rustRunnerCancel?.(args);
          case "plugin:clipboard-manager|read_text":
            return bridge.readClipboard
              ? bridge.readClipboard()
              : bridge.clipboard;
          case "plugin:clipboard-manager|write_text":
            bridge.clipboard = args.text;
            return;
          case "save_output":
            bridge.saves.push(args);
            return true;
          case "open_settings": {
            const settings =
              context.pages().find((p) => p.url().endsWith("#settings")) ??
              (await context.newPage());
            if (!settings.url().endsWith("#settings"))
              await settings.goto(url + "/#settings");
            await settings.bringToFront();
            return;
          }
          case "open_quick_panel": {
            const panel = context.pages().find((p) => p.url().endsWith("#quick-panel"))
              ?? await context.newPage();
            if (!panel.url().endsWith("#quick-panel")) await panel.goto(url + "/#quick-panel");
            return;
          }
          case "take_quick_panel_input": {
            const input = bridge.quickPanelInput;
            bridge.quickPanelInput = null;
            return input;
          }
          case "hide_quick_panel":
            return;
          case "open_input_monitoring_settings":
            return;
          case "open_github_repository":
            return;
          case "list_default_file_apps":
            return bridge.listDefaultFileApps?.() ?? [];
          case "set_default_file_app":
            return bridge.setDefaultFileApp?.(args);
          case "quick_panel_shortcut_status":
            return bridge.quickPanelShortcut;
          case "quick_panel_appearance":
            return bridge.quickPanelAppearance;
          case "set_quick_panel_transparency":
            if (bridge.setQuickPanelTransparency) await bridge.setQuickPanelTransparency(args.enabled);
            bridge.quickPanelAppearance.transparent = args.enabled;
            return bridge.quickPanelAppearance;
          case "set_quick_panel_shortcut":
            bridge.quickPanelShortcut.enabled = args.enabled;
            bridge.quickPanelShortcut.listening = args.enabled && bridge.quickPanelShortcut.permitted;
            return bridge.quickPanelShortcut;
          case "set_drag_regions":
            return;
          case "set_activation_shortcut":
            return;
          case "workspace_load_layout":
            return bridge.workspaceLayout;
          case "workspace_load_tab": {
            if (bridge.readWorkspaceTab) return bridge.readWorkspaceTab(args.id);
            const tab = bridge.workspaceTabs.get(args.id);
            const metadata = bridge.workspaceLayout?.tabs.find(({ id }) => id === args.id);
            return tab && metadata ? { ...tab, ...metadata } : null;
          }
          case "workspace_save": {
            const { layout, tabs } = args.request;
            if (bridge.saveWorkspace) await bridge.saveWorkspace(args.request);
            if (layout) {
              bridge.workspaceLayout = layout;
              const ids = new Set(layout.tabs.map((tab) => tab.id));
              for (const id of bridge.workspaceTabs.keys()) {
                if (!ids.has(id)) bridge.workspaceTabs.delete(id);
              }
            }
            for (const tab of tabs) bridge.workspaceTabs.set(tab.id, tab);
            return;
          }
          case "workspace_persistence_ready":
          case "workspace_flush_complete":
            return;
          case "installed_font_families":
            return ["Menlo", "Monaco"];
          case "installed_font_data":
            return null;
          case "check_for_updates":
            if (bridge.update instanceof Error) throw bridge.update;
            return bridge.update;
          case "open_releases":
          case "show_main_window":
            return;
          case "download_update":
            return sendProgress(bridge.downloadUpdate);
          case "cancel_update":
            return bridge.cancelUpdate?.(args);
          case "install_update":
            return bridge.installUpdate?.(args);
          case "plugin:event|listen":
            return args.handler;
          case "plugin:event|unlisten":
            return;
          case "plugin:event|emit":
            await Promise.all(
              context
                .pages()
                .filter((p) => !p.isClosed())
                .map((p) =>
                  p.evaluate(
                    (args) =>
                      window.dispatchEvent(
                        new CustomEvent("fixture-event", { detail: args }),
                      ),
                    args,
                  ),
                ),
            );
            return;
          default:
            throw new Error("Unexpected native command: " + command);
        }
      },
    );
    await context.addInitScript(({ restoreWorkspace, language }) => {
      if (location.origin !== "http://byteunpack.test") return;
      if (!localStorage.getItem("byteunpack-preferences")) {
        localStorage.setItem(
          "byteunpack-preferences",
          JSON.stringify({ autoRun: false, autoUpdate: false, restoreWorkspace, language }),
        );
      }
      const callbacks = new Map(),
        listeners = new Map();
      let nextId = 0;
      window.__TAURI_INTERNALS__ = {
        transformCallback(fn) {
          callbacks.set(++nextId, fn);
          return nextId;
        },
        unregisterCallback(id) {
          callbacks.delete(id);
        },
        async invoke(cmd, args = {}) {
          if (cmd === "plugin:event|listen")
            listeners.set(args.handler, args.event);
          if (cmd === "plugin:event|unlisten") listeners.delete(args.eventId);
          try {
            const result = await window.desktopInvoke(cmd, args.onProgress ? {
              ...args,
              onProgress: args.onProgress.toJSON(),
            } : args);
            if (cmd === "workspace_flush_complete") window.__lastWorkspaceFlush = args.requestId;
            return result;
          } catch (error) {
            throw error instanceof Error ? error.message : error;
          }
        },
      };
      window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
        unregisterListener(event, id) {
          listeners.delete(id);
        },
      };
      window.addEventListener("fixture-event", ({ detail }) => {
        for (const [id, name] of listeners) {
          if (name === detail.event)
            callbacks.get(id)?.({ event: name, id, payload: detail.payload });
        }
      });
      window.addEventListener("fixture-channel", ({ detail }) =>
        callbacks.get(detail.callbackId)?.(detail)
      );
    }, { restoreWorkspace, language });
    const page = await context.newPage();
    await page.goto(url);
    await page.getByRole("tab").first().waitFor();
    await test({ page, context, url, bridge });
    if (pageErrors.length)
      throw Error("WebKit page errors: " + pageErrors.join("\n"));
  } finally {
    await browser.close();
  }
}

module.exports = { withApp };
