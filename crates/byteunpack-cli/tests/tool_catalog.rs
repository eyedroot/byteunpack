use std::collections::BTreeSet;
use std::io::Write;
use std::process::{Command, Stdio};

const TEST_CERTIFICATE: &str = "-----BEGIN CERTIFICATE-----
MIICsDCCAZgCCQDOQmA4Mdv+HTANBgkqhkiG9w0BAQsFADAaMRgwFgYDVQQDDA9i
eXRldW5wYWNrLXRlc3QwHhcNMjYxMjAxMDMxNDAxWhcNMjYxMjAyMDMxNDAxWjAa
MRgwFgYDVQQDDA9ieXRldW5wYWNrLXRlc3QwggEiMA0GCSqGSIb3DQEBAQUAA4IB
DwAwggEKAoIBAQCg58DGzySegnFa/k4UTpUtYg0QK1tTtuskmMBv4YuzimtZh6s3
pjDdCVkvdrCYaMXOCiCALxvtpo+27+gOdALVlpuN/JDCmVpug839f35BvakUagEF
Pw52DPkB9zr2WUxZcuZS9zm7CKs5+yOTECeCHADyUOpAXCpd3F0xCxp/fnjja+6R
hCTNvcxvJR1GjEdcRlRmQcOMe+tOlXGIba10DE8nJf911CrRiTjijSHMxodsrkU0
tZGEiyMmTSGNylnBmDYb3V9N71ROfNlcxw70gw31+42EUdu4hYxAjX2yCth/HmIV
oIFPSjrroZSgPkTa7Sj7MyFhOxmnMd8lTjtvAgMBAAEwDQYJKoZIhvcNAQELBQAD
ggEBADACQiFA3/GIwXbd327s6BNTJe+7YIDlubXDxWasnlE7l6XkzLIzBP168W/2
VcHtfAHNlBds2+JuNP8EEXn6uD9p5Eeb5bVEP2oAd4//6lLz9fVvKQCI8A9dt6ux
zlw/hvrF0WeW62LRRuyyEsyj7eOl+iJRPWJTe3IX/Ysh278kxKB7nL/fFMzKr3Nu
+Tg5ZcxqNPOLJgRrwgz3y5LfiU6B5PLx85m9R4lq81Pqmze2QZRsfJyXA4GJuRP8
Rv6MdDcDSjTqSQv5CXzSUZU1jhaaCv0L8WtyccnyXvQau78DI3NqVrQeEODIcXvG
lg36q7hfiFQQ/dxjzZN1kjZlDwg=
-----END CERTIFICATE-----";

struct Case<'a> {
    id: &'a str,
    input: &'a str,
    mode: &'a str,
    secondary: &'a str,
    expected: &'a str,
}

fn invoke(id: &str, input: &str, mode: &str, secondary: &str) -> std::process::Output {
    let mut cmd = Command::new(env!("CARGO_BIN_EXE_byteunpack"));
    cmd.args(["run", id]);
    if !mode.is_empty() {
        cmd.args(["--mode", mode]);
    }
    if !secondary.is_empty() {
        cmd.args(["--secondary", secondary]);
    }
    let mut process = cmd
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    process
        .stdin
        .take()
        .unwrap()
        .write_all(input.as_bytes())
        .unwrap();
    process.wait_with_output().unwrap()
}

