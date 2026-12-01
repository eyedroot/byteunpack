# DevUtils 1.17.0 tool coverage

The [DevUtils demo](https://devutils.com/demo/) names 47 tools. The [1.17.0 change history](https://devutils.com/archives/DevUtils-1.17.0.html) documents later tool options, while the [integration reference](https://devutils.com/help/devutils-integrations-2/) identifies itself as current through 1.14. The catalog below maps all 47 demo entries to ByteUnpack's desktop and CLI tool IDs.

| Group | ByteUnpack tool IDs |
| --- | --- |
| Format | `json`, `html-format`, `css-format`, `js-format`, `erb-format`, `less-format`, `scss-format`, `xml-format`, `sql-format`, `lines` |
| Convert | `yaml-json`, `json-yaml`, `json-csv`, `csv-json`, `number-base`, `case`, `color`, `php-json`, `json-php` |
| Encode and decode | `base64`, `base64-image`, `hex` (ASCII to Hex), `hex-ascii`, `url-codec`, `html-entity`, `escape`, `php-serialize`, `php-unserialize` |
| Inspect and preview | `url` (URL parser and query to JSON), `jwt`, `time`, `regex`, `html-preview`, `diff`, `string-inspect`, `markdown-preview`, `cron`, `x509` |
| Generate | `ids`, `lorem`, `qr`, `hash`, `random` |
| Generate code | `html-jsx`, `svg-css`, `curl-code`, `json-code` |

## Usage and option differences

- JSON supports key sorting, JSONPath and JSON Lines. Query parsing groups repeated URL parameters into arrays. The optional form decode mode interprets `+` as a space.
- JWT supports selecting an algorithm and verifying its signature with a local secret or public key. Verification checks the signature. Issuer, audience and token lifetime are application policy. X.509 inspection reports certificate properties and dates without evaluating trust.
- Regex supports Rust regex syntax, including named captures. Rust regex does not implement lookaround or backreferences. Cron uses an optional IANA time zone.
- Image and QR CLI inputs use Base64 or a data URL. In the desktop app, select a local image or certificate with **Open file**. QR supports L, M, Q and H error correction. The DevUtils logo, watermark and content-template controls have no equivalents yet.
- PHP converters handle literal arrays and scalar values. They reject code execution, interpolation and serialized objects. JSON to CSV can flatten nested objects with dotted keys. CSV to JSON supports delimiter, header and transpose settings.
- HTML and Markdown previews render sanitized content in a sandbox and block scripts and external requests. HTML, XML and ERB compacting preserves text content. ERB formatting does not format Ruby code inside a template. CSS reduction preserves uncertain constructs; SQL dialect choices use a shared formatter rather than dialect validation.
- cURL code targets include JavaScript Fetch, Node.js Fetch, Python, Rust, Go and Java. The parser accepts common request arguments and rejects unsupported flags and file references. JSON to Code supports TypeScript, Python and Rust; DevUtils' additional languages and JSON Schema input are pending. The JSX converter rejects some constructs, including inline style attributes.

## Verification

- `cargo test --workspace --locked` includes a CLI test that runs all 47 desktop tool IDs, plus a QR round trip and an error-path check.
- `bash verification/check-encoding.sh` compares the shipping Base64 and Hex functions against the independent Swift reference with Rust Anything 5.1.0.
- The signed local Apple Silicon bundle was exercised with the command palette, Markdown preview, editor find, single- and two-pane layouts, the resizable divider, the settings window, and the native save dialog. The update check returned the expected no-release status for the current GitHub repository.
- Coverage is based on the official catalog and tests against ByteUnpack. DevUtils runtime output and option-by-option equivalence have not been checked.
