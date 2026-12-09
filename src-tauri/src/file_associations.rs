use serde::Serialize;
use tauri::WebviewWindow;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DefaultFileApp {
    id: &'static str,
    extensions: &'static [&'static str],
    name: &'static str,
    default_app: Option<String>,
    is_default: bool,
    can_set_default: bool,
}

#[cfg(any(target_os = "macos", test))]
struct FileType {
    id: &'static str,
    extensions: &'static [&'static str],
    name: &'static str,
}

#[cfg(any(target_os = "macos", test))]
const FILE_TYPES: &[FileType] = &[
    FileType {
        id: "public.json",
        extensions: &[".json"],
        name: "JSON",
    },
    FileType {
        id: "public.comma-separated-values-text",
        extensions: &[".csv"],
        name: "CSV",
    },
    FileType {
        id: "public.tab-separated-values-text",
        extensions: &[".tsv"],
        name: "TSV",
    },
    FileType {
        id: "public.yaml",
        extensions: &[".yaml", ".yml"],
        name: "YAML",
    },
    FileType {
        id: "public.xml",
        extensions: &[".xml"],
        name: "XML",
    },
    FileType {
        id: "public.svg-image",
        extensions: &[".svg"],
        name: "SVG",
    },
    FileType {
        id: "public.css",
        extensions: &[".css"],
        name: "CSS",
    },
];

#[tauri::command]
pub(crate) async fn list_default_file_apps(
    window: WebviewWindow,
) -> Result<Vec<DefaultFileApp>, String> {
    if window.label() != "settings" {
        return Err("File associations are only available in Settings.".into());
    }
    #[cfg(target_os = "macos")]
    {
        let (sender, receiver) = tokio::sync::oneshot::channel();
        window
            .run_on_main_thread(move || {
                let _ = sender.send(macos::list());
            })
            .map_err(|error| error.to_string())?;
        receiver.await.map_err(|error| error.to_string())?
    }
    #[cfg(not(target_os = "macos"))]
    Ok(Vec::new())
}

#[tauri::command]
pub(crate) async fn set_default_file_app(window: WebviewWindow, id: String) -> Result<(), String> {
    if window.label() != "settings" {
        return Err("File associations are only available in Settings.".into());
    }
    #[cfg(target_os = "macos")]
    {
        static CHANGE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
        let file_type = FILE_TYPES
            .iter()
            .find(|file_type| file_type.id == id)
            .ok_or("This file type cannot be configured.")?;
        let _change = CHANGE
            .try_lock()
            .map_err(|_| "Another default app change is already in progress.")?;
        let (sender, receiver) = tokio::sync::oneshot::channel();
        window
            .run_on_main_thread(move || macos::set(file_type, sender))
            .map_err(|error| error.to_string())?;
        receiver.await.map_err(|error| error.to_string())?
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = id;
        Err("Default file associations are unavailable on this platform.".into())
    }
}

#[cfg(target_os = "macos")]
mod macos {
    use super::{DefaultFileApp, FileType, FILE_TYPES};
    use block2::RcBlock;
    use objc2_app_kit::NSWorkspace;
    use objc2_foundation::{NSBundle, NSError, NSString, NSURL};
    use objc2_uniform_type_identifiers::UTType;
    use std::{path::PathBuf, sync::Mutex};
    use tokio::sync::oneshot;

    fn bundle_url() -> Option<objc2::rc::Retained<NSURL>> {
        let bundle = NSBundle::mainBundle();
        let url = bundle.bundleURL();
        let is_app = url
            .pathExtension()
            .is_some_and(|value| value.to_string().eq_ignore_ascii_case("app"));
        (is_app && bundle.bundleIdentifier().is_some()).then_some(url)
    }

    fn path(url: &NSURL) -> Option<PathBuf> {
        let path = PathBuf::from(url.path()?.to_string());
        Some(std::fs::canonicalize(&path).unwrap_or(path))
    }

    fn matching_content_type(file_type: &FileType) -> Option<objc2::rc::Retained<UTType>> {
        let content_type = UTType::typeWithIdentifier(&NSString::from_str(file_type.id))?;
        file_type
            .extensions
            .iter()
            .all(|extension| {
                UTType::typeWithFilenameExtension(&NSString::from_str(&extension[1..]))
                    .is_some_and(|actual| actual.identifier().to_string() == file_type.id)
            })
            .then_some(content_type)
    }

    pub(super) fn list() -> Result<Vec<DefaultFileApp>, String> {
        let workspace = NSWorkspace::sharedWorkspace();
        let current_bundle = bundle_url();
        let bundle_path = current_bundle.as_ref().and_then(|url| path(url));
        Ok(FILE_TYPES
            .iter()
            .map(|file_type| {
                let content_type = matching_content_type(file_type);
                let handler = content_type.as_ref().and_then(|content_type| {
                    workspace.URLForApplicationToOpenContentType(content_type)
                });
                let handler_path = handler.as_ref().and_then(|url| path(url));
                let default_app = handler
                    .as_ref()
                    .and_then(|url| url.lastPathComponent())
                    .map(|component| {
                        let name = component.to_string();
                        name.strip_suffix(".app").unwrap_or(&name).to_owned()
                    });
                DefaultFileApp {
                    id: file_type.id,
                    extensions: file_type.extensions,
                    name: file_type.name,
                    default_app,
                    is_default: bundle_path.is_some() && bundle_path == handler_path,
                    can_set_default: current_bundle.is_some() && content_type.is_some(),
                }
            })
            .collect())
    }

    pub(super) fn set(file_type: &FileType, sender: oneshot::Sender<Result<(), String>>) {
        let result = || -> Result<_, String> {
            let content_type = matching_content_type(file_type)
                .ok_or("This file type is unavailable on this Mac.")?;
            let bundle = bundle_url()
                .ok_or("Open ByteUnpack from an installed app bundle to set a default app.")?;
            Ok((bundle, content_type))
        }();
        let (bundle, content_type) = match result {
            Ok(values) => values,
            Err(error) => {
                let _ = sender.send(Err(error));
                return;
            }
        };
        let pending = Mutex::new(Some(sender));
        let handler = RcBlock::new(move |error: *mut NSError| {
            let result = if error.is_null() {
                Ok(())
            } else {
                Err(unsafe { &*error }.localizedDescription().to_string())
            };
            if let Ok(mut pending) = pending.lock() {
                if let Some(sender) = pending.take() {
                    let _ = sender.send(result);
                }
            }
        });
        NSWorkspace::sharedWorkspace()
            .setDefaultApplicationAtURL_toOpenContentType_completionHandler(
                &bundle,
                &content_type,
                Some(&handler),
            );
    }
}

#[cfg(test)]
mod tests {
    use super::FILE_TYPES;
    use std::collections::HashSet;

    #[test]
    fn file_types_match_explicit_bundle_content_types() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.macos.conf.json")).unwrap();
        let associations = config["bundle"]["fileAssociations"].as_array().unwrap();
        let mut ids = HashSet::new();
        let mut extensions = HashSet::new();
        for file_type in FILE_TYPES {
            assert!(ids.insert(file_type.id));
            for extension in file_type.extensions {
                assert!(extensions.insert(*extension));
                assert!(
                    associations.iter().any(|entry| {
                        entry["contentTypes"]
                            .as_array()
                            .is_some_and(|types| types.iter().any(|id| id == file_type.id))
                            && entry["ext"].as_array().is_some_and(|items| {
                                items.iter().any(|item| item == &extension[1..])
                            })
                    }),
                    "Missing {} for {extension}",
                    file_type.id
                );
            }
        }
        assert!(!extensions.contains(".ts"));
    }
}
