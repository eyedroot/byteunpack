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

async function withApp(test, { restoreWorkspace = false, workspaceLayout = null, workspaceTabs = [] } = {}) {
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
    });
    context.setDefaultTimeout(5000);
    const bridge = {
      clipboard: "",
      calls: [],
      saves: [],
      workspaceLayout,
      workspaceTabs: new Map(workspaceTabs.map((tab) => [tab.id, tab])),
      update: { current: currentVersion, latest: null, updateAvailable: false },
    };
    const pageErrors = [];
    context.on("page", (page) =>
      page.on("pageerror", (error) => pageErrors.push(error.message)),
    );
    await context.route("**/*", async (route) => {
      const resource = new URL(route.request().url());
      if (resource.origin !== url) return route.abort();
      const file =
        resource.pathname === "/" ? "index.html" : resource.pathname.slice(1);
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
        bridge.calls.push({ command, args });
        switch (command) {
          case "run_tool":
            return runTool(args);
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
          case "download_update": {
            const callbackId = Number(args.onProgress.replace("__CHANNEL__:", ""));
            let index = 0;
            const send = (payload) => page.evaluate((detail) => {
              window.dispatchEvent(new CustomEvent("fixture-channel", { detail }));
            }, { callbackId, ...payload });
            try {
              return await bridge.downloadUpdate(args, (progress) =>
                send({ message: progress, index: index++ })
              );
            } finally {
              await send({ end: true, index });
            }
          }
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
    await context.addInitScript((restoreWorkspace) => {
      if (location.origin !== "http://byteunpack.test") return;
      if (!localStorage.getItem("byteunpack-preferences")) {
        localStorage.setItem(
          "byteunpack-preferences",
          JSON.stringify({ autoRun: false, autoUpdate: false, restoreWorkspace }),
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
            const result = await window.desktopInvoke(cmd, cmd === "download_update" ? {
              ...args,
              onProgress: args.onProgress.toJSON(),
            } : args);
            if (cmd === "workspace_flush_complete") window.__lastWorkspaceFlush = args.requestId;
            return result;
          } catch (error) {
            throw error.message;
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
    }, restoreWorkspace);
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
