mod updater;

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

#[cfg(target_os = "macos")]
thread_local! {
    static DRAG_REGIONS: std::cell::RefCell<Option<(isize, Vec<DragRect>)>> =
        const { std::cell::RefCell::new(None) };
    static DRAG_STATE: std::cell::RefCell<Option<DragState>> =
        const { std::cell::RefCell::new(None) };
    static MOUSE_MONITOR: std::cell::RefCell<Option<objc2::rc::Retained<objc2::runtime::AnyObject>>> =
        const { std::cell::RefCell::new(None) };
}

#[cfg(target_os = "macos")]
#[derive(Clone)]
struct DragState {
    window: objc2::rc::Retained<objc2_app_kit::NSWindow>,
    mouse_origin: objc2_foundation::NSPoint,
    window_origin: objc2_foundation::NSPoint,
}

#[derive(Deserialize, Clone)]
struct DragRect {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

#[cfg(target_os = "macos")]
fn install_mouse_monitor() {
    use block2::RcBlock;
    use objc2_app_kit::{NSEvent, NSEventMask};
    let handler = RcBlock::new(|event: std::ptr::NonNull<NSEvent>| -> *mut NSEvent {
        let event_ref = unsafe { event.as_ref() };
        use objc2_app_kit::NSEventType;
        let kind = event_ref.r#type();
        if kind == NSEventType::LeftMouseUp {
            DRAG_STATE.with(|state| *state.borrow_mut() = None);
            return event.as_ptr();
        }
        if kind == NSEventType::LeftMouseDragged {
            let active = DRAG_STATE.with(|state| state.borrow().clone());
            if let Some(active) = active {
                let mouse = NSEvent::mouseLocation();
                active.window.setFrameOrigin(objc2_foundation::NSPoint::new(
                    active.window_origin.x + mouse.x - active.mouse_origin.x,
                    active.window_origin.y + mouse.y - active.mouse_origin.y,
                ));
            }
            return event.as_ptr();
        }
        DRAG_STATE.with(|state| *state.borrow_mut() = None);
        let Some(marker) = objc2::MainThreadMarker::new() else {
            return event.as_ptr();
        };
        let Some(window) = event_ref.window(marker) else {
            return event.as_ptr();
        };
        let location = event_ref.locationInWindow();
        let y = window.frame().size.height - location.y;
        let inside = DRAG_REGIONS.with(|saved| {
            let saved = saved.borrow();
            let Some((number, regions)) = saved.as_ref() else {
                return false;
            };
            *number == event_ref.windowNumber()
                && regions.iter().any(|rect| {
                    location.x >= rect.x
                        && location.x < rect.x + rect.width
                        && y >= rect.y
                        && y < rect.y + rect.height
                })
        });
        if inside && event_ref.clickCount() == 1 {
            let window_origin = window.frame().origin;
            let mouse_origin = NSEvent::mouseLocation();
            DRAG_STATE.with(|state| {
                *state.borrow_mut() = Some(DragState {
                    window,
                    mouse_origin,
                    window_origin,
                });
            });
        }
        event.as_ptr()
    });
    let monitor = unsafe {
        NSEvent::addLocalMonitorForEventsMatchingMask_handler(
            NSEventMask::LeftMouseDown | NSEventMask::LeftMouseDragged | NSEventMask::LeftMouseUp,
            &handler,
        )
    };
    MOUSE_MONITOR.with(|saved| *saved.borrow_mut() = monitor);
}

#[cfg(target_os = "macos")]
#[tauri::command]
async fn set_drag_regions(
    window: tauri::WebviewWindow,
    regions: Vec<DragRect>,
) -> Result<(), String> {
    let (sender, receiver) = tokio::sync::oneshot::channel();
    let scheduled = window.clone();
    window
        .run_on_main_thread(move || {
            let result = (|| {
                use objc2_app_kit::NSWindow;
                if scheduled.label() != "main" {
                    return Err("Only the workspace supports custom drag regions".to_string());
                }
                let pointer =
                    scheduled.ns_window().map_err(|error| error.to_string())? as *mut NSWindow;
                let native = unsafe { pointer.as_ref() }.ok_or("Window unavailable")?;
                DRAG_REGIONS
                    .with(|saved| *saved.borrow_mut() = Some((native.windowNumber(), regions)));
                Ok(())
            })();
            let _ = sender.send(result);
        })
        .map_err(|error| error.to_string())?;
    receiver.await.map_err(|error| error.to_string())?
}

#[cfg(not(target_os = "macos"))]
#[tauri::command]
async fn set_drag_regions(
    _window: tauri::WebviewWindow,
    _regions: Vec<DragRect>,
) -> Result<(), String> {
    Ok(())
}

const RELEASES_URL: &str = "https://github.com/eyedroot/byteunpack/releases";
const RELEASE_API: &str = "https://api.github.com/repos/eyedroot/byteunpack/releases/latest";
const ACTIVATION_SHORTCUT_FILE: &str = "activation-shortcut.json";

#[cfg(target_os = "macos")]
#[tauri::command]
fn installed_font_families() -> Result<Vec<String>, String> {
    use core_foundation::{array::CFArray, base::TCFType, string::CFString};

    #[link(name = "CoreText", kind = "framework")]
    extern "C" {
        fn CTFontManagerCopyAvailableFontFamilyNames() -> core_foundation::array::CFArrayRef;
    }

    let families = unsafe { CTFontManagerCopyAvailableFontFamilyNames() };
    if families.is_null() {
        return Err("Could not load installed font families".into());
    }
    let families: CFArray<CFString> = unsafe { CFArray::wrap_under_create_rule(families) };
    let mut names: Vec<String> = families.iter().map(|family| family.to_string()).collect();
    names.sort_unstable_by_key(|name| name.to_lowercase());
    names.dedup();
    Ok(names)
}

#[cfg(target_os = "macos")]
#[tauri::command]
async fn installed_font_data(family: String) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        use core_foundation::{
            base::{CFType, CFTypeRef, TCFType},
            string::{CFString, CFStringRef},
            url::{CFURLRef, CFURL},
        };
        use std::ffi::c_void;

