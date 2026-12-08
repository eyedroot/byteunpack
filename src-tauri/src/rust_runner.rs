use base64::{engine::general_purpose::STANDARD, Engine};
use semver::Version;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    thread,
    time::{Duration, Instant},
};
use tauri::{Manager, State, WebviewWindow};

const TARGET: &str = "wasm32-wasip1";
const MAX_SOURCE: usize = 1024 * 1024;
const MAX_WASM: u64 = 16 * 1024 * 1024;
const MAX_DIAGNOSTICS: u64 = 128 * 1024;

#[derive(Default)]
pub(crate) struct RustRunnerState {
    requests: Mutex<HashMap<String, Arc<AtomicBool>>>,
    install: Mutex<()>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RustRunnerStatus {
    version: Option<String>,
    can_install: bool,
}

#[derive(Serialize)]
pub(crate) struct RustRunnerOutput {
    wasm: String,
    version: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RustDiagnostic {
    message: String,
    line: u64,
    column: u64,
    end_line: u64,
    end_column: u64,
}

#[derive(Debug, Serialize)]
#[serde(untagged)]
pub(crate) enum RustRunnerError {
    Message(String),
    Compiler {
        message: String,
        diagnostics: Vec<RustDiagnostic>,
    },
}

impl From<String> for RustRunnerError {
    fn from(message: String) -> Self {
        Self::Message(message)
    }
}

impl From<&str> for RustRunnerError {
    fn from(message: &str) -> Self {
        Self::Message(message.to_owned())
    }
}

fn compiler_error(error: String) -> RustRunnerError {
    let Some(stderr) = error.strip_prefix("Rust failed: ") else {
        return error.into();
    };
    let mut rendered = Vec::new();
    let mut diagnostics = Vec::new();
    let mut found_json = false;
    for line in stderr.lines() {
        let Ok(diagnostic) = serde_json::from_str::<serde_json::Value>(line) else {
            if !line.is_empty() {
                rendered.push(line.to_owned());
            }
            continue;
        };
        if diagnostic
            .get("$message_type")
            .and_then(|value| value.as_str())
            != Some("diagnostic")
        {
            continue;
        }
        found_json = true;
        if let Some(text) = diagnostic.get("rendered").and_then(|value| value.as_str()) {
            rendered.push(text.trim_end().to_owned());
        }
        if diagnostic.get("level").and_then(|value| value.as_str()) != Some("error") {
            continue;
        }
        let Some(message) = diagnostic.get("message").and_then(|value| value.as_str()) else {
            continue;
        };
        for span in diagnostic
            .get("spans")
            .and_then(|value| value.as_array())
            .into_iter()
            .flatten()
        {
            if span.get("is_primary").and_then(|value| value.as_bool()) != Some(true)
                || span.get("file_name").and_then(|value| value.as_str()) != Some("main.rs")
            {
                continue;
            }
            let (Some(line), Some(column), Some(end_line), Some(end_column)) = (
                span.get("line_start").and_then(|value| value.as_u64()),
                span.get("column_start").and_then(|value| value.as_u64()),
                span.get("line_end").and_then(|value| value.as_u64()),
                span.get("column_end").and_then(|value| value.as_u64()),
            ) else {
                continue;
            };
            if [line, column, end_line, end_column].contains(&0) {
                continue;
            }
            let message = match span.get("label").and_then(|value| value.as_str()) {
                Some(label) if !label.is_empty() && label != message => {
                    format!("{message}: {label}")
                }
                _ => message.to_owned(),
            };
            diagnostics.push(RustDiagnostic {
                message,
                line,
                column,
                end_line,
                end_column,
            });
        }
    }
    if !found_json {
        return error.into();
    }
    let detail = rendered.join("\n");
    RustRunnerError::Compiler {
        message: if detail.is_empty() {
            "Rust compilation failed.".into()
        } else {
            format!("Rust failed: {detail}")
        },
        diagnostics,
    }
}

fn main_window(window: &WebviewWindow) -> Result<(), String> {
    if window.label() == "main" {
        Ok(())
    } else {
        Err("Rust Runner is available in the main window only.".into())
    }
}

fn validate_version(value: &str) -> Result<(), String> {
    if value == "stable" {
        return Ok(());
    }
    let parsed = Version::parse(value).map_err(|_| "Choose a valid Rust version.".to_string())?;
    if parsed.to_string() != value
        || !parsed.pre.is_empty()
        || !parsed.build.is_empty()
        || parsed < Version::new(1, 85, 0)
    {
        return Err("Choose stable or an exact stable Rust version from 1.85.0 onward.".into());
    }
    Ok(())
}

fn private_paths(app: &tauri::AppHandle) -> Result<(PathBuf, PathBuf), String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("rust-runner");
    Ok((base.join("cargo"), base.join("rustup")))
}

fn executable(name: &str) -> String {
    format!("{}{}", name, std::env::consts::EXE_SUFFIX)
}

fn process_command(path: &Path) -> Command {
    let mut command = Command::new(path);
    command.env("RUSTUP_AUTO_INSTALL", "0");
    #[cfg(windows)]
    let command = {
        use std::os::windows::process::CommandExt;
        let mut command = command;
        command.creation_flags(0x08000000);
        command
    };
    command
}

fn rustup_candidates(cargo_home: &Path) -> Vec<(PathBuf, Option<(PathBuf, PathBuf)>)> {
    let mut result = Vec::new();
    let user = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" });
    if let Some(home) = user {
        result.push((
            PathBuf::from(home)
                .join(".cargo/bin")
                .join(executable("rustup")),
            None,
        ));
    }
    for path in std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default())
        .filter(|path| path.is_absolute())
    {
        result.push((path.join(executable("rustup")), None));
    }
    let rustup_home = cargo_home.parent().unwrap().join("rustup");
    result.push((
        cargo_home.join("bin").join(executable("rustup")),
        Some((cargo_home.to_owned(), rustup_home)),
    ));
    result
}

