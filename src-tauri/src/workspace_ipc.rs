use std::{sync::Mutex, time::Duration};

use tauri::{AppHandle, Emitter, ExitRequestApi, Manager, WebviewWindow};
use tauri_plugin_dialog::DialogExt;
use tokio::sync::oneshot;

use crate::workspace_store::{PersistedTab, WorkspaceLayout, WorkspaceSave, WorkspaceStore};

#[derive(Default)]
pub(super) struct WorkspaceDatabase(Mutex<Option<WorkspaceStore>>);

async fn database<T: Send + 'static>(
    window: WebviewWindow,
    operation: impl FnOnce(&mut WorkspaceStore) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    ensure_main(&window)?;
    let app = window.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<WorkspaceDatabase>();
        let mut store = state.0.lock().map_err(|error| error.to_string())?;
        if store.is_none() {
            let directory = app
                .path()
                .app_data_dir()
                .map_err(|error| error.to_string())?
                .join("workspace");
            if !directory.exists() {
                let mut create = std::fs::DirBuilder::new();
                create.recursive(true);
                #[cfg(unix)]
                {
                    use std::os::unix::fs::DirBuilderExt;
                    create.mode(0o700);
                }
                create
                    .create(&directory)
                    .map_err(|error| error.to_string())?;
            }
            *store = Some(WorkspaceStore::open(&directory.join("workspace.sqlite"))?);
        }
        operation(store.as_mut().expect("workspace store was opened"))
    })
    .await
    .map_err(|error| error.to_string())?
}

fn ensure_main(window: &WebviewWindow) -> Result<(), String> {
    if window.label() == "main" {
        Ok(())
    } else {
        Err("Workspace storage is only available to the main window.".into())
    }
}

#[tauri::command]
pub(super) async fn workspace_load_layout(
    window: WebviewWindow,
) -> Result<Option<WorkspaceLayout>, String> {
    database(window, |store| store.load_layout()).await
}

#[tauri::command]
pub(super) async fn workspace_load_tab(
    window: WebviewWindow,
    id: String,
) -> Result<Option<PersistedTab>, String> {
    database(window, move |store| store.load_tab(&id)).await
}

#[tauri::command]
pub(super) async fn workspace_save(
    window: WebviewWindow,
    request: WorkspaceSave,
) -> Result<(), String> {
    database(window, move |store| store.save(request)).await
}

#[derive(Default)]
pub(super) struct WorkspaceExit(Mutex<ExitState>);

#[derive(Default)]
struct ExitState {
    ready: bool,
    approved: bool,
    next_id: u32,
    pending: Option<FlushRequest>,
}

struct FlushRequest {
    id: u32,
    response: Option<oneshot::Sender<Result<(), String>>>,
}

#[cfg(target_os = "macos")]
pub(super) fn install_quit_menu(app: &AppHandle) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem, MenuItemKind};

    let menu = Menu::default(app)?;
    let Some(MenuItemKind::Submenu(application_menu)) = menu.items()?.into_iter().next() else {
        return Err(tauri::Error::UnexpectedMenuKind);
    };
    let quit_index = application_menu
        .items()?
        .len()
        .checked_sub(1)
        .ok_or(tauri::Error::UnexpectedMenuKind)?;
    // Cocoa's built-in Quit skips ExitRequested, so route this item through Tauri.
    application_menu.remove_at(quit_index)?;
    application_menu.append(&MenuItem::with_id(
        app,
        "workspace-quit",
        format!("Quit {}", app.package_info().name),
        true,
        Some("CmdOrCtrl+Q"),
    )?)?;
    app.set_menu(menu)?;
    app.on_menu_event(|app, event| {
        if event.id().as_ref() == "workspace-quit" {
            app.exit(0);
        }
    });
    Ok(())
}

#[cfg(target_os = "macos")]
pub(super) fn approve_exit(app: &AppHandle) {
    let state = app.state::<WorkspaceExit>();
    let mut state = state
        .0
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    state.approved = true;
}

#[tauri::command]
pub(super) fn workspace_persistence_ready(window: WebviewWindow) -> Result<(), String> {
    ensure_main(&window)?;
    window
        .state::<WorkspaceExit>()
        .0
        .lock()
        .map_err(|e| e.to_string())?
        .ready = true;
    Ok(())
}

#[tauri::command]
pub(super) fn workspace_flush_complete(
    window: WebviewWindow,
    request_id: u32,
    error: Option<String>,
) -> Result<(), String> {
    ensure_main(&window)?;
    let state = window.state::<WorkspaceExit>();
    let mut state = state.0.lock().map_err(|e| e.to_string())?;
    if let Some(request) = state
        .pending
        .as_mut()
        .filter(|request| request.id == request_id)
    {
        if let Some(response) = request.response.take() {
            let _ = response.send(error.map_or(Ok(()), Err));
        }
    }
    Ok(())
}

pub(super) fn flush_before_exit(app: &AppHandle, code: Option<i32>, api: &ExitRequestApi) {
    // Tauri cannot defer a restart here. The update dialog flushes before starting installation.
    if code == Some(tauri::RESTART_EXIT_CODE) {
        return;
    }
    let state = app.state::<WorkspaceExit>();
    let (request_id, flushed) = {
        let Ok(mut state) = state.0.lock() else {
            return;
        };
        if !state.ready || state.approved || app.get_webview_window("main").is_none() {
            return;
        }
        api.prevent_exit();
        if state.pending.is_some() {
            return;
        }
        let (response, flushed) = oneshot::channel();
        state.next_id = state.next_id.wrapping_add(1);
        let request_id = state.next_id;
        state.pending = Some(FlushRequest {
            id: request_id,
            response: Some(response),
        });
        (request_id, flushed)
    };

    let sent = app.emit_to("main", "workspace-flush-request", request_id);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let result = match sent {
            Ok(()) => match tokio::time::timeout(Duration::from_secs(15), flushed).await {
                Ok(Ok(result)) => result,
                _ => Err("Timed out waiting for the workspace to save.".into()),
            },
            Err(error) => Err(error.to_string()),
        };
        let state = app.state::<WorkspaceExit>();
        if let Ok(mut state) = state.0.lock() {
            state.pending = None;
            state.approved = result.is_ok();
        }
        match result {
            Ok(()) => app.exit(code.unwrap_or(0)),
            Err(error) => {
                super::show_main(&app);
                app.dialog()
                    .message(format!("ByteUnpack stayed open because it could not finish saving tabs.\n\n{error}"))
                    .title("Could not save tabs")
                    .show(|_| {});
            }
        }
    });
}
