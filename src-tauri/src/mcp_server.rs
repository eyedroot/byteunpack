use std::io::{self, BufRead, Read, Write};

use serde_json::{json, Value};

const MAX_REQUEST: usize = 1024 * 1024;
const MAX_OUTPUT: usize = 1024 * 1024;
const TOOLS: &[&str] = &[
    "json",
    "html-format",
    "css-format",
    "js-format",
    "erb-format",
    "less-format",
    "scss-format",
    "xml-format",
    "sql-format",
    "lines",
    "yaml-json",
    "json-yaml",
    "json-csv",
    "csv-json",
    "number-base",
    "case",
    "color",
    "php-json",
    "json-php",
    "base64",
    "base64-image",
    "hex",
    "hex-ascii",
    "url-codec",
    "html-entity",
    "escape",
    "php-serialize",
    "php-unserialize",
    "url",
    "jwt",
    "time",
    "regex",
    "html-preview",
    "diff",
    "string-inspect",
    "markdown-preview",
    "cron",
    "x509",
    "ids",
    "lorem",
    "qr",
    "hash",
    "random",
    "html-jsx",
    "svg-css",
    "curl-code",
    "json-code",
];

fn dispatch(request: Value, enabled: bool) -> Option<Value> {
    if request["jsonrpc"] != "2.0" || !request["method"].is_string() {
        return Some(
            json!({"jsonrpc":"2.0","id":null,"error":{"code":-32600,"message":"Invalid request"}}),
        );
    }
    let id = request.get("id")?.clone();
    let error = |code: i32, message: &str| json!({"jsonrpc":"2.0","id":id,"error":{"code":code,"message":message}});
    if !enabled {
        return Some(error(-32000, "ByteUnpack MCP is disabled"));
    }
    let method = request.get("method").and_then(Value::as_str).unwrap_or("");
    let result = match method {
        "initialize" => {
            let requested = request
                .pointer("/params/protocolVersion")
                .and_then(Value::as_str)
                .unwrap_or("");
            let version = match requested {
                "2024-11-05" | "2025-03-26" | "2025-06-18" | "2025-11-25" => requested,
                _ => "2025-11-25",
            };
            json!({"protocolVersion":version,"capabilities":{"tools":{}},"serverInfo":{"name":"ByteUnpack","version":env!("CARGO_PKG_VERSION")}})
        }
        "ping" => json!({}),
        "tools/list" => {
            json!({
                "tools": [{
                    "name": "run_tool",
                    "description": "Transform text locally with ByteUnpack. For example, use json with format or minify, base64 with encode or decode, hash with sha256, or diff with secondary as the second text. Input and output limit: 1 MiB.",
                    "annotations": { "readOnlyHint": true, "openWorldHint": false },
                    "inputSchema": {
                        "type": "object",
                        "properties": {
                            "tool": { "type": "string", "enum": TOOLS },
                            "input": { "type": "string", "description": "Input text, or an empty string for generators" },
                            "mode": { "type": "string", "description": "Operation, such as format, minify, encode or decode" },
                            "secondary": { "type": "string", "description": "Secondary input or a JSON string of tool-specific options" }
                        },
                        "required": ["tool", "input"],
                        "additionalProperties": false
                    }
                }]
            })
        }
        "tools/call" => {
            let params = &request["params"];
            if params["name"].as_str() != Some("run_tool") {
                return Some(error(-32602, "Unknown tool"));
            }
            let args = &params["arguments"];
            if args.as_object().is_some_and(|fields| {
                fields
                    .keys()
                    .any(|key| !matches!(key.as_str(), "tool" | "input" | "mode" | "secondary"))
            }) {
                return Some(error(-32602, "Unexpected tool argument"));
            }
            let Some(tool) = args["tool"].as_str().filter(|value| TOOLS.contains(value)) else {
                return Some(error(-32602, "Unsupported tool ID"));
            };
            let Some(input) = args["input"].as_str() else {
                return Some(error(-32602, "Input must be a string"));
            };
            let optional = |key: &str| -> Result<Option<String>, ()> {
                match args.get(key) {
                    None => Ok(None),
                    Some(Value::String(value)) => Ok(Some(value.clone())),
                    _ => Err(()),
                }
            };
            let (Ok(mode), Ok(secondary)) = (optional("mode"), optional("secondary")) else {
                return Some(error(-32602, "Mode and secondary must be strings"));
            };
            let options = byteunpack_core::RunOptions { mode, secondary };
            match byteunpack_core::run_tool(tool, input, &options) {
                Ok(output) if output.len() <= MAX_OUTPUT => {
                    json!({"content":[{"type":"text","text":output}],"isError":false})
                }
                Ok(_) => {
                    json!({"content":[{"type":"text","text":"Result exceeds the 1 MiB output limit."}],"isError":true})
                }
                Err(err) => {
                    json!({"content":[{"type":"text","text":err.to_string()}],"isError":true})
                }
            }
        }
        _ => return Some(error(-32601, "Method not found")),
    };
    Some(json!({"jsonrpc":"2.0","id":id,"result":result}))
}

