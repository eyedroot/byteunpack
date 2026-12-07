use base64::{engine::general_purpose::STANDARD, Engine};
use byteunpack_core::RunOptions;
use tauri_plugin_dialog::DialogExt;

#[tauri::command]
pub(super) async fn save_output(
    app: tauri::AppHandle,
    content: String,
    filename: String,
    encoding: Option<String>,
) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let filename = std::path::Path::new(&filename)
            .file_name()
            .and_then(|name| name.to_str())
            .filter(|name| !name.is_empty())
            .unwrap_or("output.txt");
        let bytes = output_bytes(content, encoding.as_deref())?;
        let Some(path) = app
            .dialog()
            .file()
            .set_file_name(filename)
            .blocking_save_file()
        else {
            return Ok(false);
        };
        let path = path.into_path().map_err(|error| error.to_string())?;
        std::fs::write(path, bytes).map_err(|error| format!("Could not save output: {error}"))?;
        Ok(true)
    })
    .await
    .map_err(|error| error.to_string())?
}

pub(super) fn output_bytes(content: String, encoding: Option<&str>) -> Result<Vec<u8>, String> {
    match encoding {
        None | Some("utf8") => Ok(content.into_bytes()),
        Some("base64") => {
            if content.len() > 24 * 1024 * 1024 {
                return Err("Encoded output is too large".into());
            }
            let encoded = if content.starts_with("data:image/") {
                content
                    .split_once(";base64,")
                    .ok_or("Invalid image data URL")?
                    .1
            } else {
                &content
            };
            STANDARD
                .decode(encoded)
                .map_err(|_| "Invalid Base64 output".into())
        }
        Some(_) => Err("Unsupported output encoding".into()),
    }
}

