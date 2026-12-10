use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};

use serde::Serialize;
#[cfg(not(target_os = "macos"))]
use tauri::PhysicalPosition;
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

pub(super) const LABEL: &str = "quick-panel";
const ROUTE: &str = "index.html#quick-panel";
const INPUT_CHANGED: &str = "quick-panel-input";
#[cfg(target_os = "macos")]
const ENABLED_FILE: &str = "quick-panel-copy-enabled";

#[derive(Default)]
pub(super) struct QuickPanelState {
    pending: Mutex<Option<String>>,
    desired: AtomicBool,
    listening: AtomicBool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ShortcutStatus {
    supported: bool,
    enabled: bool,
    permitted: bool,
    listening: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct QuickPanelAppearance {
    transparent: bool,
    transparency_supported: bool,
}

fn show(app: &AppHandle, input: Option<String>) -> Result<(), String> {
    let window = match app.get_webview_window(LABEL) {
        Some(window) => window,
        None => tauri::WebviewWindowBuilder::new(app, LABEL, tauri::WebviewUrl::App(ROUTE.into()))
            .title("ByteUnpack Quick Panel")
            .inner_size(680.0, 480.0)
            .min_inner_size(410.0, 340.0)
            .decorations(false)
            .always_on_top(true)
            .visible_on_all_workspaces(true)
            .visible(false)
            .build()
            .map_err(|error| error.to_string())?,
    };
    if input.is_some() {
        let state = app.state::<QuickPanelState>();
        *state.pending.lock().map_err(|error| error.to_string())? = input;
        window
            .emit(INPUT_CHANGED, ())
            .map_err(|error| error.to_string())?;
    }
    #[cfg(target_os = "macos")]
    return crate::quick_panel_macos::show(&window);
    #[cfg(not(target_os = "macos"))]
    if !window.is_visible().unwrap_or(false) {
        place_at_pointer_monitor(app, &window);
    }
    #[cfg(not(target_os = "macos"))]
    {
        window.show().map_err(|error| error.to_string())?;
        window.set_focus().map_err(|error| error.to_string())
    }
}

#[cfg(not(target_os = "macos"))]
fn place_at_pointer_monitor(app: &AppHandle, window: &WebviewWindow) {
    let monitor = app
        .cursor_position()
        .ok()
        .and_then(|point| app.monitor_from_point(point.x, point.y).ok().flatten());
    if let (Some(monitor), Ok(size)) = (monitor, window.outer_size()) {
        let area = monitor.work_area();
        let x = area.position.x + area.size.width.saturating_sub(size.width) as i32 / 2;
        let y = area.position.y + area.size.height.saturating_sub(size.height) as i32 / 3;
        let _ = window.set_position(PhysicalPosition::new(x, y));
    } else {
        let _ = window.center();
    }
}

pub(super) fn show_from_menu(app: &AppHandle) {
    let owner = app.clone();
    if let Err(error) = app.run_on_main_thread(move || {
        if let Err(error) = show(&owner, None) {
            eprintln!("Could not open Quick Panel: {error}");
        }
    }) {
        eprintln!("Could not schedule Quick Panel: {error}");
    }
}

#[cfg(target_os = "macos")]
pub(super) fn show_with_input(app: &AppHandle, input: String) {
    let app = app.clone();
    let on_main = app.clone();
    let scheduled = app.run_on_main_thread(move || {
        let state = on_main.state::<QuickPanelState>();
        let already_focused = crate::quick_panel_macos::is_focused();
        if state.listening.load(Ordering::Relaxed) && !already_focused {
            if let Err(error) = show(&on_main, Some(input)) {
                eprintln!("Could not show copied text in Quick Panel: {error}");
            }
        }
    });
    if let Err(error) = scheduled {
        eprintln!("Could not schedule Quick Panel: {error}");
    }
}

fn ensure_window(window: &WebviewWindow, label: &str) -> Result<(), String> {
    if window.label() == label {
        Ok(())
    } else {
        Err("This action is unavailable in this window.".into())
    }
}

#[tauri::command]
pub(super) async fn open_quick_panel(app: AppHandle) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    return with_main_thread(app, |app| show(app, None)).await;
    #[cfg(not(target_os = "macos"))]
    show(&app, None)
}

#[tauri::command]
pub(super) fn take_quick_panel_input(window: WebviewWindow) -> Result<Option<String>, String> {
    ensure_window(&window, LABEL)?;
    let state = window.state::<QuickPanelState>();
    let mut pending = state.pending.lock().map_err(|error| error.to_string())?;
    Ok(pending.take())
}

#[tauri::command]
pub(super) async fn hide_quick_panel(window: WebviewWindow) -> Result<(), String> {
    ensure_window(&window, LABEL)?;
    #[cfg(target_os = "macos")]
    return with_main_thread(window.app_handle().clone(), |_| {
        crate::quick_panel_macos::hide()
    })
    .await;
    #[cfg(not(target_os = "macos"))]
    window.hide().map_err(|error| error.to_string())
}

#[cfg(target_os = "macos")]
fn config_path(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    app.path()
        .app_config_dir()
        .map(|directory| directory.join(ENABLED_FILE))
        .map_err(|error| error.to_string())
}

#[cfg(target_os = "macos")]
fn apply_shortcut(app: &AppHandle, request_permission: bool) -> Result<ShortcutStatus, String> {
    let state = app.state::<QuickPanelState>();
    let enabled = state.desired.load(Ordering::Relaxed);
    let mut permitted = crate::quick_copy::permission_granted();
    if request_permission && enabled && !permitted {
        permitted = crate::quick_copy::request_permission();
    }
    let listening = crate::quick_copy::set_enabled(app, enabled && permitted);
    state
        .listening
        .store(matches!(listening, Ok(true)), Ordering::Relaxed);
    Ok(ShortcutStatus {
        supported: true,
        enabled,
        permitted,
        listening: listening?,
    })
}

#[cfg(target_os = "macos")]
pub(super) fn restore_shortcut(app: &AppHandle) {
    let status = config_path(app).and_then(|path| {
        let enabled = path.try_exists().map_err(|error| error.to_string())?;
        app.state::<QuickPanelState>()
            .desired
            .store(enabled, Ordering::Relaxed);
        apply_shortcut(app, false)
    });
    if let Err(error) = status {
        eprintln!("Could not restore the Quick Panel shortcut: {error}");
    }
}

#[cfg(not(target_os = "macos"))]
fn unsupported_shortcut_status() -> ShortcutStatus {
    ShortcutStatus {
        supported: false,
        enabled: false,
        permitted: false,
        listening: false,
    }
}

#[cfg(target_os = "macos")]
async fn with_main_thread<T: Send + 'static>(
    app: AppHandle,
    operation: impl FnOnce(&AppHandle) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let (send, receive) = tokio::sync::oneshot::channel();
    let owner = app.clone();
    app.run_on_main_thread(move || {
        let _ = send.send(operation(&owner));
    })
    .map_err(|error| error.to_string())?;
    receive.await.map_err(|error| error.to_string())?
}