fn rustup_command(path: &Path, homes: &Option<(PathBuf, PathBuf)>) -> Command {
    let mut command = process_command(path);
    command.env_remove("RUSTUP_TOOLCHAIN");
    if let Some((cargo, rustup)) = homes {
        command
            .env("CARGO_HOME", cargo)
            .env("RUSTUP_HOME", rustup)
            .env("RUSTUP_DIST_SERVER", "https://static.rust-lang.org")
            .env("RUSTUP_UPDATE_ROOT", "https://static.rust-lang.org/rustup");
    }
    command
}

struct Compiler {
    path: PathBuf,
    version: String,
}

fn inspect_compiler(path: &Path, version: &str) -> Option<Compiler> {
    let output = process_command(path).arg("--version").output().ok()?;
    if !output.status.success() {
        return None;
    }
    let output = String::from_utf8_lossy(&output.stdout);
    let parsed = Version::parse(output.split_whitespace().nth(1)?).ok()?;
    if !parsed.pre.is_empty()
        || parsed < Version::new(1, 85, 0)
        || (version != "stable" && parsed.to_string() != version)
    {
        return None;
    }
    let sysroot = process_command(path)
        .args(["--print", "sysroot"])
        .output()
        .ok()?;
    if !sysroot.status.success() {
        return None;
    }
    let sysroot = String::from_utf8(sysroot.stdout).ok()?;
    let target_dir = Path::new(sysroot.trim())
        .join("lib/rustlib")
        .join(TARGET)
        .join("lib");
    if !target_dir.is_dir()
        || !fs::read_dir(target_dir).ok()?.any(|entry| {
            entry
                .ok()
                .is_some_and(|e| e.file_name().to_string_lossy().starts_with("libstd-"))
        })
    {
        return None;
    }
    Some(Compiler {
        path: path.to_owned(),
        version: parsed.to_string(),
    })
}

fn find_compiler(version: &str, cargo_home: &Path) -> Option<Compiler> {
    for (rustup, homes) in rustup_candidates(cargo_home) {
        if !rustup.is_file() {
            continue;
        }
        let channels = if version == "stable" {
            vec!["stable"]
        } else {
            vec![version, "stable"]
        };
        for channel in channels {
            let output = rustup_command(&rustup, &homes)
                .args(["which", "--toolchain", channel, "rustc"])
                .output()
                .ok();
            if let Some(output) = output.filter(|value| value.status.success()) {
                if let Ok(path) = String::from_utf8(output.stdout) {
                    if let Some(compiler) = inspect_compiler(Path::new(path.trim()), version) {
                        return Some(compiler);
                    }
                }
            }
        }
    }
    {
        let mut paths = std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default())
            .filter(|path| path.is_absolute())
            .collect::<Vec<_>>();
        if cfg!(target_os = "macos") {
            paths.extend([
                PathBuf::from("/opt/homebrew/bin"),
                PathBuf::from("/usr/local/bin"),
            ]);
        }
        for path in paths {
            let path = path.join(executable("rustc"));
            if path.is_file() {
                if let Some(compiler) = inspect_compiler(&path, version) {
                    return Some(compiler);
                }
            }
        }
    }
    None
}

