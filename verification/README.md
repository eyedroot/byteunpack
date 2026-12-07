# Testing ByteUnpack

Run the full software test suite from the repository root on a development Mac. Install the project’s Node and Rust dependencies, Playwright WebKit, Python 3 with `requests`, system curl, Go, and a JDK with `javac`. The generated Rust client checks use Cargo’s local cache after the workspace and Tauri tests have built.

```sh
npm ci
npx playwright install webkit
npm run test:cycle
```

| Check | What it exercises |
| --- | --- |
| `npm test` | Preferences, shortcuts, tab state, layout and tool option serialization. |
| `cargo test --locked --workspace` | Rust transformations and CLI, including expected values and errors from `all-tool-cases.json`. |
| `cargo test --locked --manifest-path src-tauri/Cargo.toml --lib` | Tauri command dispatch with the test runtime, native helpers and save encoding. |
| `npm run test:ui` | Production frontend in an isolated Playwright WebKit context. Each fixture selects a sidebar tool, sets its operation and options, pastes input, runs it, and checks the rendered result or error. The bridge routes transformations to the compiled Rust CLI. Clipboard, native dialogs, fonts and updates have controlled test substitutes. The suite also exercises cross-tool and cross-window workflows. |
| `python3 verification/generated-code.py` | Executes generated HTTP clients against a loopback server, checks requests and redirects, type-checks generated TypeScript and runs generated Python and Rust values. Requires the built CLI. |
| `swift verification/native-font.swift Georgia` | Loads an installed font in a macOS WKWebView and compares its glyph metrics with the fallback font. An installed family name can be supplied as the argument. |

For a packaged macOS check, run `verification/native-desktop.sh` separately on an unlocked Mac with Accessibility access for the test runner. The script builds a QA bundle with a separate identifier, opens a temporary JSON file through the system dialog, runs the tool, saves the output, compares the saved file, and exercises the settings window and live GitHub release check. The accessibility checker is in `verification/native-desktop.swift` and uses the English macOS control labels. This flow needs a working network for the live update check.

When adding a tool or operation, add a successful example with an independent expected result to `all-tool-cases.json`. The WebKit suite compares the fixture coverage with the frontend catalog and fails if a mode lacks a successful example. Include malformed inputs and non-default options when they change the outcome. Real GitHub release availability and host permissions are environment-dependent.

On an unlocked Mac, open the current app and run `swift verification/titlebar.swift` with Accessibility access. It verifies the center of all three native window buttons against the sidebar toggle in the web toolbar, in points.

Run `swift verification/window-drag.swift` on an unlocked Mac with Accessibility access to check the real window movement. The check drags the newest ByteUnpack window and returns it to its starting position. Pass the bundle identifier as the first argument to use an isolated QA app.

## macOS update assets

Include the notarized and stapled app in both the installation ZIP and the updater tarball. Create the tarball with a single top-level `ByteUnpack.app` directory. Sign the tarball with the existing updater key and the same version declared in the release manifest:

```sh
npm run tauri -- signer sign --app-version "$version" "$updater_archive"
```

Provide the private key via `TAURI_SIGNING_PRIVATE_KEY_PATH` and its password via `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. The configured public key must match. Upload the tarball, its `.sig` file, and `latest.json` alongside the ZIP and checksum. The manifest uses the release version and a `darwin-aarch64` entry with the tarball URL and the contents of the signature file. Attach all assets to the draft before marking the release latest.

## Workspace restore performance

Run the SQLite benchmark in an optimized build and the editor benchmark in WebKit:

```sh
cargo run --release --locked --manifest-path src-tauri/Cargo.toml --example workspace_benchmark
npm run build
node verification/workspace-webkit-benchmark.cjs
```

The SQLite benchmark uses temporary databases and four tabs per scenario. It measures metadata reads, one-tab reads and writes, and a full-workspace JSON baseline with a warm OS cache. The JSON file writes omit filesystem sync. The WebKit benchmark measures the time until the tab list and the first lines of the input and output editors are visible, using a simulated Tauri bridge and multiline log text. It accepts a list of sizes in MiB as optional arguments.

The [workspace schema](../src-tauri/src/workspace_schema.sql) stores the tab list, split groups and group membership separately from tab contents. The application saves a changed layout and changed bodies in one transaction. The workspace database is local and its text is stored unencrypted. JWT HMAC secret fields are excluded. Turning off tab restoration stops automatic saves and future restoration and retains the existing database.
