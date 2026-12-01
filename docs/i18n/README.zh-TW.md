# ByteUnpack

[English](../../README.md) · [한국어](README.ko.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md) · **繁體中文** · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md) · [Português (Brasil)](README.pt-BR.md)

適用於 macOS 的離線開發工具。貼上資料即可整理格式、查看權杖和 URL，或將資料轉成其他格式。Tauri 2 桌面應用程式和 CLI 共用同一套 Rust 核心。

![ByteUnpack 並排顯示 JSON 輸入和格式化結果](../screenshots/byteunpack-json.jpg)

![ByteUnpack 設定視窗，提供主題、編輯器字型、版面配置及更新檢查選項](../screenshots/byteunpack-settings.jpg)

## 主題

在設定（⌘,）中可選擇 System、Light 或 Dark。System 會跟隨 macOS，並分別記住淺色和深色主題。

### 淺色

| Paper | Glacier | Sand |
| --- | --- | --- |
| [![Paper](../screenshots/byteunpack-paper.jpg)](../screenshots/byteunpack-paper.jpg) | [![Glacier](../screenshots/byteunpack-glacier.jpg)](../screenshots/byteunpack-glacier.jpg) | [![Sand](../screenshots/byteunpack-sand.jpg)](../screenshots/byteunpack-sand.jpg) |

### 深色

| Graphite | Midnight | Forest |
| --- | --- | --- |
| [![Graphite](../screenshots/byteunpack-json.jpg)](../screenshots/byteunpack-json.jpg) | [![Midnight](../screenshots/byteunpack-midnight.jpg)](../screenshots/byteunpack-midnight.jpg) | [![Forest](../screenshots/byteunpack-forest.jpg)](../screenshots/byteunpack-forest.jpg) |

## 分頁比對

按 `⌘T` 新增分頁，連按兩下分頁名稱即可重新命名。在 **Compare tabs** 中，兩側可分別選擇分頁及其輸入或輸出。按 **Swap** 可交換順序，按 **Show diff** 可查看變更的行。分頁內容會在應用程式執行期間保留。

![並排顯示 Before 和 After 分頁的格式化 JSON 與文字差異](../screenshots/byteunpack-comparison.jpg)

## 鍵盤快速鍵

按 `⌘,` 開啟設定，再選擇 **Keyboard shortcuts**。點選欄位後按下想要的組合鍵。未指派的動作會顯示 **Click to set**。按 Escape 取消錄製，按 **Clear** 或 Backspace 清除指派，按 **Reset** 恢復所有預設值。若有衝突，儲存前會顯示提示。

![包含 Reset 按鈕的鍵盤快速鍵設定](../screenshots/byteunpack-shortcuts.jpg)

| 類別 | 預設快速鍵 |
| --- | --- |
| 應用程式 | 開啟 ByteUnpack（全域） `⌘⇧U` · 搜尋工具與命令 `⌘K` · 開啟設定 `⌘,` |
| 工具 | 執行 `⌘↵` · 開啟檔案 `⌘O` · 儲存輸出 `⌘S` · 貼上輸入 `⌘⇧V` · 複製輸出 `⌘⇧C` |
| 分頁 | 新增 `⌘T` · 關閉目前分頁 `⌘W` · 上一個 `⌘⇧[` · 下一個 `⌘⇧]` |
| 編輯器搜尋 | 搜尋 `⌘F` · 下一個符合項目 `⌘G` · 上一個符合項目 `⌘⇧G` |
| 版面配置 | 單一窗格 `⌘1` · 左右分割 `⌘2` · 上下分割 `⌘3` |
| 編輯器字級 | 放大 `⌘=` · 縮小 `⌘−` · 恢復預設 `⌘0` |

使用預設分頁快速鍵時，也可以用 `⌃⇧Tab` 和 `⌃Tab` 切換至上一個和下一個分頁。

![分頁切換、編輯器搜尋與分割畫面的快速鍵](../screenshots/byteunpack-shortcut-layout.jpg)

| 功能 | 工具 |
| --- | --- |
| 格式化與轉換 | JSON 格式化、壓縮及驗證，Base64 文字，ASCII ↔ Hex，URL 剖析及百分比編碼 |
| 檢視與比對 | JWT 標頭與宣告、Unix 時間戳記、文字差異 |
| 產生 | UUID v4、ULID，以及 SHA-256、Keccak-256 等雜湊值 |

## 在本機執行

桌面應用程式需要執行 macOS 14 或更新版本的 Apple Silicon Mac，以及 Xcode Command Line Tools、Rust 和 Node.js 24 LTS。請在儲存庫根目錄執行。

```sh
npm ci
npm run tauri -- dev
```

建置並開啟本機的應用程式套件。

```sh
npm run tauri -- build --bundles app
app="src-tauri/target/release/bundle/macos/ByteUnpack.app"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
open "$app"
```

也可以在終端機使用相同的工具。

```sh
printf 'abc' | cargo run --locked -q -p byteunpack-cli -- run base64 --mode encode
# YWJj
```

## 編碼函式的驗證方式

使用 Rust Anything 5.1.0，將 4 個 Base64 和 Hex 函式與獨立撰寫的 Swift 參考實作比對，871 個案例的結果完全相同。將指定版本的 CLI 安裝到 `.tools/bin/rust-anything`，或將其絕對路徑設為 `RUST_ANYTHING_BIN`。驗證需要 Rust 1.97 或更新版本與 `swiftc`。

```sh
cargo test --workspace --locked
bash verification/check-encoding.sh
```

[Rust Anything 5.1.0](https://github.com/erkamyaman/rust-anything/releases/tag/v5.1.0)

## 專案狀態

工具清單涵蓋 DevUtils 1.17.0 官方示範中的 47 項工具。支援的選項及與 DevUtils 的差異請參閱功能清單。翻譯涵蓋 README，應用程式介面為英文。 [功能清單](../devutils-coverage.md)

## 授權

ByteUnpack 採用 MIT 授權。 [MIT](../../LICENSE)