fn host_tuple() -> Option<&'static str> {
    match (std::env::consts::OS, std::env::consts::ARCH) {
        ("macos", "aarch64") => Some("aarch64-apple-darwin"),
        ("macos", "x86_64") => Some("x86_64-apple-darwin"),
        ("windows", "aarch64") => Some("aarch64-pc-windows-msvc"),
        ("windows", "x86_64") => Some("x86_64-pc-windows-msvc"),
        ("linux", "aarch64") => Some("aarch64-unknown-linux-gnu"),
        ("linux", "x86_64") => Some("x86_64-unknown-linux-gnu"),
        _ => None,
    }
}

fn bounded_file(path: &Path, max: u64) -> Result<Vec<u8>, String> {
    use std::io::Read;
    let file = fs::File::open(path).map_err(|e| e.to_string())?;
    if file.metadata().map_err(|e| e.to_string())?.len() > max {
        return Err("Output is too large.".into());
    }
    let mut bytes = Vec::new();
    file.take(max + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() as u64 > max {
        return Err("Output is too large.".into());
    }
    Ok(bytes)
}

fn run_process(
    command: &mut Command,
    scratch: &Path,
    cancelled: &AtomicBool,
    timeout: Duration,
) -> Result<(), String> {
    let stderr_path = scratch.join("stderr.log");
    let stdout_path = scratch.join("stdout.log");
    let stderr = fs::File::create(&stderr_path).map_err(|e| e.to_string())?;
    let stdout = fs::File::create(&stdout_path).map_err(|e| e.to_string())?;
    command
        .stdin(Stdio::null())
        .stdout(Stdio::from(stdout))
        .stderr(Stdio::from(stderr));
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    let mut child = command
        .spawn()
        .map_err(|e| format!("Could not start Rust tool: {e}"))?;
    let start = Instant::now();
    loop {
        if cancelled.load(Ordering::SeqCst) || start.elapsed() > timeout {
            #[cfg(unix)]
            unsafe {
                libc::kill(-(child.id() as i32), libc::SIGKILL);
            }
            let _ = child.kill();
            let _ = child.wait();
            return Err(if cancelled.load(Ordering::SeqCst) {
                "Cancelled"
            } else {
                "Rust operation timed out"
            }
            .into());
        }
        if fs::metadata(&stderr_path)
            .map(|m| m.len() > MAX_DIAGNOSTICS)
            .unwrap_or(false)
            || fs::metadata(&stdout_path)
                .map(|m| m.len() > MAX_DIAGNOSTICS)
                .unwrap_or(false)
        {
            #[cfg(unix)]
            unsafe {
                libc::kill(-(child.id() as i32), libc::SIGKILL);
            }
            let _ = child.kill();
            let _ = child.wait();
            return Err("Rust output exceeded the limit.".into());
        }
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            if status.success() {
                return Ok(());
            }
            let stderr = bounded_file(&stderr_path, MAX_DIAGNOSTICS).unwrap_or_default();
            return Err(format!(
                "Rust failed: {}",
                String::from_utf8_lossy(&stderr).trim()
            ));
        }
        thread::sleep(Duration::from_millis(50));
    }
}

fn download(url: &str, max_size: usize) -> Result<Vec<u8>, String> {
    use std::io::Read;
    let response = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(120))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| e.to_string())?
        .get(url)
        .send()
        .and_then(|response| response.error_for_status())
        .map_err(|e| format!("Rust download failed: {e}"))?;
    let mut bytes = Vec::new();
    response
        .take((max_size + 1) as u64)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() > max_size {
        return Err("Rust installer is too large.".into());
    }
    Ok(bytes)
}

