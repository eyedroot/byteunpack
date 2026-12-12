# ByteUnpack

**English** · [한국어](docs/i18n/README.ko.md) · [日本語](docs/i18n/README.ja.md) · [简体中文](docs/i18n/README.zh-CN.md) · [繁體中文](docs/i18n/README.zh-TW.md) · [Español](docs/i18n/README.es.md) · [Français](docs/i18n/README.fr.md) · [Deutsch](docs/i18n/README.de.md) · [Português (Brasil)](docs/i18n/README.pt-BR.md)

ByteUnpack is an open-source macOS developer toolbox. Format JSON and SQL, decode Base64 and inspect JWTs, or run PHP, Rust, and Node.js snippets locally in the same app. Diagnose network issues on macOS or connect an AI agent to ByteUnpack’s local tools through MCP.

## Download for macOS

[Download ByteUnpack 0.1.12 for Apple Silicon](https://github.com/eyedroot/byteunpack/releases/download/v0.1.12/ByteUnpack-0.1.12-macOS-arm64.zip) · [Release notes and checksum](https://github.com/eyedroot/byteunpack/releases/tag/v0.1.12)

Requires macOS 14 or later. Extract `ByteUnpack.app` from the ZIP, move it to Applications, and open it. The app is signed with Developer ID Application and includes its Apple notarization ticket.

![ByteUnpack's JSON formatter with Star on GitHub at the bottom of the sidebar](docs/screenshots/byteunpack-main.png)

| Features | Tools |
| --- | --- |
| Formatting and conversion | JSON format, minify and validate, Base64 text, ASCII ↔ Hex, URL parse and percent encoding |
| Inspection and comparison | JWT header and claims, Unix timestamps, unified text diffs |
| Generation | UUID v4, ULID, and hashes including SHA-256 and Keccak-256 |
| Run Code | Local PHP, Rust, and Node.js runners with syntax highlighting and runnable samples |
| [Network](#network-diagnostics) | DNS Lookup, Ping, Traceroute, and Internet Speed with run history |
| [MCP server](#mcp-server) | Connect Codex, Claude Code, Cursor, Gemini CLI, or another stdio client |
| Quick Panel | Open a floating editor from the menu bar and detect common clipboard formats |

## Code runners

Open **Run Code** in the sidebar to edit and run a sample or paste your own snippet. PHP and Rust snippets execute locally using WebAssembly.

- **PHP Runner** includes PHP 8.6.0 and 8.5. PHP 8.4 through 7.4 are downloaded the first time you run them.
- **Rust Runner** compiles a single Rust file with `rustc`. Use **Stable** or pin an exact version for each tab. **Install & Run** downloads a missing toolchain into ByteUnpack's app data and then runs the snippet.
- **Node Runner** transforms single-file JavaScript, TypeScript, TSX, or JSX snippets and runs them with Node.js 22.13 or newer. If a compatible runtime is missing, **Install & Run** downloads Node.js 26.14.0 into ByteUnpack’s app data and runs the snippet. JSX snippets need an inline JSX factory or `React.createElement` in scope.

![Rust Runner running its syntax-highlighted sample with Stable Rust and showing Sum: 28 in the output pane](docs/screenshots/byteunpack-rust-runner.jpg)

## Network diagnostics

Choose a tool under **Network** and press **Run** (⌘↵). **History** keeps up to 30 runs per tab. Expand a run to compare it with the previous matching result, or switch to **Raw** to copy the original output.

- **DNS Lookup** — Enter a domain and select a record type. **Short answers** works like `dig +short`. Turn it off to see TTLs and the response status. To follow a DNS change, set **Repeat** to 5, 10, 30, or 60 seconds. Added and removed records are highlighted. Select **Stop** to finish.
- **Ping** — Watch replies arrive with timestamps, TTLs, and latency bars. Compare average round-trip time and packet loss across runs to the same host.
- **Traceroute** — Follow each hop to the destination. See where the route changed, which hops timed out, and how latency changed at matching hops.
- **Internet Speed** — Measure download and upload speeds, idle latency, and responsiveness using Apple’s `networkQuality`. The test transfers data in both directions. Each chart shows up to eight measurements.

The screenshots use sample network data. Select an image to view it at full size.

| DNS record changes | Ping replies and packet loss |
| --- | --- |
| [![DNS Lookup highlights an added and a removed A record](docs/screenshots/byteunpack-dns-lookup.png)](docs/screenshots/byteunpack-dns-lookup.png) | [![Ping shows four timed replies and a change in average latency](docs/screenshots/byteunpack-ping.png)](docs/screenshots/byteunpack-ping.png) |
| **Traceroute hop comparison** | **Internet speed trends** |
| [![Traceroute shows a changed second hop and an unresponsive third hop](docs/screenshots/byteunpack-traceroute.png)](docs/screenshots/byteunpack-traceroute.png) | [![Internet Speed compares throughput, latency, and responsiveness across four runs](docs/screenshots/byteunpack-speed-test.png)](docs/screenshots/byteunpack-speed-test.png) |

## MCP server

ByteUnpack exposes 47 local transformation tools through the Model Context Protocol (MCP). The server is off by default. Each agent starts its own `--mcp` process over standard input and output, so you can close the desktop window.

1. Move `ByteUnpack.app` to **Applications**. The agent configuration stores the executable’s absolute path.
2. Open **Settings → MCP Server** and turn on **Enable MCP server**.
3. Select **Install** next to **Codex**, **Claude Code**, **Cursor**, or **Gemini CLI**. For another stdio client, choose **Copy configuration** and merge the `byteunpack` entry into its MCP settings.
4. Restart the agent and check that `byteunpack` lists the `run_tool` tool.

![MCP Server settings with example registrations for Codex and Claude Code and install buttons for Cursor and Gemini CLI](docs/screenshots/byteunpack-mcp.png)

Try asking your agent to “Use ByteUnpack to minify `{ "ok" : true }`.” The expected result is `{"ok":true}`. The agent can call `run_tool` with these arguments.

```json
{"tool":"json","mode":"minify","input":"{ \"ok\" : true }"}
```

`tool` and `input` are required strings. Use `mode` to select an operation and `secondary` for a second input or a JSON string of tool-specific options. Each request and text result is limited to 1 MiB. Network diagnostics and code runners are available only in the desktop app.

Turn off **Enable MCP server** to block new connections and further calls from connected agents. Choose **Remove** to delete one agent’s registration.

## Desktop controls

- **⌘E** opens recent tabs, ordered by last use. Type a tab name or tool, or use the arrow keys and Return.
- **⌘K** finds tools and commands. **⌘,** opens the Settings window.
- **Settings → Appearance → Language** switches the interface between English, Korean, Japanese, Simplified Chinese, Traditional Chinese, and Arabic. English is the default.
- **Quick Panel** in the menu bar opens a floating editor with automatic format detection and a tool picker. On macOS, enable **Open Quick Panel with ⌘C twice** in **Settings → General**, grant Input Monitoring, then hold **⌘** and press **C** twice on selected text.
- **⌘↵** runs the current tool. **⌘⇧V** pastes input, **⌘⇧C** copies output, and **⌘S** saves it.
- **⌘1** switches to a single pane, **⌘2** splits side by side, and **⌘3** stacks the panes. Drag the divider to resize the panes.
- **⌘T** opens a new tab. Double-click a tab name to rename it. Drag a tab to the right or bottom edge of the workspace to split. The split opens each document’s input, with **Output** and **Both** controls in each group. Use **Compare tabs** in the toolbar to show a text diff. Open tabs and their contents are saved locally and restored at launch. The main window remembers its last size and maximized or full-screen state. To stop saving and restoring tabs, turn off **Restore tabs on launch** in **Settings → General**.
- Drop files into ByteUnpack or use Finder's **Open With** menu to open each file in a new tab with its matching tool. Use the editor's **Open file** button to load a file into the current tab and press **Run** to process it.
- **Settings → General** includes **Check for updates automatically** and **Check now**. On Apple Silicon, the update dialog downloads signed releases in-app and asks before installing and restarting. In-app updates start with 0.1.2. Use the ZIP download to upgrade from earlier versions.
- **⌘⇧[** and **⌘⇧]** switch between tabs. In **Settings → Keyboard shortcuts**, click a field and press a key combination to change it. Use **Clear** to unassign a shortcut or **Reset** to restore the defaults.

![ByteUnpack appearance settings with theme previews and editor font](docs/screenshots/byteunpack-settings.jpg)

## File associations

On macOS, use **Settings → File Associations** to see the current default app for supported file types and make ByteUnpack the default.

![ByteUnpack File Associations settings with the current default app and a Make Default button for each file type](docs/screenshots/byteunpack-file-associations.png)

## Themes

In Settings (⌘,), choose System, Light, or Dark. System follows macOS and remembers your light and dark presets separately.

### Light

| Paper | Glacier | Sand |
| --- | --- | --- |
| [![Paper](docs/screenshots/byteunpack-paper.jpg)](docs/screenshots/byteunpack-paper.jpg) | [![Glacier](docs/screenshots/byteunpack-glacier.jpg)](docs/screenshots/byteunpack-glacier.jpg) | [![Sand](docs/screenshots/byteunpack-sand.jpg)](docs/screenshots/byteunpack-sand.jpg) |

### Dark

| Graphite | Midnight | Forest |
| --- | --- | --- |
| [![Graphite](docs/screenshots/byteunpack-json.jpg)](docs/screenshots/byteunpack-json.jpg) | [![Midnight](docs/screenshots/byteunpack-midnight.jpg)](docs/screenshots/byteunpack-midnight.jpg) | [![Forest](docs/screenshots/byteunpack-forest.jpg)](docs/screenshots/byteunpack-forest.jpg) |

## Tab comparison

The example below compares the formatted JSON in the Before and After tabs. Each pane can show a different tab’s input or output. Use **Swap** to reverse the comparison and **Show diff** to see changed lines.

![Before and After tabs with their formatted JSON and a line diff](docs/screenshots/byteunpack-comparison.jpg)

## Keyboard shortcuts

Open **Settings → Keyboard shortcuts** with `⌘,`. Click a field and press the desired combination. **Click to set** marks an unassigned action. Press Escape to cancel recording, use **Clear** or Backspace to remove a binding, or choose **Reset** to restore all defaults. The panel flags conflicts before saving.

![Keyboard shortcuts settings with the Reset button](docs/screenshots/byteunpack-shortcuts.jpg)

| Area | Defaults |
| --- | --- |
| Application | Open ByteUnpack (global) `⌘⇧U` · Find tools and commands `⌘K` · Open settings `⌘,` |
| Tools | Run `⌘↵` · Open file `⌘O` · Save output `⌘S` · Paste input `⌘⇧V` · Copy output `⌘⇧C` |
| Tabs | New `⌘T` · Close `⌘W` · Previous `⌘⇧[` · Next `⌘⇧]` |
| Editor search | Find `⌘F` · Next match `⌘G` · Previous match `⌘⇧G` |
| Layout | Single pane `⌘1` · Side by side `⌘2` · Top and bottom `⌘3` |
| Editor text size | Increase `⌘=` · Decrease `⌘−` · Reset `⌘0` |

With the default tab bindings, `⌃⇧Tab` and `⌃Tab` also switch to the previous and next tabs.

![Tab navigation, editor search, and split layout shortcuts](docs/screenshots/byteunpack-shortcut-layout.jpg)

[Design system](docs/design-system.md)

## Run locally

The desktop app uses Tauri 2, React, and CodeMirror 6. It shares the Rust tool engine with the CLI.

For the desktop app, use an Apple Silicon Mac with macOS 14 or later, Xcode Command Line Tools, Rust, and Node.js 24 LTS. Run from the repository root.

```sh
npm ci
npm run tauri -- dev
```

Build and open a local app bundle.

```sh
npm run tauri -- build --bundles app
app="src-tauri/target/release/bundle/macos/ByteUnpack.app"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
open "$app"
```

For Windows, install the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) and run the commands below from a Windows developer environment. The platform configuration builds an NSIS installer. App shortcuts use **Ctrl** on Windows.

```powershell
npm ci
npm run tauri -- build
```

Use the same tools from your terminal.

```sh
printf 'abc' | cargo run --locked -q -p byteunpack-cli -- run base64 --mode encode
# YWJj
```

## How the encoders were checked

The four Base64 and Hex functions matched an independent Swift reference in 871 cases using Rust Anything 5.1.0. Install the pinned CLI at `.tools/bin/rust-anything` or set `RUST_ANYTHING_BIN` to its absolute path. The check requires Rust 1.97 or later and `swiftc`.

```sh
cargo test --workspace --locked
bash verification/check-encoding.sh
```

[Rust Anything 5.1.0](https://github.com/erkamyaman/rust-anything/releases/tag/v5.1.0)

## Project status

The catalog covers all 47 tools named in the DevUtils 1.17.0 demo. See the feature tracker for supported options and differences from DevUtils. [Feature tracker](docs/devutils-coverage.md)

If ByteUnpack is useful in your workflow, star the repository to save it for later.

## License

ByteUnpack is available under the MIT license. [MIT](LICENSE)
