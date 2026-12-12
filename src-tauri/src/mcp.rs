use crate::{mcp_clients, mcp_server};
use serde::Serialize;
use std::{fs, io, path::PathBuf};
use tauri::{Manager, WebviewWindow};

#[derive(Serialize)]
pub(crate) struct Status {
    enabled: bool,
    command: PathBuf,
    clients: Vec<mcp_clients::ClientStatus>,
}

fn marker(identifier: &str) -> io::Result<PathBuf> {
    let directory = dirs::config_dir()
        .ok_or_else(|| io::Error::other("Configuration directory unavailable"))?;
    Ok(directory.join(identifier).join("mcp-enabled"))
}

pub(crate) fn serve(identifier: &str) -> io::Result<()> {
    let path = marker(identifier)?;
    mcp_server::serve(|| path.is_file())
}

fn settings(window: &WebviewWindow) -> Result<PathBuf, String> {
    if window.label() != "settings" {
        return Err("MCP configuration requires the settings window.".into());
    }
    marker(&window.config().identifier).map_err(|e| e.to_string())
}

fn status(path: PathBuf) -> Result<Status, String> {
    let command = std::env::current_exe().map_err(|e| e.to_string())?;
    Ok(Status {
        enabled: path.is_file(),
        clients: mcp_clients::clients(&command),
        command,
    })
}

#[tauri::command]
pub(crate) fn mcp_status(window: WebviewWindow) -> Result<Status, String> {
    status(settings(&window)?)
}

#[tauri::command]
pub(crate) fn set_mcp_enabled(window: WebviewWindow, enabled: bool) -> Result<Status, String> {
    let path = settings(&window)?;
    if enabled {
        fs::create_dir_all(path.parent().unwrap()).map_err(|e| e.to_string())?;
        match fs::File::create_new(&path) {
            Ok(_) => (),
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists && path.is_file() => (),
            Err(e) => return Err(e.to_string()),
        }
    } else if let Err(e) = fs::remove_file(&path) {
        if e.kind() != io::ErrorKind::NotFound {
            return Err(e.to_string());
        }
    }
    status(path)
}

#[tauri::command]
pub(crate) fn set_mcp_installed(
    window: WebviewWindow,
    id: String,
    installed: bool,
) -> Result<Status, String> {
    let path = settings(&window)?;
    let command = std::env::current_exe().map_err(|e| e.to_string())?;
    mcp_clients::set_installed(&id, installed, &command)?;
    status(path)
}