fn install_compiler(
    cargo_home: PathBuf,
    rustup_home: PathBuf,
    version: &str,
    cancelled: &AtomicBool,
) -> Result<Compiler, String> {
    if let Some(compiler) = find_compiler(version, &cargo_home) {
        return Ok(compiler);
    }
    let tuple = host_tuple().ok_or("Rust installation is unavailable for this platform.")?;
    fs::create_dir_all(&cargo_home).map_err(|e| e.to_string())?;
    fs::create_dir_all(&rustup_home).map_err(|e| e.to_string())?;
    let temp = tempfile::tempdir().map_err(|e| e.to_string())?;
    let rustup = cargo_home.join("bin").join(executable("rustup"));
    if !rustup.is_file() {
        let url = format!(
            "https://static.rust-lang.org/rustup/dist/{tuple}/{}",
            executable("rustup-init")
        );
        let checksum = download(&format!("{url}.sha256"), 1024)?;
        let checksum = std::str::from_utf8(&checksum)
            .map_err(|e| e.to_string())?
            .split_whitespace()
            .next()
            .ok_or("Invalid Rust installer checksum")?;
        let installer = download(&url, 64 * 1024 * 1024)?;
        if format!("{:x}", Sha256::digest(&installer)) != checksum {
            return Err("Rust installer checksum does not match.".into());
        }
        if cancelled.load(Ordering::SeqCst) {
            return Err("Cancelled".into());
        }
        let path = temp.path().join(executable("rustup-init"));
        fs::write(&path, installer).map_err(|e| e.to_string())?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&path, fs::Permissions::from_mode(0o700))
                .map_err(|e| e.to_string())?;
        }
        let homes = Some((cargo_home.clone(), rustup_home.clone()));
        let mut command = rustup_command(&path, &homes);
        command
            .env("RUSTUP_INIT_SKIP_EXISTENCE_CHECKS", "yes")
            .args([
                "-y",
                "--no-modify-path",
                "--default-toolchain",
                "none",
                "--profile",
                "minimal",
            ]);
        run_process(
            &mut command,
            temp.path(),
            cancelled,
            Duration::from_secs(180),
        )?;
    }
    let homes = Some((cargo_home.clone(), rustup_home));
    let mut command = rustup_command(&rustup, &homes);
    command.env("RUSTUP_AUTO_INSTALL", "1").args([
        "toolchain",
        "install",
        version,
        "--profile",
        "minimal",
        "--target",
        TARGET,
        "--no-self-update",
    ]);
    run_process(
        &mut command,
        temp.path(),
        cancelled,
        Duration::from_secs(900),
    )?;
    find_compiler(version, &cargo_home)
        .ok_or_else(|| "Installed Rust toolchain is unavailable.".into())
}