#[tauri::command]
pub(super) async fn quick_panel_appearance(
    window: WebviewWindow,
) -> Result<QuickPanelAppearance, String> {
    ensure_window(&window, "settings")?;
    #[cfg(target_os = "macos")]
    return with_main_thread(window.app_handle().clone(), |app| {
        Ok(QuickPanelAppearance {
            transparent: crate::quick_panel_macos::transparency(app)?,
            transparency_supported: true,
        })
    })
    .await;
    #[cfg(not(target_os = "macos"))]
    Ok(QuickPanelAppearance {
        transparent: false,
        transparency_supported: false,
    })
}

#[tauri::command]
pub(super) async fn set_quick_panel_transparency(
    window: WebviewWindow,
    enabled: bool,
) -> Result<QuickPanelAppearance, String> {
    ensure_window(&window, "settings")?;
    #[cfg(target_os = "macos")]
    return with_main_thread(window.app_handle().clone(), move |app| {
        crate::quick_panel_macos::set_transparency(app, enabled)?;
        Ok(QuickPanelAppearance {
            transparent: enabled,
            transparency_supported: true,
        })
    })
    .await;
    #[cfg(not(target_os = "macos"))]
    {
        let _ = enabled;
        Err("Quick Panel transparency is unavailable on this platform.".into())
    }
}

#[tauri::command]
pub(super) async fn quick_panel_shortcut_status(
    window: WebviewWindow,
) -> Result<ShortcutStatus, String> {
    ensure_window(&window, "settings")?;
    #[cfg(target_os = "macos")]
    return with_main_thread(window.app_handle().clone(), |app| {
        apply_shortcut(app, false)
    })
    .await;
    #[cfg(not(target_os = "macos"))]
    Ok(unsupported_shortcut_status())
}

#[tauri::command]
pub(super) async fn set_quick_panel_shortcut(
    window: WebviewWindow,
    enabled: bool,
) -> Result<ShortcutStatus, String> {
    ensure_window(&window, "settings")?;
    #[cfg(target_os = "macos")]
    {
        let app = window.app_handle().clone();
        let path = config_path(&app)?;
        if enabled {
            if let Some(directory) = path.parent() {
                std::fs::create_dir_all(directory).map_err(|error| error.to_string())?;
            }
            std::fs::write(path, b"enabled\n").map_err(|error| error.to_string())?;
        } else if let Err(error) = std::fs::remove_file(path) {
            if error.kind() != std::io::ErrorKind::NotFound {
                return Err(error.to_string());
            }
        }
        with_main_thread(app, move |app| {
            app.state::<QuickPanelState>()
                .desired
                .store(enabled, Ordering::Relaxed);
            apply_shortcut(app, true)
        })
        .await
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = enabled;
        Ok(unsupported_shortcut_status())
    }
}
