# ByteUnpack

[English](../../README.md) · [한국어](README.ko.md) · **日本語** · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md) · [Português (Brasil)](README.pt-BR.md)

macOSでオフラインで使える開発ツールです。データを貼り付けて整形したり、トークンやURLの中身を確認したり、別の形式に変換したりできます。Tauri 2のデスクトップアプリとCLIは同じRustコアを使います。

![JSONの入力と整形結果を並べて表示したByteUnpackの画面](../screenshots/byteunpack-json.jpg)

![テーマ、エディターのフォント、画面配置、更新確認を設定するByteUnpackのウィンドウ](../screenshots/byteunpack-settings.jpg)

## テーマ

設定（⌘,）で System、Light、Dark を選べます。System は macOS の外観に従い、ライト用とダーク用のテーマを別々に記憶します。

### ライト

| Paper | Glacier | Sand |
| --- | --- | --- |
| [![Paper](../screenshots/byteunpack-paper.jpg)](../screenshots/byteunpack-paper.jpg) | [![Glacier](../screenshots/byteunpack-glacier.jpg)](../screenshots/byteunpack-glacier.jpg) | [![Sand](../screenshots/byteunpack-sand.jpg)](../screenshots/byteunpack-sand.jpg) |

### ダーク

| Graphite | Midnight | Forest |
| --- | --- | --- |
| [![Graphite](../screenshots/byteunpack-json.jpg)](../screenshots/byteunpack-json.jpg) | [![Midnight](../screenshots/byteunpack-midnight.jpg)](../screenshots/byteunpack-midnight.jpg) | [![Forest](../screenshots/byteunpack-forest.jpg)](../screenshots/byteunpack-forest.jpg) |

## タブの比較

`⌘T` でタブを追加し、名前をダブルクリックして変更できます。**Compare tabs** では左右それぞれに表示するタブと、入力または出力を選べます。**Swap** で表示順を入れ替え、**Show diff** で変更行を確認できます。タブの内容はアプリの起動中に保持されます。

![Before と After のタブで整形した JSON と行差分を比較](../screenshots/byteunpack-comparison.jpg)

## キーボードショートカット

`⌘,` で設定を開き、**Keyboard shortcuts** を選びます。入力欄をクリックしてキーの組み合わせを入力します。未設定の項目には **Click to set** と表示されます。Escape で入力を取り消し、**Clear** または Backspace で割り当てを解除します。**Reset** ですべての既定値に戻ります。重複する組み合わせは保存前に通知されます。

![Reset ボタンのあるキーボードショートカット設定](../screenshots/byteunpack-shortcuts.jpg)

| 分類 | 既定のキー |
| --- | --- |
| アプリ | ByteUnpack を開く（グローバル） `⌘⇧U` · ツールとコマンドの検索 `⌘K` · 設定を開く `⌘,` |
| ツール | 実行 `⌘↵` · ファイルを開く `⌘O` · 結果を保存 `⌘S` · 入力を貼り付け `⌘⇧V` · 結果をコピー `⌘⇧C` |
| タブ | 新規タブ `⌘T` · 現在のタブを閉じる `⌘W` · 前のタブ `⌘⇧[` · 次のタブ `⌘⇧]` |
| エディター内検索 | 検索 `⌘F` · 次の一致 `⌘G` · 前の一致 `⌘⇧G` |
| 画面配置 | 単一ペイン `⌘1` · 左右に分割 `⌘2` · 上下に分割 `⌘3` |
| エディターの文字サイズ | 拡大 `⌘=` · 縮小 `⌘−` · 既定に戻す `⌘0` |

既定のタブ操作では `⌃⇧Tab` と `⌃Tab` でも前後のタブに移動できます。

![タブ移動、エディター検索、画面分割のショートカット](../screenshots/byteunpack-shortcut-layout.jpg)

| 機能 | ツール |
| --- | --- |
| 整形と変換 | JSONの整形・圧縮・検証、Base64テキスト、ASCII ↔ Hex、URL解析とパーセントエンコード |
| 確認と比較 | JWTのヘッダーとクレーム、Unixタイムスタンプ、テキストの差分 |
| 生成 | UUID v4、ULID、SHA-256やKeccak-256などのハッシュ |

## ローカルで実行する

デスクトップアプリにはmacOS 14以降のApple Silicon Mac、Xcode Command Line Tools、Rust、Node.js 24 LTSが必要です。リポジトリのルートで実行します。

```sh
npm ci
npm run tauri -- dev
```

ローカル実行用のアプリバンドルをビルドして開きます。

```sh
npm run tauri -- build --bundles app
app="src-tauri/target/release/bundle/macos/ByteUnpack.app"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
open "$app"
```

ターミナルからも同じツールを利用できます。

```sh
printf 'abc' | cargo run --locked -q -p byteunpack-cli -- run base64 --mode encode
# YWJj
```

## エンコーダーの検証

Rust Anything 5.1.0を使い、Base64とHexの4つの関数を独立したSwift実装と比較しました。871件すべてで結果が一致しました。指定バージョンのCLIを `.tools/bin/rust-anything` に置くか、`RUST_ANYTHING_BIN` に絶対パスを設定してください。検証にはRust 1.97以降と `swiftc` が必要です。

```sh
cargo test --workspace --locked
bash verification/check-encoding.sh
```

[Rust Anything 5.1.0](https://github.com/erkamyaman/rust-anything/releases/tag/v5.1.0)

## 開発状況

DevUtils 1.17.0の公式デモにある47のツールを収録しています。対応オプションと相違点は機能一覧をご覧ください。翻訳の対象はREADMEです。アプリの画面は英語です。 [機能一覧](../devutils-coverage.md)

## ライセンス

ByteUnpackはMITライセンスで公開しています。 [MIT](../../LICENSE)
