mod drag;
mod file_associations;
mod fonts;
mod input_monitoring_settings;
mod mcp;
mod mcp_clients;
mod mcp_server;
mod native_language;
mod network;
mod node_runner;
#[cfg(target_os = "macos")]
mod quick_copy;
mod quick_panel;
#[cfg(target_os = "macos")]
mod quick_panel_macos;
#[cfg(target_os = "macos")]
mod quick_panel_position;
#[cfg(target_os = "macos")]
mod quick_panel_state;
#[cfg(target_os = "macos")]
mod relaunch;
mod release;
mod rust_runner;
mod shortcuts;
mod tool_commands;
mod updater;
mod window;
mod workspace_files;
mod workspace_ipc;
mod workspace_store;

#[cfg(target_os = "macos")]
use drag::install_mouse_monitor;
use drag::set_drag_regions;
use fonts::{installed_font_data, installed_font_families};
use release::{check_for_updates, open_github_repository, open_releases};
use shortcuts::{
    default_activation_shortcut, read_activation_shortcut, set_activation_shortcut,
    ActivationShortcutState, ACTIVATION_SHORTCUT_FILE,
};
use std::sync::Mutex;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Manager,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tool_commands::{run_tool, save_output};
use window::{open_settings, show_main, show_main_window};

pub fn run() {
    let context = tauri::generate_context!();
    if std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--mcp")) {
        if let Err(error) = mcp::serve(&context.config().identifier) {
            eprintln!("ByteUnpack MCP: {error}");
            std::process::exit(1);
        }
        return;
    }

    tauri::Builder::default()
        .manage(Mutex::new(ActivationShortcutState::default()))
        .manage(updater::UpdateState::default())
        .manage(network::NetworkState::default())
        .manage(quick_panel::QuickPanelState::default())
        .manage(rust_runner::RustRunnerState::default())
        .manage(workspace_files::WorkspaceFiles::default())
        .manage(workspace_ipc::WorkspaceDatabase::default())
        .manage(workspace_ipc::WorkspaceExit::default())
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
            tauri_plugin_window_state::Builder::new()
                .with_filter(|label| label == "main")
                .with_state_flags(window::state_flags())
                .build(),
        )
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
            workspace_ipc::install_quit_menu(app.handle())?;
            #[cfg(target_os = "macos")]
            install_mouse_monitor();
            #[cfg(target_os = "macos")]
            quick_panel::restore_shortcut(app.handle());
            let open = MenuItem::with_id(app, "open", "Open ByteUnpack", true, None::<&str>)?;
            let panel = MenuItem::with_id(app, "quick-panel", "Quick Panel", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit ByteUnpack", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &panel, &quit])?;
            app.manage(native_language::NativeMenu { open, panel, quit });
            let mut tray = TrayIconBuilder::new()
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "open" => show_main(app),
                    "quick-panel" => quick_panel::show_from_menu(app),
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
                if let tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) =
                    event
                {
                    workspace_files::enqueue(window.app_handle(), paths.clone());
                }
            }
            if matches!(window.label(), "main" | quick_panel::LABEL) {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            run_tool,
            mcp::mcp_status,
            mcp::set_mcp_enabled,
            mcp::set_mcp_installed,
            network::network_run,
            network::network_cancel,
            native_language::set_native_language,
            node_runner::node_runner_status,
            node_runner::node_runner_run,
            workspace_files::take_workspace_files,
            rust_runner::rust_runner_status,
            rust_runner::rust_runner_compile,
            rust_runner::rust_runner_cancel,
            set_drag_regions,
            open_settings,
            file_associations::list_default_file_apps,
            file_associations::set_default_file_app,
            check_for_updates,
            show_main_window,
            quick_panel::open_quick_panel,
            quick_panel::take_quick_panel_input,
            quick_panel::hide_quick_panel,
            quick_panel::quick_panel_appearance,
            quick_panel::set_quick_panel_transparency,
            quick_panel::quick_panel_shortcut_status,
            quick_panel::set_quick_panel_shortcut,
            input_monitoring_settings::open_input_monitoring_settings,
            updater::download_update,
            updater::cancel_update,
            updater::install_update,
            workspace_ipc::workspace_load_layout,
            workspace_ipc::workspace_load_tab,
            workspace_ipc::workspace_save,
            workspace_ipc::workspace_persistence_ready,
            workspace_ipc::workspace_flush_complete,
            open_releases,
            open_github_repository,
            save_output,
            set_activation_shortcut,
            installed_font_families,
            installed_font_data
        ])
        .build(context)
        .expect("failed to build ByteUnpack")
        .run(|app, event| {
            if let tauri::RunEvent::ExitRequested { code, api, .. } = &event {
                #[cfg(target_os = "macos")]
                quick_panel_macos::save_on_exit();
                workspace_ipc::flush_before_exit(app, *code, api);
            }
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = &event {
                let paths: Vec<_> = urls
                    .iter()
                    .filter_map(|url| url.to_file_path().ok())
                    .collect();
                if !paths.is_empty() {
                    workspace_files::enqueue(app, paths);
                    show_main(app);
                }
            }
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
