# ByteUnpack

[English](../../README.md) · [한국어](README.ko.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [Español](README.es.md) · [Français](README.fr.md) · **Deutsch** · [Português (Brasil)](README.pt-BR.md)

Offline-Entwicklerwerkzeuge für macOS. Füge Daten ein, um sie zu formatieren, einen Token oder eine URL zu prüfen oder die Daten in ein anderes Format umzuwandeln. Die Tauri-2-Desktop-App und die CLI nutzen denselben Rust-Kern.

![ByteUnpack zeigt die JSON-Eingabe und das formatierte Ergebnis nebeneinander](../screenshots/byteunpack-json.jpg)

![ByteUnpack-Einstellungen für Design, Schriftart, Layout und Updates](../screenshots/byteunpack-settings.jpg)

## Designs

Wähle in den Einstellungen (⌘,) zwischen System, Light und Dark. System folgt der macOS-Darstellung und merkt sich das helle und das dunkle Design getrennt.

### Hell

| Paper | Glacier | Sand |
| --- | --- | --- |
| [![Paper](../screenshots/byteunpack-paper.jpg)](../screenshots/byteunpack-paper.jpg) | [![Glacier](../screenshots/byteunpack-glacier.jpg)](../screenshots/byteunpack-glacier.jpg) | [![Sand](../screenshots/byteunpack-sand.jpg)](../screenshots/byteunpack-sand.jpg) |

### Dunkel

| Graphite | Midnight | Forest |
| --- | --- | --- |
| [![Graphite](../screenshots/byteunpack-json.jpg)](../screenshots/byteunpack-json.jpg) | [![Midnight](../screenshots/byteunpack-midnight.jpg)](../screenshots/byteunpack-midnight.jpg) | [![Forest](../screenshots/byteunpack-forest.jpg)](../screenshots/byteunpack-forest.jpg) |

## Tabs vergleichen

Öffne mit `⌘T` einen neuen Tab und benenne ihn per Doppelklick um. In **Compare tabs** kannst du für jeden Bereich einen Tab und dessen Eingabe oder Ausgabe auswählen. **Swap** tauscht die Reihenfolge, **Show diff** zeigt geänderte Zeilen. Die Inhalte bleiben während der laufenden Sitzung erhalten.

![Before und After mit formatiertem JSON und Zeilenunterschieden](../screenshots/byteunpack-comparison.jpg)

| Funktion | Werkzeuge |
| --- | --- |
| Formatieren und konvertieren | JSON formatieren, minimieren und validieren, Text in Base64, ASCII ↔ Hex, URLs auslesen und prozentkodieren |
| Prüfen und vergleichen | JWT-Header und Claims, Unix-Zeitstempel, Textunterschiede im Unified-Diff-Format |
| Erzeugen | UUID v4, ULID und Hashes wie SHA-256 und Keccak-256 |

## Lokal ausführen

Für die Desktop-App brauchst du einen Apple-Silicon-Mac mit macOS 14 oder neuer sowie Xcode Command Line Tools, Rust und Node.js 24 LTS. Führe die Befehle im Stammverzeichnis des Repositorys aus.

```sh
npm ci
npm run tauri -- dev
```

Erstelle und öffne das lokale App-Bundle.

```sh
npm run tauri -- build --bundles app
app="src-tauri/target/release/bundle/macos/ByteUnpack.app"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
open "$app"
```

Verwende dieselben Werkzeuge im Terminal.

```sh
printf 'abc' | cargo run --locked -q -p byteunpack-cli -- run base64 --mode encode
# YWJj
```

## Prüfung der Kodierungsfunktionen

Die vier Base64- und Hex-Funktionen lieferten in 871 Fällen dieselben Ergebnisse wie eine unabhängige Swift-Implementierung. Der Vergleich lief mit Rust Anything 5.1.0. Installiere diese CLI-Version unter `.tools/bin/rust-anything` oder setze `RUST_ANYTHING_BIN` auf ihren absoluten Pfad. Für die Prüfung sind Rust 1.97 oder neuer und `swiftc` erforderlich.

```sh
cargo test --workspace --locked
bash verification/check-encoding.sh
```

[Rust Anything 5.1.0](https://github.com/erkamyaman/rust-anything/releases/tag/v5.1.0)

## Projektstatus

Der Katalog umfasst die 47 Werkzeuge aus der offiziellen Demo von DevUtils 1.17.0. Die Funktionsübersicht beschreibt die unterstützten Optionen und Unterschiede zu DevUtils. Die Übersetzungen betreffen das README. Die Benutzeroberfläche ist auf Englisch. [Funktionsübersicht](../devutils-coverage.md)

## Lizenz

ByteUnpack steht unter der MIT-Lizenz. [MIT](../../LICENSE)