pub(crate) fn serve(enabled: impl Fn() -> bool) -> io::Result<()> {
    if !enabled() {
        return Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "ByteUnpack MCP is disabled",
        ));
    }
    let stdin = io::stdin();
    let mut input = stdin.lock();
    let stdout = io::stdout();
    let mut output = stdout.lock();
    loop {
        let mut line = Vec::new();
        let count = input
            .by_ref()
            .take((MAX_REQUEST + 1) as u64)
            .read_until(b'\n', &mut line)?;
        if count == 0 {
            break;
        }
        if line.len() > MAX_REQUEST {
            writeln!(
                output,
                "{}",
                json!({"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Request exceeds the 1 MiB limit"}})
            )?;
            output.flush()?;
            break;
        }
        let response = match serde_json::from_slice::<Value>(&line) {
            Ok(value) => dispatch(value, enabled()),
            Err(_) => Some(
                json!({"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}),
            ),
        };
        if let Some(value) = response {
            writeln!(output, "{value}")?;
            output.flush()?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn initializes_and_lists_only_local_tools() {
        let cases: Value =
            serde_json::from_str(include_str!("../../verification/all-tool-cases.json")).unwrap();
        let expected: std::collections::BTreeSet<_> = cases
            .as_array()
            .unwrap()
            .iter()
            .map(|case| case["tool"].as_str().unwrap())
            .collect();
        assert_eq!(TOOLS.len(), expected.len());
        assert_eq!(
            TOOLS
                .iter()
                .copied()
                .collect::<std::collections::BTreeSet<_>>(),
            expected
        );
        let init = dispatch(
            json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25"}}),
            true,
        )
        .unwrap();
        assert_eq!(init["result"]["protocolVersion"], "2025-11-25");
        let list = dispatch(json!({"jsonrpc":"2.0","id":2,"method":"tools/list"}), true).unwrap();
        assert!(
            list["result"]["tools"][0]["inputSchema"]["properties"]["tool"]["enum"]
                .as_array()
                .unwrap()
                .iter()
                .all(|v| !v.as_str().unwrap().contains("runner"))
        );
    }
    #[test]
    fn invokes_core_and_checks_disable_gate() {
        let req = json!({"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"run_tool","arguments":{"tool":"base64","input":"abc","mode":"encode"}}});
        assert_eq!(
            dispatch(req.clone(), true).unwrap()["result"]["content"][0]["text"],
            "YWJj"
        );
        assert_eq!(dispatch(req, false).unwrap()["error"]["code"], -32000);
        assert!(dispatch(
            json!({"jsonrpc":"2.0","method":"notifications/initialized"}),
            true
        )
        .is_none());
    }
}
