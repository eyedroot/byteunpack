use serde::Serialize;
use serde_json::{json, Value};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};

const KEY: &str = "byteunpack";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ClientStatus {
    id: String,
    name: String,
    path: String,
    installed: bool,
    error: Option<String>,
}

fn locations() -> Result<Vec<(&'static str, &'static str, PathBuf)>, String> {
    let home = dirs::home_dir().ok_or("Home directory is unavailable")?;
    let codex = std::env::var_os("CODEX_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| home.join(".codex"));
    let claude = std::env::var_os("CLAUDE_CONFIG_DIR")
        .map(PathBuf::from)
        .map(|dir| dir.join(".claude.json"))
        .unwrap_or_else(|| home.join(".claude.json"));
    Ok(vec![
        ("codex", "Codex", codex.join("config.toml")),
        ("claude", "Claude Code", claude),
        ("cursor", "Cursor", home.join(".cursor/mcp.json")),
        ("gemini", "Gemini CLI", home.join(".gemini/settings.json")),
    ])
}

fn entry(exe: &Path) -> Result<Value, String> {
    let command = exe.to_str().ok_or("Executable path is not UTF-8")?;
    Ok(json!({"command": command, "args": ["--mcp"]}))
}

fn read(path: &Path) -> Result<String, String> {
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.file_type().is_symlink() || !meta.is_file() => {
            Err("Configuration path must be a regular file".into())
        }
        Ok(_) => fs::read_to_string(path).map_err(|e| e.to_string()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        Err(e) => Err(e.to_string()),
    }
}

fn json_config(source: &str) -> Result<Value, String> {
    let value = if source.trim().is_empty() {
        json!({})
    } else {
        serde_json::from_str(source)
            .map_err(|e| format!("Invalid JSON at line {}, column {}", e.line(), e.column()))?
    };
    if !value.is_object() {
        return Err("Configuration must be an object".into());
    }
    Ok(value)
}

fn existing(source: &str, codex: bool) -> Result<Option<Value>, String> {
    if codex {
        let doc = source
            .parse::<toml_edit::DocumentMut>()
            .map_err(|_| "Invalid TOML configuration")?;
        let Some(item) = doc.get("mcp_servers") else {
            return Ok(None);
        };
        let table = item.as_table_like().ok_or("mcp_servers must be a table")?;
        let Some(server) = table.get(KEY) else {
            return Ok(None);
        };
        let table = server.as_table_like().ok_or("byteunpack must be a table")?;
        if table.len() != 2 {
            return Err("The byteunpack entry has custom settings".into());
        }
        let command = table.get("command").and_then(|x| x.as_str()).unwrap_or("");
        let args: Vec<&str> = table
            .get("args")
            .and_then(|x| x.as_array())
            .map(|a| a.iter().map(|v| v.as_str().unwrap_or("")).collect())
            .unwrap_or_default();
        Ok(Some(json!({"command":command,"args":args})))
    } else {
        let config = json_config(source)?;
        let Some(servers) = config.get("mcpServers") else {
            return Ok(None);
        };
        let servers = servers.as_object().ok_or("mcpServers must be an object")?;
        Ok(servers.get(KEY).cloned())
    }
}

fn matches_owned(value: &Value, wanted: &Value) -> bool {
    value == wanted
}

fn update(source: &str, codex: bool, installed: bool, wanted: &Value) -> Result<String, String> {
    if let Some(found) = existing(source, codex)? {
        if matches_owned(&found, wanted) && installed {
            return Ok(source.to_owned());
        }
        if !matches_owned(&found, wanted) {
            return Err("The byteunpack entry belongs to another configuration".into());
        }
    } else if !installed {
        return Ok(source.to_owned());
    }
    if codex {
        let mut doc = source
            .parse::<toml_edit::DocumentMut>()
            .map_err(|_| "Invalid TOML configuration")?;
        if !doc.contains_key("mcp_servers") {
            doc["mcp_servers"] = toml_edit::Item::Table(toml_edit::Table::new());
        }
        let inline = doc["mcp_servers"].is_inline_table();
        let table = doc["mcp_servers"]
            .as_table_like_mut()
            .ok_or("mcp_servers must be a table")?;
        if installed {
            let mut server = toml_edit::Table::new();
            server["command"] = toml_edit::value(wanted["command"].as_str().unwrap());
            let mut args = toml_edit::Array::new();
            args.push("--mcp");
            server["args"] = toml_edit::value(args);
            if inline {
                table.insert(KEY, toml_edit::value(server.into_inline_table()));
            } else {
                table.insert(KEY, toml_edit::Item::Table(server));
            }
        } else {
            table.remove(KEY);
        }
        Ok(doc.to_string())
    } else {
        let mut config = json_config(source)?;
        let root = config.as_object_mut().unwrap();
        let servers = root
            .entry("mcpServers")
            .or_insert_with(|| json!({}))
            .as_object_mut()
            .ok_or("mcpServers must be an object")?;
        if installed {
            servers.insert(KEY.into(), wanted.clone());
        } else {
            servers.remove(KEY);
        }
        let mut text = serde_json::to_string_pretty(&config).map_err(|e| e.to_string())?;
        text.push('\n');
        Ok(text)
    }
}

pub(crate) fn clients(exe: &Path) -> Vec<ClientStatus> {
    let wanted = entry(exe);
    locations()
        .unwrap_or_default()
        .into_iter()
        .map(|(id, name, path)| {
            let state = read(&path).and_then(|s| existing(&s, id == "codex"));
            let (installed, error) = match (state, &wanted) {
                (Ok(Some(found)), Ok(wanted)) if matches_owned(&found, wanted) => (true, None),
                (Ok(Some(_)), _) => (
                    false,
                    Some("The byteunpack entry belongs to another configuration".into()),
                ),
                (Ok(None), Ok(_)) => (false, None),
                (Err(error), _) => (false, Some(error)),
                (_, Err(error)) => (false, Some(error.clone())),
            };
            ClientStatus {
                id: id.into(),
                name: name.into(),
                path: path.to_string_lossy().into_owned(),
                installed,
                error,
            }
        })
        .collect()
}

pub(crate) fn set_installed(id: &str, installed: bool, exe: &Path) -> Result<(), String> {
    let (_, _, path) = locations()?
        .into_iter()
        .find(|(key, _, _)| *key == id)
        .ok_or("Unknown client")?;
    set_at(&path, id == "codex", installed, exe)
}

fn set_at(path: &Path, codex: bool, installed: bool, exe: &Path) -> Result<(), String> {
    let parent = path.parent().ok_or("Invalid configuration path")?;
    if !installed && !path.exists() {
        return Ok(());
    }
    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let lock_path = parent.join(format!(
        ".{}.byteunpack.lock",
        path.file_name().unwrap().to_string_lossy()
    ));
    let lock = fs::OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(false)
        .open(&lock_path)
        .map_err(|e| e.to_string())?;
    lock.try_lock().map_err(|_| "Configuration is busy")?;
    let source = read(path)?;
    let updated = update(&source, codex, installed, &entry(exe)?)?;
    if source == updated {
        return Ok(());
    }
    let mut file = tempfile::NamedTempFile::new_in(parent).map_err(|e| e.to_string())?;
    if let Ok(meta) = fs::metadata(path) {
        fs::set_permissions(file.path(), meta.permissions()).map_err(|e| e.to_string())?;
    }
    file.write_all(updated.as_bytes())
        .and_then(|_| file.as_file().sync_all())
        .map_err(|e| e.to_string())?;
    if read(path)? != source {
        return Err("Configuration changed during the update".into());
    }
    file.persist(path).map_err(|e| e.error.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn preserves_other_settings_and_rejects_foreign_entries() {
        for (codex, initial) in [
            (
                false,
                "{\"theme\":\"dark\",\"mcpServers\":{\"other\":{\"url\":\"https://example.com\"}}}",
            ),
            (
                true,
                "theme = \"dark\"\n[mcp_servers.other]\nurl = \"https://example.com\"\n",
            ),
        ] {
            let wanted = entry(Path::new("/tmp/Byte Unpack")).unwrap();
            let changed = update(initial, codex, true, &wanted).unwrap();
            assert!(changed.contains("other"));
            assert!(matches_owned(
                &existing(&changed, codex).unwrap().unwrap(),
                &wanted
            ));
            assert!(update(&changed, codex, false, &entry(Path::new("/other")).unwrap()).is_err());
            let removed = update(&changed, codex, false, &wanted).unwrap();
            assert!(removed.contains("other"));
            assert!(existing(&removed, codex).unwrap().is_none());
        }
    }
    #[test]
    fn preserves_inline_servers_and_custom_entries() {
        let wanted = entry(Path::new("/app")).unwrap();
        let source = r#"mcp_servers = { other = { command = "other" } }"#;
        let changed = update(source, true, true, &wanted).unwrap();
        assert_eq!(existing(&changed, true).unwrap(), Some(wanted.clone()));
        assert!(update(&changed, true, false, &wanted)
            .unwrap()
            .contains("other"));
        let custom = r#"{"mcpServers":{"byteunpack":{"command":"/app","args":["--mcp"],"env":{"X":"custom"}}}}"#;
        assert!(update(custom, false, false, &wanted).is_err());
    }

    #[test]
    fn writes_atomically_and_refuses_symlinks() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("mcp.json");
        set_at(&path, false, true, Path::new("/app")).unwrap();
        assert!(read(&path).unwrap().contains("byteunpack"));
        #[cfg(unix)]
        {
            let link = dir.path().join("link");
            std::os::unix::fs::symlink(&path, &link).unwrap();
            assert!(set_at(&link, false, true, Path::new("/app")).is_err());
        }
    }
}
