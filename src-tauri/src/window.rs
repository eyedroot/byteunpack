use tauri::Manager;
use tauri_plugin_window_state::StateFlags;

pub(super) fn state_flags() -> StateFlags {
    StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED | StateFlags::FULLSCREEN
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn restores_window_geometry_without_restoring_visibility() {
        let flags = state_flags();
        assert!(flags.contains(StateFlags::SIZE | StateFlags::POSITION));
        assert!(flags.contains(StateFlags::MAXIMIZED | StateFlags::FULLSCREEN));
        assert!(!flags.contains(StateFlags::VISIBLE | StateFlags::DECORATIONS));
        assert!(!flags.intersects(StateFlags::VISIBLE | StateFlags::DECORATIONS));
    }
}

#[tauri::command]
pub(super) async fn open_settings(app: tauri::AppHandle) -> Result<(), String> {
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

pub(super) fn show_main(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

#[tauri::command]
pub(super) async fn show_main_window(app: tauri::AppHandle) {
    show_main(&app);
}