        #[link(name = "CoreText", kind = "framework")]
        extern "C" {
            static kCTFontURLAttribute: CFStringRef;
            fn CTFontCreateWithName(
                name: CFStringRef,
                size: f64,
                matrix: *const c_void,
            ) -> CFTypeRef;
            fn CTFontCopyFamilyName(font: CFTypeRef) -> CFStringRef;
            fn CTFontCopyAttribute(font: CFTypeRef, attribute: CFStringRef) -> CFTypeRef;
        }

        let name = CFString::new(&family);
        let font = unsafe {
            let reference =
                CTFontCreateWithName(name.as_concrete_TypeRef(), 13.0, std::ptr::null());
            if reference.is_null() {
                return Ok(None);
            }
            CFType::wrap_under_create_rule(reference)
        };
        let matched_name = unsafe {
            let reference = CTFontCopyFamilyName(font.as_CFTypeRef());
            if reference.is_null() {
                return Ok(None);
            }
            CFString::wrap_under_create_rule(reference).to_string()
        };
        if !matched_name.eq_ignore_ascii_case(&family) {
            return Ok(None);
        }
        let path = unsafe {
            let reference = CTFontCopyAttribute(font.as_CFTypeRef(), kCTFontURLAttribute);
            if reference.is_null() {
                return Ok(None);
            }
            CFURL::wrap_under_create_rule(reference as CFURLRef).to_path()
        };
        let Some(path) = path else { return Ok(None) };
        use std::io::Read;
        const MAX_FONT_BYTES: u64 = 16 * 1024 * 1024;
        let file =
            std::fs::File::open(path).map_err(|error| format!("Could not open font: {error}"))?;
        if file
            .metadata()
            .map_err(|error| format!("Could not inspect font: {error}"))?
            .len()
            > MAX_FONT_BYTES
        {
            return Ok(None);
        }
        let mut bytes = Vec::new();
        file.take(MAX_FONT_BYTES + 1)
            .read_to_end(&mut bytes)
            .map_err(|error| format!("Could not read font: {error}"))?;
        if bytes.len() as u64 > MAX_FONT_BYTES {
            return Ok(None);
        }
        Ok(Some(STANDARD.encode(bytes)))
    })
    .await
    .map_err(|error| format!("Could not load font: {error}"))?
}