#[tauri::command]
pub(crate) async fn rust_runner_status(
    window: WebviewWindow,
    app: tauri::AppHandle,
    version: String,
) -> Result<RustRunnerStatus, String> {
    main_window(&window)?;
    validate_version(&version)?;
    tauri::async_runtime::spawn_blocking(move || {
        let (cargo_home, _) = private_paths(&app)?;
        Ok(RustRunnerStatus {
            version: find_compiler(&version, &cargo_home).map(|c| c.version),
            can_install: host_tuple().is_some(),
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) async fn rust_runner_compile(
    window: WebviewWindow,
    app: tauri::AppHandle,
    state: State<'_, RustRunnerState>,
    request_id: String,
    version: String,
    edition: String,
    source: String,
    install: bool,
) -> Result<RustRunnerOutput, RustRunnerError> {
    main_window(&window)?;
    validate_version(&version)?;
    if !matches!(edition.as_str(), "2021" | "2024") {
        return Err("Unsupported Rust edition.".into());
    }
    if source.len() > MAX_SOURCE {
        return Err("Rust source is too large.".into());
    }
    if request_id.is_empty() || request_id.len() > 128 {
        return Err("Invalid run request.".into());
    }
    let cancelled = Arc::new(AtomicBool::new(false));
    {
        let mut requests = state.requests.lock().map_err(|e| e.to_string())?;
        if requests.contains_key(&request_id) {
            return Err("Run request already exists.".into());
        }
        requests.insert(request_id.clone(), cancelled.clone());
    }
    let run_id = request_id.clone();
    let handle = app.clone();
    let result = tauri::async_runtime::spawn_blocking(
        move || -> Result<RustRunnerOutput, RustRunnerError> {
            let (cargo_home, rustup_home) = private_paths(&handle)?;
            let compiler = match find_compiler(&version, &cargo_home) {
                Some(compiler) => compiler,
                None if install => {
                    let state = handle.state::<RustRunnerState>();
                    let _guard = state.install.lock().map_err(|e| e.to_string())?;
                    if cancelled.load(Ordering::SeqCst) {
                        return Err("Cancelled".into());
                    }
                    install_compiler(cargo_home, rustup_home, &version, &cancelled)?
                }
                None => return Err("Rust toolchain is not installed. Choose Install & Run.".into()),
            };
            if cancelled.load(Ordering::SeqCst) {
                return Err("Cancelled".into());
            }
            let temp = tempfile::tempdir().map_err(|e| e.to_string())?;
            fs::write(temp.path().join("main.rs"), source).map_err(|e| e.to_string())?;
            let mut command = process_command(&compiler.path);
            command
                .env_clear()
                .env("RUSTUP_AUTO_INSTALL", "0")
                .current_dir(temp.path())
                .args([
                    "main.rs",
                    "--edition",
                    &edition,
                    "--target",
                    TARGET,
                    "--error-format=json",
                    "-C",
                    "link-arg=--max-memory=67108864",
                    "-C",
                    "debuginfo=0",
                    "-o",
                    "main.wasm",
                ]);
            for name in ["SYSTEMROOT", "WINDIR", "TEMP", "TMP", "TMPDIR", "PATH"] {
                if let Some(value) = std::env::var_os(name) {
                    command.env(name, value);
                }
            }
            run_process(
                &mut command,
                temp.path(),
                &cancelled,
                Duration::from_secs(45),
            )
            .map_err(compiler_error)?;
            let bytes = bounded_file(&temp.path().join("main.wasm"), MAX_WASM)?;
            Ok(RustRunnerOutput {
                wasm: STANDARD.encode(bytes),
                version: compiler.version,
            })
        },
    )
    .await
    .map_err(|e| RustRunnerError::from(e.to_string()))
    .and_then(|result| result);
    if let Ok(mut requests) = state.requests.lock() {
        requests.remove(&run_id);
    }
    result
}

#[tauri::command]
pub(crate) fn rust_runner_cancel(
    window: WebviewWindow,
    state: State<'_, RustRunnerState>,
    request_id: String,
) -> Result<(), String> {
    main_window(&window)?;
    if let Some(cancelled) = state
        .requests
        .lock()
        .map_err(|e| e.to_string())?
        .get(&request_id)
    {
        cancelled.store(true, Ordering::SeqCst);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compiler_diagnostics_preserve_primary_source_spans_and_human_output() {
        let stderr = r#"{"$message_type":"diagnostic","message":"mismatched types","level":"error","spans":[{"file_name":"other.rs","is_primary":true,"line_start":2,"column_start":1,"line_end":2,"column_end":2},{"file_name":"main.rs","is_primary":false,"line_start":3,"column_start":1,"line_end":3,"column_end":2},{"file_name":"main.rs","is_primary":true,"line_start":4,"column_start":7,"line_end":4,"column_end":12,"label":"expected i32"}],"rendered":"error: mismatched types\n"}
{"$message_type":"diagnostic","message":"aborting due to previous error","level":"error","spans":[],"rendered":"error: aborting due to previous error\n"}
{"$message_type":"diagnostic","message":"unused value","level":"warning","spans":[{"file_name":"main.rs","is_primary":true,"line_start":1,"column_start":1,"line_end":1,"column_end":2}],"rendered":"warning: unused value\n"}"#;
        let RustRunnerError::Compiler {
            message,
            diagnostics,
        } = compiler_error(format!("Rust failed: {stderr}"))
        else {
            panic!("expected structured compiler failure");
        };
        assert!(message.contains("error: mismatched types"));
        assert!(message.contains("warning: unused value"));
        assert_eq!(diagnostics.len(), 1);
        let actual = serde_json::to_value(&diagnostics[0]).unwrap();
        assert_eq!(
            actual,
            serde_json::json!({"message":"mismatched types: expected i32","line":4,"column":7,"endLine":4,"endColumn":12})
        );
    }

    #[test]
    fn compiler_diagnostics_keep_operational_errors_as_text() {
        for message in ["Rust operation timed out", "Rust failed: linker missing"] {
            let RustRunnerError::Message(actual) = compiler_error(message.to_owned()) else {
                panic!("expected unchanged operational error");
            };
            assert_eq!(actual, message);
        }
    }

    #[test]
    fn rustc_json_identifies_error_after_unicode_and_missing_semicolon() {
        let Some(home) = std::env::var_os("HOME") else {
            return;
        };
        let Some(compiler) = find_compiler("stable", &PathBuf::from(home).join(".cargo")) else {
            return;
        };
        let temp = tempfile::tempdir().unwrap();
        for (source, expected_message, line, column) in [
            (
                "fn main() {\n    let x = 1\n    println!(\"{x}\");\n}\n",
                "expected `;`",
                2,
                14,
            ),
            (
                "fn main() {\n    let _ = \"한글🦀\"; let n: i32 = \"text\";\n}\n",
                "mismatched types",
                2,
                33,
            ),
        ] {
            fs::write(temp.path().join("main.rs"), source).unwrap();
            let output = Command::new(&compiler.path)
                .current_dir(temp.path())
                .args([
                    "main.rs",
                    "--edition",
                    "2024",
                    "--target",
                    TARGET,
                    "--error-format=json",
                    "-o",
                    "main.wasm",
                ])
                .output()
                .unwrap();
            assert!(!output.status.success());
            let stderr = String::from_utf8(output.stderr).unwrap();
            let RustRunnerError::Compiler {
                message,
                diagnostics,
            } = compiler_error(format!("Rust failed: {stderr}"))
            else {
                panic!("expected structured compiler failure");
            };
            assert!(message.contains(expected_message));
            assert!(
                diagnostics
                    .iter()
                    .any(|diagnostic| diagnostic.message.contains(expected_message)
                        && diagnostic.line == line
                        && diagnostic.column == column),
                "{diagnostics:?}"
            );
        }
    }

    #[test]
    fn only_stable_and_supported_exact_versions_are_accepted() {
        for version in ["stable", "1.85.0", "1.100.1"] {
            assert!(validate_version(version).is_ok());
        }
        for version in [
            "nightly",
            "1.84.1",
            "1.85",
            "1.85.0-beta.1",
            "1.85.0+foo",
            "../../stable",
        ] {
            assert!(validate_version(version).is_err());
        }
    }

    #[test]
    fn compiler_executes_on_installed_wasi_target_when_available() {
        let Some(home) = std::env::var_os("HOME") else {
            return;
        };
        let Some(compiler) = find_compiler("stable", &PathBuf::from(home).join(".cargo")) else {
            return;
        };
        let temp = tempfile::tempdir().unwrap();
        fs::write(
            temp.path().join("main.rs"),
            "fn main() { println!(\"hello\"); }",
        )
        .unwrap();
        let mut command = Command::new(&compiler.path);
        command.current_dir(temp.path()).args([
            "main.rs",
            "--edition",
            "2024",
            "--target",
            TARGET,
            "-C",
            "link-arg=--max-memory=67108864",
            "-C",
            "debuginfo=0",
            "-o",
            "main.wasm",
        ]);
        run_process(
            &mut command,
            temp.path(),
            &AtomicBool::new(false),
            Duration::from_secs(45),
        )
        .unwrap();
        let wasm = bounded_file(&temp.path().join("main.wasm"), MAX_WASM).unwrap();
        assert_eq!(&wasm[..4], b"\0asm");
    }

    #[test]
    #[ignore = "downloads a Rust toolchain"]
    fn private_install_produces_requested_wasi_toolchain() {
        let temp = tempfile::tempdir().unwrap();
        let cargo_home = temp.path().join("cargo");
        let rustup_home = temp.path().join("rustup");
        let compiler = install_compiler(
            cargo_home.clone(),
            rustup_home,
            "1.85.1",
            &AtomicBool::new(false),
        )
        .unwrap();
        assert_eq!(compiler.version, "1.85.1");
        assert!(compiler.path.starts_with(temp.path()));
        let work = temp.path().join("work");
        fs::create_dir(&work).unwrap();
        fs::write(work.join("main.rs"), "fn main() { println!(\"hello\"); }").unwrap();
        let mut command = Command::new(&compiler.path);
        command.current_dir(&work).args([
            "main.rs",
            "--edition",
            "2024",
            "--target",
            TARGET,
            "-C",
            "link-arg=--max-memory=67108864",
            "-C",
            "debuginfo=0",
            "-o",
            "main.wasm",
        ]);
        run_process(
            &mut command,
            &work,
            &AtomicBool::new(false),
            Duration::from_secs(45),
        )
        .unwrap();
        assert_eq!(
            &bounded_file(&work.join("main.wasm"), MAX_WASM).unwrap()[..4],
            b"\0asm"
        );
        assert_eq!(
            find_compiler("1.85.1", &cargo_home).unwrap().version,
            "1.85.1"
        );
    }
}
