# ByteUnpack

[English](../../README.md) · [한국어](README.ko.md) · **日本語** · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md) · [Português (Brasil)](README.pt-BR.md)

macOSでオフラインで使える開発ツールです。データを貼り付けて整形したり、トークンやURLの中身を確認したり、別の形式に変換したりできます。Tauri 2のデスクトップアプリとCLIは同じRustコアを使います。

![JSONの入力と整形結果を並べて表示したByteUnpackの画面](../screenshots/byteunpack-json.jpg)

![テーマ、エディターのフォント、画面配置、更新確認を設定するByteUnpackのウィンドウ](../screenshots/byteunpack-settings.jpg)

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
