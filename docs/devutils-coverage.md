# DevUtils 1.17.0 coverage

Baseline: [DevUtils 1.17.0 release](https://devutils.com/changelog/), [tool screenshots](https://devutils.com/demo/), and [integration reference](https://devutils.com/help/devutils-integrations-2/). The integration reference identifies itself as current through DevUtils 1.14. The feature scope follows documented behavior and screenshots. A running DevUtils 1.17.0 app has yet to be used for comparison.

| Milestone | Tools | Comparison cases |
| --- | --- | --- |
| First build | JSON format, minify and validate; Base64 text; Hex ↔ ASCII; URL parser and codec | Exact JSON numbers and invalid input, Unicode and padding, malformed Hex, URL components and repeated query fields |
| First build | Unix time, JWT, UUID/ULID, hash, text diff | Seconds vs milliseconds and timezone, decoded vs signature-verified JWT, ID decoding, hash vectors, line additions/deletions |
| Remaining parity | YAML ⇄ JSON, CSV ⇄ JSON, number base, case conversion, line sort and dedupe, HTML entity, backslash escaping | Data types, ordering, quoting, overflow, Unicode and line endings |
| Remaining parity | HTML/CSS/JavaScript/XML/ERB/LESS/SCSS formatting and minifying, SQL formatting | Dialects, whitespace-sensitive syntax, comments, invalid input |
| Remaining parity | HTML and Markdown preview, regular expressions, string inspection, cron, color | Inert previews, regex flags and captures, grapheme counts, time zones and DST, alpha channels |
| Remaining parity | Base64 image, QR reading and generation, lorem ipsum, random strings, X.509 | File and image options, decode failures, generation options, PEM and DER |
| Remaining parity | HTML → JSX, PHP ⇄ JSON, PHP serialization/deserialization, SVG → CSS, cURL → code, JSON → code | Supported languages and options, escaping, nested inputs. Parse cURL as data. |
| Desktop workflow | Menu bar, global shortcut, clipboard suggestions, keyboard search, favorites, settings, Terminal, Raycast, Alfred | Launch from outside the app, suggest tools from explicit input, copy output, and retain preferences across launches |

## First build verification

- All nine tool IDs are callable through the Rust CLI. JWT exposes claims and marks the signature as unverified. Signature verification remains open.
- Base64 text and ASCII/Hex match the independent Swift reference in 871 cases with Rust Anything 5.1.0. The check is reproducible with `bash verification/check-encoding.sh`.
- The Apple Silicon bundle was launched locally. JSON formatting, Base64, the command palette, and reopening a hidden window with `open` were exercised. The system-wide shortcut and macOS 14 runtime still need direct verification.
- Other tools still require comparison against DevUtils. Public behavior that cannot be checked against a running reference remains unverified.

For each item, compare relevant options, outputs, invalid input, and entry points against the documented version. Add any DevUtils-specific behavior found during comparison to the applicable tool's tests.
