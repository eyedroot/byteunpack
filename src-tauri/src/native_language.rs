use serde::Deserialize;
use tauri::{menu::MenuItem, Manager, WebviewWindow, Wry};

pub(crate) struct NativeMenu {
    pub(crate) open: MenuItem<Wry>,
    pub(crate) panel: MenuItem<Wry>,
    pub(crate) quit: MenuItem<Wry>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Labels {
    open: String,
    panel: String,
    quit: String,
    settings: String,
    panel_title: String,
}

#[derive(Deserialize)]
struct Catalog {
    #[cfg(target_os = "macos")]
    direction: String,
    native: Labels,
}

fn catalog(locale: &str) -> Option<Catalog> {
    let source = match locale {
        "en" => include_str!("../../src/locales/en.json"),
        "ko" => include_str!("../../src/locales/ko.json"),
        "ja" => include_str!("../../src/locales/ja.json"),
        "zh-Hans" => include_str!("../../src/locales/zh-Hans.json"),
        "zh-Hant" => include_str!("../../src/locales/zh-Hant.json"),
        "ar" => include_str!("../../src/locales/ar.json"),
        _ => return None,
    };
    serde_json::from_str(source).ok()
}

#[tauri::command]
pub(crate) async fn set_native_language(
    window: WebviewWindow,
    locale: String,
) -> Result<(), String> {
    if !matches!(window.label(), "main" | "settings" | "quick-panel") {
        return Err("This action is unavailable in this window.".into());
    }
    let catalog = catalog(&locale).ok_or("Unsupported language.")?;
    let labels = catalog.native;
    let app = window.app_handle();
    let menu = app.state::<NativeMenu>();
    menu.open
        .set_text(&labels.open)
        .map_err(|error| error.to_string())?;
    menu.panel
        .set_text(&labels.panel)
        .map_err(|error| error.to_string())?;
    menu.quit
        .set_text(&labels.quit)
        .map_err(|error| error.to_string())?;
    if let Some(settings) = app.get_webview_window("settings") {
        settings
            .set_title(&labels.settings)
            .map_err(|error| error.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        use tauri::menu::MenuItemKind;
        if let Some(menu) = app.menu() {
            for item in menu.items().map_err(|error| error.to_string())? {
                if let MenuItemKind::Submenu(submenu) = item {
                    if let Some(MenuItemKind::MenuItem(quit)) = submenu.get("workspace-quit") {
                        quit.set_text(&labels.quit)
                            .map_err(|error| error.to_string())?;
                        break;
                    }
                }
            }
        }
        let (sender, receiver) = tokio::sync::oneshot::channel();
        window
            .run_on_main_thread(move || {
                crate::quick_panel_macos::set_language(
                    catalog.direction == "rtl",
                    &labels.panel_title,
                );
                let _ = sender.send(());
            })
            .map_err(|error| error.to_string())?;
        receiver.await.map_err(|error| error.to_string())?;
    }
    #[cfg(not(target_os = "macos"))]
    if let Some(panel) = app.get_webview_window("quick-panel") {
        panel
            .set_title(&labels.panel_title)
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::catalog;

    #[test]
    fn supported_locales_have_nonempty_native_labels() {
        for locale in ["en", "ko", "ja", "zh-Hans", "zh-Hant", "ar"] {
            let catalog = catalog(locale).expect("supported locale");
            #[cfg(target_os = "macos")]
            assert_eq!(
                catalog.direction,
                if locale == "ar" { "rtl" } else { "ltr" }
            );
            let labels = catalog.native;
            assert!(!labels.open.is_empty());
            assert!(!labels.panel.is_empty());
            assert!(!labels.quit.is_empty());
            assert!(!labels.settings.is_empty());
            assert!(!labels.panel_title.is_empty());
        }
        assert!(catalog("unknown").is_none());
    }
}