#[cfg(not(target_os = "macos"))]
#[tauri::command]
async fn installed_font_data(family: String) -> Result<Option<String>, String> {
    let _ = family;
    Ok(None)
}

#[cfg(not(target_os = "macos"))]
#[tauri::command]
fn installed_font_families() -> Result<Vec<String>, String> {
    Ok(Vec::new())
}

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
    #[cfg(target_os = "macos")]
    let primary = Modifiers::SUPER;
    #[cfg(not(target_os = "macos"))]
    let primary = Modifiers::CONTROL;
    Shortcut::new(Some(primary | Modifiers::SHIFT), Code::KeyU)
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
    notes: Option<String>,
    can_install: bool,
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
            notes: None,
            can_install: false,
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
        notes: None,
        can_install: false,
    })
}

#[tauri::command]
async fn check_for_updates(app: tauri::AppHandle) -> Result<UpdateStatus, String> {
    let current = app.package_info().version.to_string();
    if updater::SUPPORTED {
        match updater::check(&app, Duration::from_secs(10)).await {
            Ok(Some(update)) => {
                return Ok(UpdateStatus {
                    current,
                    latest: Some(format!("v{}", update.version)),
                    update_available: true,
                    release_url: Some(RELEASES_URL.to_owned()),
                    notes: update.body,
                    can_install: true,
                });
            }
            Ok(None) => {
                return update_status(
                    &current,
                    Some(LatestRelease {
                        tag_name: current.clone(),
                        prerelease: false,
                    }),
                );
            }
            Err(tauri_plugin_updater::Error::ReleaseNotFound) => {}
            Err(error) => return Err(format!("Could not check releases: {error}")),
        }
    }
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

#[tauri::command]
async fn show_main_window(app: tauri::AppHandle) {
    show_main(&app);
}

pub fn run() {
    tauri::Builder::default()
        .manage(Mutex::new(ActivationShortcutState::default()))
        .manage(updater::UpdateState::default())
        .plugin(
            tauri_plugin_updater::Builder::new()
                .default_version_comparator(|current, release| {
                    release.version.pre.is_empty() && release.version > current
                })
                .build(),
        )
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
            #[cfg(target_os = "macos")]
            install_mouse_monitor();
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
            set_drag_regions,
            open_settings,
            check_for_updates,
            show_main_window,
            updater::download_update,
            updater::cancel_update,
            updater::install_update,
            open_releases,
            save_output,
            set_activation_shortcut,
            installed_font_families,
            installed_font_data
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
    fn ipc_dispatches_run_tool_and_rejects_bad_commands_and_input() {
        use serde_json::json;
        use tauri::test::{get_ipc_response, mock_builder, mock_context, noop_assets, INVOKE_KEY};
        use tauri::webview::InvokeRequest;
        let app = mock_builder()
            .invoke_handler(tauri::generate_handler![run_tool, installed_font_families])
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

    #[cfg(target_os = "macos")]
    #[test]
    fn font_families_include_installed_monospace_fonts() {
        let names = installed_font_families().unwrap();
        assert!(names.iter().any(|name| name == "Menlo"));
        assert!(names.len() > 4);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn installed_font_data_resolves_known_families_and_rejects_paths() {
        let font = tauri::async_runtime::block_on(installed_font_data("Menlo".into()))
            .unwrap()
            .unwrap();
        assert!(STANDARD.decode(font).unwrap().len() > 1000);
        if std::fs::metadata("/System/Library/Fonts/Apple Color Emoji.ttc")
            .is_ok_and(|metadata| metadata.len() > 16 * 1024 * 1024)
        {
            assert!(tauri::async_runtime::block_on(installed_font_data(
                "Apple Color Emoji".into()
            ))
            .unwrap()
            .is_none());
        }
        assert!(
            tauri::async_runtime::block_on(installed_font_data("/etc/passwd".into()))
                .unwrap()
                .is_none()
        );
        if installed_font_families()
            .unwrap()
            .iter()
            .any(|name| name == "Geist Mono")
        {
            let custom_font =
                tauri::async_runtime::block_on(installed_font_data("Geist Mono".into()))
                    .unwrap()
                    .unwrap();
            assert!(STANDARD.decode(custom_font).unwrap().len() > 1000);
        }
    }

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
