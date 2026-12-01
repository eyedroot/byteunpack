use base64::{engine::general_purpose::STANDARD, Engine};
use byteunpack_core::RunOptions;
use serde::{Deserialize, Serialize};
use std::time::Duration;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Manager,
};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

const RELEASES_URL: &str = "https://github.com/eyedroot/byteunpack/releases";
const RELEASE_API: &str = "https://api.github.com/repos/eyedroot/byteunpack/releases/latest";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateStatus {
    current: String,
    latest: Option<String>,
    update_available: bool,
    release_url: Option<String>,
}

#[derive(Deserialize)]
struct LatestRelease {
    tag_name: String,
    prerelease: bool,
}

fn update_status(current: &str, latest: Option<LatestRelease>) -> Result<UpdateStatus, String> {
    let current_version = semver::Version::parse(current).map_err(|error| error.to_string())?;
    let Some(release) = latest else {
        return Ok(UpdateStatus {
            current: current.to_owned(),
            latest: None,
            update_available: false,
            release_url: None,
        });
    };
    let version = semver::Version::parse(release.tag_name.trim_start_matches('v'))
        .map_err(|error| format!("Invalid release version: {error}"))?;
    let update_available =
        !release.prerelease && version.pre.is_empty() && version > current_version;
    Ok(UpdateStatus {
        current: current.to_owned(),
        latest: Some(release.tag_name),
        update_available,
        release_url: Some(RELEASES_URL.to_owned()),
    })
}

#[tauri::command]
async fn check_for_updates(app: tauri::AppHandle) -> Result<UpdateStatus, String> {
    let current = app.package_info().version.to_string();
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent(format!("ByteUnpack/{current}"))
        .build()
        .map_err(|error| format!("Could not create update request: {error}"))?;
    let response = client
        .get(RELEASE_API)
        .send()
        .await
        .map_err(|error| format!("Could not check releases: {error}"))?;
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return update_status(&current, None);
    }
    let response = response
        .error_for_status()
        .map_err(|error| format!("Could not check releases: {error}"))?;
    if response
        .content_length()
        .is_some_and(|length| length > 1_000_000)
    {
        return Err("Release response is too large".into());
    }
    let body = response
        .bytes()
        .await
        .map_err(|error| format!("Could not read release: {error}"))?;
    if body.len() > 1_000_000 {
        return Err("Release response is too large".into());
    }
    let release: LatestRelease = serde_json::from_slice(&body)
        .map_err(|error| format!("Could not parse release: {error}"))?;
    update_status(&current, Some(release))
}

#[tauri::command]
fn open_releases() -> Result<(), String> {
    tauri_plugin_opener::open_url(RELEASES_URL, None::<&str>)
        .map_err(|error| format!("Could not open releases: {error}"))
}

#[tauri::command]
async fn open_settings(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("settings") {
        window.show().map_err(|error| error.to_string())?;
        window.set_focus().map_err(|error| error.to_string())?;
        return Ok(());
    }
    tauri::WebviewWindowBuilder::new(
        &app,
        "settings",
        tauri::WebviewUrl::App("index.html#settings".into()),
    )
    .title("ByteUnpack Settings")
    .inner_size(720.0, 620.0)
    .min_inner_size(600.0, 500.0)
    .build()
    .map_err(|error| format!("Could not open settings: {error}"))?;
    Ok(())
}

#[tauri::command]
async fn save_output(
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

fn output_bytes(content: String, encoding: Option<&str>) -> Result<Vec<u8>, String> {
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
async fn run_tool(tool: String, input: String, options: RunOptions) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        byteunpack_core::run_tool(&tool, &input, &options).map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

fn show_main(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

pub fn run() {
    let shortcut = Shortcut::new(Some(Modifiers::SUPER | Modifiers::SHIFT), Code::KeyU);
    tauri::Builder::default()
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, pressed, event| {
                    if pressed == &shortcut && event.state() == ShortcutState::Pressed {
                        show_main(app);
                    }
                })
                .build(),
        )
        .setup(move |app| {
            let open = MenuItem::with_id(app, "open", "Open ByteUnpack", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit ByteUnpack", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &quit])?;
            let mut tray = TrayIconBuilder::new()
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "open" => show_main(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if matches!(
                        event,
                        TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        }
                    ) {
                        show_main(tray.app_handle());
                    }
                });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;
            if let Err(error) = app.global_shortcut().register(shortcut) {
                eprintln!("Could not register global shortcut: {error}");
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            run_tool,
            open_settings,
            check_for_updates,
            open_releases,
            save_output
        ])
        .build(tauri::generate_context!())
        .expect("failed to build ByteUnpack")
        .run(|app, event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen {
                has_visible_windows: false,
                ..
            } = event
            {
                show_main(app);
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn update_status_compares_semantic_versions() {
        let empty = update_status("0.1.0", None).unwrap();
        assert!(!empty.update_available);
        assert!(empty.latest.is_none());
        let release = |tag: &str, prerelease| LatestRelease {
            tag_name: tag.into(),
            prerelease,
        };
        assert!(
            update_status("0.1.0", Some(release("v0.2.0", false)))
                .unwrap()
                .update_available
        );
        assert!(
            !update_status("0.2.0", Some(release("v0.1.9", false)))
                .unwrap()
                .update_available
        );
        assert!(
            !update_status("0.1.0", Some(release("v0.2.0-beta.1", true)))
                .unwrap()
                .update_available
        );
        assert!(update_status("0.1.0", Some(release("latest", false))).is_err());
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