#[tauri::command]
pub(super) async fn run_tool(
    tool: String,
    input: String,
    options: RunOptions,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        byteunpack_core::run_tool(&tool, &input, &options).map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ipc_dispatches_run_tool_and_rejects_bad_commands_and_input() {
        use serde_json::json;
        use tauri::test::{get_ipc_response, mock_builder, mock_context, noop_assets, INVOKE_KEY};
        use tauri::webview::InvokeRequest;
        let app = mock_builder()
            .invoke_handler(tauri::generate_handler![run_tool, crate::fonts::installed_font_families])
            .build(mock_context(noop_assets()))
            .unwrap();
        let webview = tauri::WebviewWindowBuilder::new(&app, "main", Default::default())
            .build()
            .unwrap();
        let request = |cmd: &str, body: serde_json::Value| InvokeRequest {
            cmd: cmd.into(),
            callback: tauri::ipc::CallbackFn(0),
            error: tauri::ipc::CallbackFn(1),
            url: "tauri://localhost".parse().unwrap(),
            body: tauri::ipc::InvokeBody::Json(body),
            headers: Default::default(),
            invoke_key: INVOKE_KEY.to_string(),
        };
        let response = get_ipc_response(
            &webview,
            request("run_tool", json!({"tool":"json","input":"{\"x\":1}","options":{"mode":"format","secondary":""}})),
        )
        .unwrap()
        .deserialize::<String>()
        .unwrap();
        assert_eq!(
            serde_json::from_str::<serde_json::Value>(&response).unwrap(),
            json!({"x": 1})
        );
        assert!(get_ipc_response(
            &webview,
            request("run_tool", json!({"tool":"json","input":"{invalid}","options":{"mode":"format","secondary":""}}))
        ).is_err());
        assert!(get_ipc_response(&webview, request("no_such_command", json!({}))).is_err());
        let families = get_ipc_response(&webview, request("installed_font_families", json!({})))
            .unwrap()
            .deserialize::<Vec<String>>()
            .unwrap();
        #[cfg(target_os = "macos")]
        assert!(families.iter().any(|name| name == "Menlo"));
    }

    #[test]
    fn all_catalog_fixtures_pass_through_tauri_ipc() {
        use serde_json::{json, Value};
        use std::collections::BTreeSet;
        use tauri::test::{get_ipc_response, mock_builder, mock_context, noop_assets, INVOKE_KEY};
        use tauri::webview::InvokeRequest;

        let app = mock_builder()
            .invoke_handler(tauri::generate_handler![run_tool])
            .build(mock_context(noop_assets()))
            .unwrap();
        let webview = tauri::WebviewWindowBuilder::new(&app, "main", Default::default())
            .build()
            .unwrap();
        let cases: Vec<Value> =
            serde_json::from_str(include_str!("../../verification/all-tool-cases.json")).unwrap();
        let mut tools = BTreeSet::new();
        let mut failures = Vec::new();
        for (index, case) in cases.iter().enumerate() {
            let tool = case["tool"].as_str().unwrap();
            let mode = case["mode"].as_str().unwrap();
            tools.insert(tool);
            let expected = &case["expect"];
            let kind = expected["kind"].as_str().unwrap();
            let expected_value = &expected["value"];
            let mut options = json!({"mode": mode});
            if let Some(secondary) = case.get("secondary") {
                options["secondary"] = secondary.clone();
            }
            let request = InvokeRequest {
                cmd: "run_tool".into(),
                callback: tauri::ipc::CallbackFn(0),
                error: tauri::ipc::CallbackFn(1),
                url: "tauri://localhost".parse().unwrap(),
                body: tauri::ipc::InvokeBody::Json(json!({
                    "tool": tool,
                    "input": case["input"],
                    "options": options
                })),
                headers: Default::default(),
                invoke_key: INVOKE_KEY.to_string(),
            };
            let response = get_ipc_response(&webview, request).and_then(|body| {
                body.deserialize::<String>()
                    .map_err(|error| json!(error.to_string()))
            });
            let matched = match (kind, &response) {
                ("error", Err(error)) => error.as_str().is_some_and(|message| {
                    !message.is_empty()
                        && expected_value
                            .as_str()
                            .is_some_and(|value| message.contains(value))
                }),
                ("equals", Ok(output)) => expected_value.as_str() == Some(output),
                ("contains", Ok(output)) => expected_value
                    .as_str()
                    .is_some_and(|value| output.contains(value)),
                ("json", Ok(output)) => serde_json::from_str::<Value>(output)
                    .is_ok_and(|value| value == *expected_value),
                ("regex", Ok(output)) => regex::Regex::new(expected_value.as_str().unwrap())
                    .unwrap()
                    .is_match(output),
                _ => false,
            };
            if !matched {
                failures.push(format!("case {index}: {tool}/{mode} expected {kind} {expected_value}, got {response:?}"));
            }
        }
        assert_eq!(tools.len(), 47, "catalog fixture coverage changed");
        assert!(
            failures.is_empty(),
            "{} failures in {} cases:\n{}",
            failures.len(),
            cases.len(),
            failures.join("\n")
        );
        eprintln!(
            "Tauri IPC: {} fixtures across {} tools passed",
            cases.len(),
            tools.len()
        );
    }

    #[test]
    fn saved_output_bytes_round_trip_text_and_binary_on_disk() {
        let directory = std::env::temp_dir().join(format!(
            "byteunpack-output-test-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&directory).unwrap();
        let text = "{\"message\":\"안녕하세요\"}\n";
        let text_path = directory.join("result.txt");
        std::fs::write(&text_path, output_bytes(text.into(), Some("utf8")).unwrap()).unwrap();
        assert_eq!(std::fs::read_to_string(text_path).unwrap(), text);

        let bytes = [0x89, b'P', b'N', b'G', 0, 0xff];
        let image_path = directory.join("result.png");
        let data_url = format!("data:image/png;base64,{}", STANDARD.encode(bytes));
        std::fs::write(&image_path, output_bytes(data_url, Some("base64")).unwrap()).unwrap();
        assert_eq!(std::fs::read(image_path).unwrap(), bytes);
        assert!(output_bytes("data:image/png,not-base64".into(), Some("base64")).is_err());
        assert!(output_bytes("x".repeat(24 * 1024 * 1024 + 1), Some("base64")).is_err());
        std::fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn output_encoding_distinguishes_text_and_image_data() {
        assert_eq!(output_bytes("YWJj".into(), None).unwrap(), b"YWJj");
        assert_eq!(output_bytes("YWJj".into(), Some("base64")).unwrap(), b"abc");
        assert_eq!(
            output_bytes("data:image/png;base64,YWJj".into(), Some("base64")).unwrap(),
            b"abc"
        );
        assert!(output_bytes("!invalid".into(), Some("base64")).is_err());
        assert!(output_bytes("abc".into(), Some("other")).is_err());
    }
}
