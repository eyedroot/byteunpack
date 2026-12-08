use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Serialize;
use std::{
    collections::VecDeque,
    fs::{File, OpenOptions},
    io::Read,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};

const MAX_FILE_SIZE: u64 = 12 * 1024 * 1024;
const MAX_BATCH_SIZE: usize = 4;

#[derive(Default)]
pub(crate) struct WorkspaceFiles(Mutex<VecDeque<PathBuf>>);

#[derive(Serialize)]
pub(crate) struct WorkspaceFile {
    name: String,
    input: Option<String>,
    kind: Option<&'static str>,
    error: Option<String>,
}

pub(crate) fn enqueue(app: &AppHandle, paths: Vec<PathBuf>) {
    let state = app.state::<WorkspaceFiles>();
    let Ok(mut queue) = state.0.lock() else {
        return;
    };
    queue.extend(paths);
    drop(queue);
    let _ = app.emit_to("main", "workspace-files", ());
}

#[tauri::command]
pub(crate) async fn take_workspace_files(
    window: WebviewWindow,
    state: State<'_, WorkspaceFiles>,
) -> Result<Vec<WorkspaceFile>, String> {
    if window.label() != "main" {
        return Err("Files can only be opened in the main window.".into());
    }
    let paths = {
        let mut queue = state.0.lock().map_err(|error| error.to_string())?;
        let count = queue.len().min(MAX_BATCH_SIZE);
        queue.drain(..count).collect::<Vec<_>>()
    };
    tauri::async_runtime::spawn_blocking(move || paths.iter().map(|path| read_file(path)).collect())
        .await
        .map_err(|error| error.to_string())
}

fn read_file(path: &Path) -> WorkspaceFile {
    let name = path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| "Unknown file".into());
    match read_file_content(path) {
        Ok((kind, input)) => WorkspaceFile {
            name,
            input: Some(input),
            kind: Some(kind),
            error: None,
        },
        Err(error) => WorkspaceFile {
            name,
            input: None,
            kind: None,
            error: Some(error),
        },
    }
}

fn open_regular_file(path: &Path) -> Result<File, String> {
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NONBLOCK);
    }
    let file = options
        .open(path)
        .map_err(|error| format!("Could not open file: {error}"))?;
    let metadata = file
        .metadata()
        .map_err(|error| format!("Could not inspect file: {error}"))?;
    if !metadata.is_file() {
        return Err("Only regular files can be opened.".into());
    }
    if metadata.len() > MAX_FILE_SIZE {
        return Err("Choose a file under 12 MB.".into());
    }
    Ok(file)
}

fn read_file_content(path: &Path) -> Result<(&'static str, String), String> {
    let file = open_regular_file(path)?;
    let mut bytes = Vec::new();
    file.take(MAX_FILE_SIZE + 1)
        .read_to_end(&mut bytes)
        .map_err(|error| format!("Could not read file: {error}"))?;
    if bytes.len() as u64 > MAX_FILE_SIZE {
        return Err("Choose a file under 12 MB.".into());
    }
    let image_mime = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("image/png")
    } else if bytes.starts_with(b"\xff\xd8\xff") {
        Some("image/jpeg")
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        Some("image/gif")
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        Some("image/webp")
    } else {
        None
    };
    if let Some(mime) = image_mime {
        return Ok((
            "image",
            format!("data:{mime};base64,{}", STANDARD.encode(bytes)),
        ));
    }
    let extension = path
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if ["pem", "crt", "cer", "der"].contains(&extension.as_str()) {
        let input = match std::str::from_utf8(&bytes) {
            Ok(text) if text.trim_start().starts_with("-----BEGIN CERTIFICATE-----") => {
                text.to_owned()
            }
            _ => STANDARD.encode(&bytes),
        };
        if byteunpack_core::run_tool("x509", &input, &Default::default()).is_ok() {
            return Ok(("certificate", input));
        }
    }
    let text = if bytes.starts_with(&[0xff, 0xfe]) || bytes.starts_with(&[0xfe, 0xff]) {
        let little_endian = bytes[0] == 0xff;
        let body = &bytes[2..];
        if body.len() % 2 != 0 {
            return Err("The file is not valid UTF-16 text.".into());
        }
        let units = body
            .chunks_exact(2)
            .map(|pair| {
                if little_endian {
                    u16::from_le_bytes([pair[0], pair[1]])
                } else {
                    u16::from_be_bytes([pair[0], pair[1]])
                }
            })
            .collect::<Vec<_>>();
        String::from_utf16(&units).map_err(|_| "The file is not valid UTF-16 text.")?
    } else {
        String::from_utf8(bytes)
            .map_err(|_| "The file is not supported text or image data.")?
            .trim_start_matches('\u{feff}')
            .to_owned()
    };
    if text.contains('\0') {
        return Err("The file is not supported text or image data.".into());
    }
    Ok(("text", text))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, io::Write};

    #[test]
    fn reads_text_encodings_and_image_signatures() {
        let dir = tempfile::tempdir().unwrap();
        let text = dir.path().join("config.json");
        fs::write(&text, b"\xef\xbb\xbf{\"x\":1}").unwrap();
        assert_eq!(
            read_file_content(&text).unwrap(),
            ("text", "{\"x\":1}".into())
        );
        fs::write(&text, [0xff, 0xfe, b'A', 0]).unwrap();
        assert_eq!(read_file_content(&text).unwrap(), ("text", "A".into()));
        let image = dir.path().join("image.bin");
        fs::write(&image, b"\x89PNG\r\n\x1a\ncontent").unwrap();
        let (kind, content) = read_file_content(&image).unwrap();
        assert_eq!(kind, "image");
        assert!(content.starts_with("data:image/png;base64,"));
    }

    #[test]
    fn rejects_large_binary_and_non_regular_files() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("large.json");
        let mut file = File::create(&path).unwrap();
        file.set_len(MAX_FILE_SIZE + 1).unwrap();
        assert!(read_file_content(&path).unwrap_err().contains("12 MB"));
        file.set_len(0).unwrap();
        file.write_all(&[0, 255]).unwrap();
        assert!(read_file_content(&path).is_err());
        assert!(read_file_content(dir.path())
            .unwrap_err()
            .contains("regular files"));
    }
}
