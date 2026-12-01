use base64::{engine::general_purpose::STANDARD, Engine};
use byteunpack_core::RunOptions;
use serde::{Deserialize, Serialize};
use std::{path::Path, sync::Mutex, time::Duration};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Manager,
};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

const RELEASES_URL: &str = "https://github.com/eyedroot/byteunpack/releases";
const RELEASE_API: &str = "https://api.github.com/repos/eyedroot/byteunpack/releases/latest";
const ACTIVATION_SHORTCUT_FILE: &str = "activation-shortcut.json";

#[derive(Serialize, Deserialize)]
struct ActivationShortcutConfig {
    shortcut: Option<String>,
}

#[derive(Default)]
struct ActivationShortcutState {
    configured: Option<Shortcut>,
    registered: Option<Shortcut>,
}

fn default_activation_shortcut() -> Shortcut {
    Shortcut::new(Some(Modifiers::SUPER | Modifiers::SHIFT), Code::KeyU)
}

fn parse_activation_shortcut(shortcut: Option<&str>) -> Result<Option<Shortcut>, String> {
    shortcut
        .map(|value| {
            let parsed: Shortcut = value
                .parse()
                .map_err(|error| format!("Invalid shortcut: {error}"))?;
            if !parsed
                .mods
                .intersects(Modifiers::SUPER | Modifiers::CONTROL | Modifiers::ALT)
            {
                return Err("Use Command, Control, or Option in the global shortcut".into());
            }
            Ok(parsed)
        })
        .transpose()
}

fn read_activation_shortcut(path: &Path) -> Result<Option<Shortcut>, String> {
    match std::fs::read(path) {
        Ok(contents) => {
            let config: ActivationShortcutConfig = serde_json::from_slice(&contents)
                .map_err(|error| format!("Could not read the activation shortcut: {error}"))?;
            parse_activation_shortcut(config.shortcut.as_deref())
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            Ok(Some(default_activation_shortcut()))
        }
        Err(error) => Err(format!("Could not read the activation shortcut: {error}")),
    }
}

fn write_activation_shortcut(path: &Path, shortcut: Option<Shortcut>) -> Result<(), String> {
    let parent = path.parent().ok_or("Invalid settings path")?;
    std::fs::create_dir_all(parent)
        .map_err(|error| format!("Could not create the settings directory: {error}"))?;
    let config = ActivationShortcutConfig {
        shortcut: shortcut.map(|value| value.to_string()),
    };
    let contents =
        serde_json::to_vec(&config).map_err(|error| format!("Could not save shortcut: {error}"))?;
    let temporary = path.with_extension(format!("{}.tmp", std::process::id()));
    std::fs::write(&temporary, contents)
        .map_err(|error| format!("Could not save shortcut: {error}"))?;
    if let Err(error) = std::fs::rename(&temporary, path) {
        let _ = std::fs::remove_file(&temporary);
        return Err(format!("Could not save shortcut: {error}"));
    }
    Ok(())
}

#[tauri::command]
async fn set_activation_shortcut(
    app: tauri::AppHandle,
    shortcut: Option<String>,
) -> Result<(), String> {
    let next = parse_activation_shortcut(shortcut.as_deref())?;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Mutex<ActivationShortcutState>>();
        let mut state = state
            .lock()
            .map_err(|_| "Could not access the shortcut settings")?;
        if state.registered == next && state.configured == next {
            return Ok(());
        }
        let config_path = app
            .path()
            .app_config_dir()
            .map_err(|error| error.to_string())?
            .join(ACTIVATION_SHORTCUT_FILE);
        let next_to_register = next.filter(|value| Some(*value) != state.registered);
        if let Some(value) = next_to_register {
            app.global_shortcut().register(value).map_err(|error| {
                format!("Could not register the shortcut. It may be in use: {error}")
            })?;
        }

        if let Err(error) = write_activation_shortcut(&config_path, next) {
            if let Some(value) = next_to_register {
                let _ = app.global_shortcut().unregister(value);
            }
            return Err(error);
        }
        let previous = state.registered.filter(|value| Some(*value) != next);
        if let Some(value) = previous {
            if let Err(error) = app.global_shortcut().unregister(value) {
                let restore = write_activation_shortcut(&config_path, state.configured);
                if let Some(value) = next_to_register {
                    let _ = app.global_shortcut().unregister(value);
                }
                return Err(match restore {
                    Ok(()) => format!("Could not remove the previous shortcut: {error}"),
                    Err(restore_error) => {
                        format!("Could not remove the previous shortcut: {error}. {restore_error}")
                    }
                });
            }
        }
        state.configured = next;
        state.registered = next;
        Ok(())
    })
    .await
    .map_err(|error| format!("Could not update the shortcut: {error}"))?
}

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
    tauri::Builder::default()
        .manage(Mutex::new(ActivationShortcutState::default()))
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, _pressed, event| {
                    if event.state() == ShortcutState::Pressed {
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
            let configured = app
                .path()
                .app_config_dir()
                .map_err(|error| error.to_string())
                .and_then(|path| read_activation_shortcut(&path.join(ACTIVATION_SHORTCUT_FILE)))
                .unwrap_or_else(|error| {
                    eprintln!("{error}");
                    Some(default_activation_shortcut())
                });
            let registered =
                configured.and_then(|shortcut| match app.global_shortcut().register(shortcut) {
                    Ok(()) => Some(shortcut),
                    Err(error) => {
                        eprintln!("Could not register the activation shortcut: {error}");
                        None
                    }
                });
            if let Ok(mut state) = app.state::<Mutex<ActivationShortcutState>>().lock() {
                state.configured = configured;
                state.registered = registered;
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
            save_output,
            set_activation_shortcut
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
    fn activation_shortcut_parsing_supports_physical_keys_and_requires_modifier() {
        assert_eq!(
            parse_activation_shortcut(Some("Super+Shift+KeyU")).unwrap(),
            Some(default_activation_shortcut())
        );
        assert_eq!(
            parse_activation_shortcut(Some("Control+Alt+Digit1")).unwrap(),
            Some(Shortcut::new(
                Some(Modifiers::CONTROL | Modifiers::ALT),
                Code::Digit1
            ))
        );
        assert!(parse_activation_shortcut(None).unwrap().is_none());
        assert!(parse_activation_shortcut(Some("KeyU")).is_err());
        assert!(parse_activation_shortcut(Some("Shift+KeyU")).is_err());
        assert!(parse_activation_shortcut(Some("Super+Shift+NoSuchKey")).is_err());
    }

    #[test]
    fn activation_shortcut_configuration_round_trips_and_defaults() {
        let directory = std::env::temp_dir().join(format!(
            "byteunpack-shortcut-test-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let path = directory.join(ACTIVATION_SHORTCUT_FILE);
        assert_eq!(
            read_activation_shortcut(&path).unwrap(),
            Some(default_activation_shortcut())
        );
        let custom = parse_activation_shortcut(Some("Control+Alt+Digit1")).unwrap();
        write_activation_shortcut(&path, custom).unwrap();
        assert_eq!(read_activation_shortcut(&path).unwrap(), custom);
        write_activation_shortcut(&path, None).unwrap();
        assert_eq!(read_activation_shortcut(&path).unwrap(), None);
        std::fs::write(&path, b"not json").unwrap();
        assert!(read_activation_shortcut(&path).is_err());
        std::fs::remove_dir_all(directory).unwrap();
    }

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
