use std::{sync::Mutex, time::Duration};

use serde::Serialize;
use tauri::{ipc::Channel, AppHandle, Manager, WebviewWindow};
use tauri_plugin_updater::{Error, Update, UpdaterExt};
use tokio::sync::oneshot;

pub(super) const SUPPORTED: bool = cfg!(all(target_os = "macos", target_arch = "aarch64"));

pub(super) async fn check(app: &AppHandle, timeout: Duration) -> Result<Option<Update>, Error> {
    app.updater_builder()
        .timeout(timeout)
        .build()?
        .check()
        .await
}

#[derive(Default)]
pub(super) struct UpdateState(Mutex<Option<Operation>>);

enum Operation {
    Downloading {
        request_id: String,
        _cancel: oneshot::Sender<()>,
    },
    Ready {
        request_id: String,
        update: Box<Update>,
        bytes: Vec<u8>,
    },
    Installing,
}

#[derive(Clone, Serialize)]
pub(super) struct Progress {
    downloaded: u64,
    total: Option<u64>,
}

#[derive(Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub(super) enum DownloadResult {
    Canceled,
    Changed { update: Option<crate::release::UpdateStatus> },
    Ready,
}

enum CheckedDownload {
    Changed(Option<crate::release::UpdateStatus>),
    Ready(Update, Vec<u8>),
}

fn ensure_main(window: &WebviewWindow) -> Result<(), String> {
    if !SUPPORTED || window.label() != "main" {
        return Err("In-app updates are unavailable in this window.".into());
    }
    Ok(())
}

#[tauri::command]
pub(super) async fn download_update(
    window: WebviewWindow,
    app: AppHandle,
    version: String,
    request_id: String,
    on_progress: Channel<Progress>,
) -> Result<DownloadResult, String> {
    ensure_main(&window)?;
    let expected = version.trim_start_matches('v');
    let state = app.state::<UpdateState>();
    let (cancel, canceled) = oneshot::channel();
    {
        let mut operation = state.0.lock().map_err(|error| error.to_string())?;
        if operation.is_some() {
            return Err("An update is already in progress.".into());
        }
        *operation = Some(Operation::Downloading {
            request_id: request_id.clone(),
            _cancel: cancel,
        });
    }

    let result = tokio::select! {
        biased;
        _ = canceled => return Ok(DownloadResult::Canceled),
        result = async {
            let update = check(&app, Duration::from_secs(300))
                .await
                .map_err(|error| format!("Could not check the update: {error}"))?;
            let Some(update) = update else {
                return Ok(CheckedDownload::Changed(None));
            };
            if update.version != expected {
                return Ok(CheckedDownload::Changed(Some(
                    crate::release::installable_update_status(&app.package_info().version.to_string(), &update),
                )));
            }
            if update.download_url.scheme() != "https" {
                return Err("The update download requires HTTPS.".into());
            }
            let mut downloaded = 0;
            let bytes = update
                .download(
                    |chunk, total| {
                        downloaded += chunk as u64;
                        let _ = on_progress.send(Progress { downloaded, total });
                    },
                    || {},
                )
                .await
                .map_err(|error| format!("Could not download or verify the update: {error}"))?;
            Ok::<_, String>(CheckedDownload::Ready(update, bytes))
        } => result,
    };

    let mut operation = state.0.lock().map_err(|error| error.to_string())?;
    if !matches!(operation.as_ref(), Some(Operation::Downloading { request_id: active, .. }) if active == &request_id)
    {
        return Ok(DownloadResult::Canceled);
    }
    *operation = None;
    let (update, bytes) = match result? {
        CheckedDownload::Changed(update) => return Ok(DownloadResult::Changed { update }),
        CheckedDownload::Ready(update, bytes) => (update, bytes),
    };
    *operation = Some(Operation::Ready {
        request_id,
        update: Box::new(update),
        bytes,
    });
    Ok(DownloadResult::Ready)
}

#[tauri::command]
pub(super) async fn cancel_update(window: WebviewWindow, request_id: String) -> Result<(), String> {
    ensure_main(&window)?;
    let state = window.state::<UpdateState>();
    let mut operation = state.0.lock().map_err(|error| error.to_string())?;
    if matches!(operation.as_ref(), Some(Operation::Downloading { request_id: active, .. } | Operation::Ready { request_id: active, .. }) if active == &request_id)
    {
        // Dropping the sender wakes the download task and drops its pending HTTP stream.
        *operation = None;
    }
    Ok(())
}

#[tauri::command]
pub(super) async fn install_update(
    window: WebviewWindow,
    app: AppHandle,
    request_id: String,
) -> Result<bool, String> {
    ensure_main(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<UpdateState>();
        let (update, bytes) = {
            let mut operation = state.0.lock().map_err(|error| error.to_string())?;
            match operation.replace(Operation::Installing) {
                Some(Operation::Ready {
                    request_id: active,
                    update,
                    bytes,
                }) if active == request_id => (update, bytes),
                previous => {
                    *operation = previous;
                    return Err("Download the update before installing it.".into());
                }
            }
        };
        #[cfg(target_os = "macos")]
        let relaunch = match crate::relaunch::app_bundle(&app)
            .and_then(|bundle| crate::relaunch::Relaunch::prepare(&bundle))
        {
            Ok(relaunch) => relaunch,
            Err(error) => {
                let mut operation = state.0.lock().map_err(|error| error.to_string())?;
                *operation = Some(Operation::Ready {
                    request_id,
                    update,
                    bytes,
                });
                return Err(format!("Could not prepare app restart: {error}"));
            }
        };
        if let Err(error) = update.install(&bytes) {
            let mut operation = state.0.lock().map_err(|error| error.to_string())?;
            *operation = Some(Operation::Ready {
                request_id,
                update,
                bytes,
            });
            return Err(format!("Could not install the update: {error}"));
        }
        #[cfg(target_os = "macos")]
        {
            if let Err(error) = relaunch.arm() {
                eprintln!("Update installed, but could not launch the restart helper: {error}");
                return Ok(false);
            }
            crate::workspace_ipc::approve_exit(&app);
            app.exit(0);
        }
        #[cfg(not(target_os = "macos"))]
        app.request_restart();
        Ok(true)
    })
    .await
    .map_err(|error| error.to_string())?
}
