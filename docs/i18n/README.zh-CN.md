# ByteUnpack

[English](../../README.md) · [한국어](README.ko.md) · [日本語](README.ja.md) · **简体中文** · [繁體中文](README.zh-TW.md) · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md) · [Português (Brasil)](README.pt-BR.md)

适用于 macOS 的离线开发工具。粘贴数据即可整理格式、查看令牌和 URL，或将数据转换为其他格式。Tauri 2 桌面应用和 CLI 共用同一套 Rust 核心。

![ByteUnpack 界面并排显示 JSON 输入和格式化结果](../screenshots/byteunpack-json.jpg)

![ByteUnpack 设置窗口，提供主题、编辑器字体、布局和更新检查选项](../screenshots/byteunpack-settings.jpg)

## 主题

在设置（⌘,）中可选择 System、Light 或 Dark。System 跟随 macOS，并分别记住浅色与深色主题。

### 浅色

| Paper | Glacier | Sand |
| --- | --- | --- |
| [![Paper](../screenshots/byteunpack-paper.jpg)](../screenshots/byteunpack-paper.jpg) | [![Glacier](../screenshots/byteunpack-glacier.jpg)](../screenshots/byteunpack-glacier.jpg) | [![Sand](../screenshots/byteunpack-sand.jpg)](../screenshots/byteunpack-sand.jpg) |

### 深色

| Graphite | Midnight | Forest |
| --- | --- | --- |
| [![Graphite](../screenshots/byteunpack-json.jpg)](../screenshots/byteunpack-json.jpg) | [![Midnight](../screenshots/byteunpack-midnight.jpg)](../screenshots/byteunpack-midnight.jpg) | [![Forest](../screenshots/byteunpack-forest.jpg)](../screenshots/byteunpack-forest.jpg) |

## 标签页对比

用 `⌘T` 新建标签页，双击标签页名称即可重命名。打开 **Compare tabs** 后，两侧可分别选择要查看的标签页及其输入或输出。使用 **Swap** 交换顺序，使用 **Show diff** 查看变化的行。标签页内容在本次应用运行期间保留。

![并排显示 Before 和 After 标签页的格式化 JSON 及文本差异](../screenshots/byteunpack-comparison.jpg)

| 功能 | 工具 |
| --- | --- |
| 格式化与转换 | JSON 格式化、压缩和校验，Base64 文本，ASCII ↔ Hex，URL 解析和百分号编码 |
| 查看与比较 | JWT 头部和声明、Unix 时间戳、文本差异 |
| 生成 | UUID v4、ULID，以及 SHA-256、Keccak-256 等哈希值 |

## 在本地运行

桌面应用需要运行 macOS 14 或更高版本的 Apple Silicon Mac，以及 Xcode Command Line Tools、Rust 和 Node.js 24 LTS。请在仓库根目录运行。

```sh
npm ci
npm run tauri -- dev
```

构建并打开本地应用程序包。

```sh
npm run tauri -- build --bundles app
app="src-tauri/target/release/bundle/macos/ByteUnpack.app"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
open "$app"
```

也可以在终端中使用相同的工具。

```sh
printf 'abc' | cargo run --locked -q -p byteunpack-cli -- run base64 --mode encode
# YWJj
```

## 编码函数的验证方式

使用 Rust Anything 5.1.0 将 4 个 Base64 和 Hex 函数与独立编写的 Swift 参考实现对比，871 个用例的结果全部一致。将指定版本的 CLI 安装到 `.tools/bin/rust-anything`，或将其绝对路径设为 `RUST_ANYTHING_BIN`。验证需要 Rust 1.97 或更高版本以及 `swiftc`。

```sh
cargo test --workspace --locked
bash verification/check-encoding.sh
```

[Rust Anything 5.1.0](https://github.com/erkamyaman/rust-anything/releases/tag/v5.1.0)

## 项目状态

工具列表包含 DevUtils 1.17.0 官方演示中的 47 项工具。支持的选项和与 DevUtils 的差异请参阅功能清单。翻译仅覆盖 README，应用界面为英语。 [功能清单](../devutils-coverage.md)

## 许可证

ByteUnpack 采用 MIT 许可证。 [MIT](../../LICENSE)