#[test]
fn every_native_tool_runs_through_the_cli() {
    let qr = invoke("qr", "ByteUnpack test", "generate", "H");
    assert!(
        qr.status.success(),
        "{}",
        String::from_utf8_lossy(&qr.stderr)
    );
    let qr = String::from_utf8(qr.stdout).unwrap();

    let cases = [
        Case {
            id: "json",
            input: r#"{"ok":true}"#,
            mode: "format",
            secondary: "",
            expected: "\"ok\": true",
        },
        Case {
            id: "html-format",
            input: "<div><p>Hello</p></div>",
            mode: "format",
            secondary: "",
            expected: "Hello",
        },
        Case {
            id: "css-format",
            input: ".a{color:red}",
            mode: "format",
            secondary: "",
            expected: "color",
        },
        Case {
            id: "js-format",
            input: "const value=1;",
            mode: "format",
            secondary: "",
            expected: "value",
        },
        Case {
            id: "erb-format",
            input: "<p><%= name %></p>",
            mode: "format",
            secondary: "",
            expected: "<%= name %>",
        },
        Case {
            id: "less-format",
            input: "@accent: #005fa3;",
            mode: "format",
            secondary: "",
            expected: "@accent",
        },
        Case {
            id: "scss-format",
            input: "$accent: #005fa3;",
            mode: "format",
            secondary: "",
            expected: "$accent",
        },
        Case {
            id: "xml-format",
            input: "<root><item /></root>",
            mode: "format",
            secondary: "",
            expected: "<item",
        },
        Case {
            id: "sql-format",
            input: "select id from events",
            mode: "postgres",
            secondary: "",
            expected: "events",
        },
        Case {
            id: "lines",
            input: "b\na\nb",
            mode: "sort-dedupe",
            secondary: "",
            expected: "a\nb",
        },
        Case {
            id: "yaml-json",
            input: "name: ByteUnpack",
            mode: "format",
            secondary: "",
            expected: "ByteUnpack",
        },
        Case {
            id: "json-yaml",
            input: r#"{"name":"ByteUnpack"}"#,
            mode: "",
            secondary: "",
            expected: "name: ByteUnpack",
        },
        Case {
            id: "json-csv",
            input: r#"[{"name":"ByteUnpack"}]"#,
            mode: "",
            secondary: "",
            expected: "ByteUnpack",
        },
        Case {
            id: "csv-json",
            input: "name\nByteUnpack",
            mode: "format",
            secondary: "",
            expected: "ByteUnpack",
        },
        Case {
            id: "number-base",
            input: "255",
            mode: "hex",
            secondary: "",
            expected: "ff",
        },
        Case {
            id: "case",
            input: "hello world",
            mode: "snake",
            secondary: "",
            expected: "hello_world",
        },
        Case {
            id: "color",
            input: "#ff0000",
            mode: "",
            secondary: "",
            expected: "#FF0000",
        },
        Case {
            id: "php-json",
            input: "['name' => 'ByteUnpack']",
            mode: "",
            secondary: "",
            expected: "ByteUnpack",
        },
        Case {
            id: "json-php",
            input: r#"{"name":"ByteUnpack"}"#,
            mode: "",
            secondary: "",
            expected: "ByteUnpack",
        },
        Case {
            id: "base64",
            input: "hello",
            mode: "encode",
            secondary: "",
            expected: "aGVsbG8=",
        },
        Case {
            id: "base64-image",
            input: &qr,
            mode: "decode",
            secondary: "",
            expected: "data:image/png;base64,",
        },
        Case {
            id: "hex",
            input: "Hello",
            mode: "encode",
            secondary: "",
            expected: "48656c6c6f",
        },
        Case {
            id: "hex-ascii",
            input: "48656c6c6f",
            mode: "decode",
            secondary: "",
            expected: "Hello",
        },
        Case {
            id: "url-codec",
            input: "hello world",
            mode: "encode",
            secondary: "",
            expected: "hello%20world",
        },
        Case {
            id: "html-entity",
            input: "<p>",
            mode: "encode",
            secondary: "",
            expected: "&lt;p&gt;",
        },
        Case {
            id: "escape",
            input: "a\nb",
            mode: "encode",
            secondary: "",
            expected: "a\\nb",
        },
        Case {
            id: "php-serialize",
            input: "'abc'",
            mode: "",
            secondary: "",
            expected: "s:3:\"abc\";",
        },
        Case {
            id: "php-unserialize",
            input: "s:3:\"abc\";",
            mode: "",
            secondary: "",
            expected: "abc",
        },
        Case {
            id: "url",
            input: "https://example.com/path?x=1",
            mode: "parse",
            secondary: "",
            expected: "example.com",
        },
        Case {
            id: "jwt",
            input: "eyJhbGciOiJub25lIn0.eyJzdWIiOiIxMjMifQ.",
            mode: "inspect",
            secondary: "",
            expected: "Unverified",
        },
        Case {
            id: "time",
            input: "1704067200",
            mode: "seconds",
            secondary: "UTC",
            expected: "2024-01-01",
        },
        Case {
            id: "regex",
            input: "a1 a22",
            mode: "find",
            secondary: r"\d+",
            expected: "22",
        },
        Case {
            id: "html-preview",
            input: "<p>Hello</p>",
            mode: "",
            secondary: "",
            expected: "<p>Hello</p>",
        },
        Case {
            id: "diff",
            input: "old\n",
            mode: "compare",
            secondary: "new\n",
            expected: "+new",
        },
        Case {
            id: "string-inspect",
            input: "hello world",
            mode: "",
            secondary: "",
            expected: "\"words\": 2",
        },
        Case {
            id: "markdown-preview",
            input: "# Hello",
            mode: "",
            secondary: "",
            expected: "<h1>Hello</h1>",
        },
        Case {
            id: "cron",
            input: "0 9 * * 1-5",
            mode: "",
            secondary: "UTC",
            expected: "\"upcoming\"",
        },
        Case {
            id: "x509",
            input: TEST_CERTIFICATE,
            mode: "",
            secondary: "",
            expected: "byteunpack-test",
        },
        Case {
            id: "ids",
            input: "",
            mode: "uuid",
            secondary: "",
            expected: "-",
        },
        Case {
            id: "lorem",
            input: "3",
            mode: "words",
            secondary: "",
            expected: "lorem ipsum dolor",
        },
        Case {
            id: "qr",
            input: "ByteUnpack test",
            mode: "generate",
            secondary: "H",
            expected: "data:image/png;base64,",
        },
        Case {
            id: "hash",
            input: "abc",
            mode: "sha256",
            secondary: "",
            expected: "ba7816bf8f01cfea",
        },
        Case {
            id: "random",
            input: "8",
            mode: "numeric",
            secondary: "",
            expected: "",
        },
        Case {
            id: "html-jsx",
            input: "<div class=\"page\">Hello</div>",
            mode: "",
            secondary: "",
            expected: "className",
        },
        Case {
            id: "svg-css",
            input: "<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>",
            mode: "",
            secondary: "",
            expected: "background-image",
        },
        Case {
            id: "curl-code",
            input: "curl https://example.com",
            mode: "fetch",
            secondary: "",
            expected: "fetch(",
        },
        Case {
            id: "json-code",
            input: r#"{"name":"ByteUnpack"}"#,
            mode: "typescript",
            secondary: "",
            expected: "interface Root",
        },
    ];

    let source = include_str!("../../../src/tools.ts");
    let native: BTreeSet<&str> = source
        .split("tool(")
        .filter_map(|call| {
            let rest = call.trim_start().strip_prefix('"')?;
            rest.split_once('"').map(|(id, _)| id)
        })
        // Desktop runners and network diagnostics have dedicated UI tests.
        .filter(|id| {
            !matches!(
                *id,
                "php-runner" | "rust-runner" | "node-runner" | "dns-lookup" | "ping" | "traceroute" | "speed-test"
            )
        })
        .collect();
    let tested: BTreeSet<&str> = cases.iter().map(|case| case.id).collect();
    assert_eq!(native.len(), 47);
    assert_eq!(
        native, tested,
        "Each native tool must have a CLI smoke test"
    );

    for case in cases {
        let output = invoke(case.id, case.input, case.mode, case.secondary);
        assert!(
            output.status.success(),
            "{} failed: {}",
            case.id,
            String::from_utf8_lossy(&output.stderr)
        );
        let text = String::from_utf8(output.stdout).unwrap();
        assert!(
            !text.is_empty() && text.contains(case.expected),
            "{} returned unexpected output: {text}",
            case.id
        );
    }

    let decoded_qr = invoke("qr", &qr, "decode", "");
    assert!(
        decoded_qr.status.success(),
        "{}",
        String::from_utf8_lossy(&decoded_qr.stderr)
    );
    assert_eq!(
        String::from_utf8(decoded_qr.stdout).unwrap(),
        "ByteUnpack test"
    );
}

#[test]
fn cli_reports_errors_without_printing_results() {
    for (id, input, mode, secondary) in [
        ("json", "{", "format", ""),
        ("hex", "not ascii 한", "encode", ""),
        ("url-codec", "%zz", "decode", ""),
        ("regex", "text", "find", "["),
        ("x509", "not a certificate", "", ""),
    ] {
        let output = invoke(id, input, mode, secondary);
        assert!(!output.status.success(), "{id} accepted invalid input");
        assert!(
            output.stdout.is_empty(),
            "{id} wrote a result for invalid input"
        );
        assert!(!output.stderr.is_empty(), "{id} did not explain the error");
    }
}
