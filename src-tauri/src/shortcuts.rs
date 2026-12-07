use serde::{Deserialize, Serialize};
use std::{path::Path, sync::Mutex};
use tauri::Manager;
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut};

pub(super) const ACTIVATION_SHORTCUT_FILE: &str = "activation-shortcut.json";

#[derive(Serialize, Deserialize)]
struct ActivationShortcutConfig {
    shortcut: Option<String>,
}

#[derive(Default)]
pub(super) struct ActivationShortcutState {
    pub(super) configured: Option<Shortcut>,
    pub(super) registered: Option<Shortcut>,
}

pub(super) fn default_activation_shortcut() -> Shortcut {
    #[cfg(target_os = "macos")]
    let primary = Modifiers::SUPER;
    #[cfg(not(target_os = "macos"))]
    let primary = Modifiers::CONTROL;
    Shortcut::new(Some(primary | Modifiers::SHIFT), Code::KeyU)
}

pub(super) fn parse_activation_shortcut(
    shortcut: Option<&str>,
) -> Result<Option<Shortcut>, String> {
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

pub(super) fn read_activation_shortcut(path: &Path) -> Result<Option<Shortcut>, String> {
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

pub(super) fn write_activation_shortcut(
    path: &Path,
    shortcut: Option<Shortcut>,
) -> Result<(), String> {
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
pub(super) async fn set_activation_shortcut(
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
}
