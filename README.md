# ByteUnpack

**English** · [한국어](docs/i18n/README.ko.md) · [日本語](docs/i18n/README.ja.md) · [简体中文](docs/i18n/README.zh-CN.md) · [繁體中文](docs/i18n/README.zh-TW.md) · [Español](docs/i18n/README.es.md) · [Français](docs/i18n/README.fr.md) · [Deutsch](docs/i18n/README.de.md) · [Português (Brasil)](docs/i18n/README.pt-BR.md)

Offline developer tools for macOS. Paste data to format it, inspect a token or URL, or convert it to another representation. The Tauri 2 desktop app and the CLI share a Rust core.

![ByteUnpack's JSON formatter with input and formatted output side by side](docs/screenshots/byteunpack-json.jpg)

| Features | Tools |
| --- | --- |
| Formatting and conversion | JSON format, minify and validate, Base64 text, ASCII ↔ Hex, URL parse and percent encoding |
| Inspection and comparison | JWT header and claims, Unix timestamps, unified text diffs |
| Generation | UUID v4, ULID, and hashes including SHA-256 and Keccak-256 |

## Desktop controls

- **⌘K** finds tools and commands. **⌘,** opens the Settings window.
- **⌘↵** runs the current tool. **⌘⇧V** pastes input, **⌘⇧C** copies output, and **⌘S** saves it.
- **⌘1** switches to a single pane, **⌘2** splits side by side, and **⌘3** stacks the panes. Drag the divider to resize the panes.
- **⌘T** opens a new tab. Double-click a tab name to rename it. **Compare tabs** lets you choose a tab's input or output on each side and show a text diff. Tab contents stay in the current app session.
- Settings includes theme, editor font and size, automatic execution, and GitHub Releases checks. Automatic checks can be disabled. Available updates open the Releases page.
- **⌘⇧[** and **⌘⇧]** switch between tabs. In **Settings → Keyboard shortcuts**, click a field and press a key combination to change it. Use **Clear** to unassign a shortcut or **Reset** to restore the defaults.

![ByteUnpack settings with theme, editor font, layout, and update controls](docs/screenshots/byteunpack-settings.jpg)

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

## Run locally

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

The catalog covers all 47 tools named in the DevUtils 1.17.0 demo. See the feature tracker for supported options and differences from DevUtils. These translations cover the README. The app interface is in English. [Feature tracker](docs/devutils-coverage.md)

## License

ByteUnpack is available under the MIT license. [MIT](LICENSE)
