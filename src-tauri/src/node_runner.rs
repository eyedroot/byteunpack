use semver::Version;
use serde::Serialize;
use std::{
    collections::HashSet,
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    thread,
    time::{Duration, Instant},
};
use tauri::WebviewWindow;

const MAX_SOURCE: usize = 6 * 1024 * 1024;
const MAX_OUTPUT: usize = 1024 * 1024;
const EXECUTION_TIMEOUT: Duration = Duration::from_secs(10);
const VERSION_TIMEOUT: Duration = Duration::from_secs(3);
const NODE_SEARCH_TIMEOUT: Duration = Duration::from_secs(6);
const NODE_REQUIRED: &str = "Node.js 22.13 or newer was not found. Install Node.js and try again.";

#[derive(Debug, Serialize)]
pub(crate) struct NodeRunnerOutput {
    stdout: String,
    stderr: String,
    success: bool,
}

fn terminate(child: &mut Child) {
    #[cfg(unix)]
    unsafe {
        libc::kill(-(child.id() as i32), libc::SIGKILL);
    }
    let _ = child.kill();
    let _ = child.wait();
}

fn read_output(mut pipe: impl Read, too_large: Arc<AtomicBool>) -> Vec<u8> {
    let mut result = Vec::new();
    let mut chunk = [0; 8192];
    loop {
        match pipe.read(&mut chunk) {
            Ok(0) | Err(_) => break,
            Ok(count) => {
                let remaining = MAX_OUTPUT.saturating_sub(result.len());
                result.extend_from_slice(&chunk[..count.min(remaining)]);
                if count > remaining {
                    too_large.store(true, Ordering::Relaxed);
                    break;
                }
            }
        }
    }
    result
}

fn run_process(
    command: &mut Command,
    input: Stdio,
    timeout: Duration,
) -> Result<NodeRunnerOutput, String> {
    command
        .stdin(input)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let mut child = command
        .spawn()
        .map_err(|_| "Could not start Node.js.".to_owned())?;
    let stdout = child
        .stdout
        .take()
        .ok_or("Could not capture Node.js output.")?;
    let stderr = child
        .stderr
        .take()
        .ok_or("Could not capture Node.js output.")?;
    let too_large = Arc::new(AtomicBool::new(false));
    let stdout_limit = too_large.clone();
    let stderr_limit = too_large.clone();
    let stdout_reader = thread::spawn(move || read_output(stdout, stdout_limit));
    let stderr_reader = thread::spawn(move || read_output(stderr, stderr_limit));
    let started = Instant::now();
    let status = loop {
        if too_large.load(Ordering::Relaxed) {
            terminate(&mut child);
            break Err("Node.js output exceeded the 1 MB limit.".to_owned());
        }
        if started.elapsed() >= timeout {
            terminate(&mut child);
            break Err("Node.js execution timed out.".to_owned());
        }
        match child.try_wait() {
            Ok(Some(status)) => break Ok(status),
            Ok(None) => thread::sleep(Duration::from_millis(20)),
            Err(_) => {
                terminate(&mut child);
                break Err("Could not wait for Node.js.".to_owned());
            }
        }
    };
    let stdout = stdout_reader
        .join()
        .map_err(|_| "Could not capture Node.js output.")?;
    let stderr = stderr_reader
        .join()
        .map_err(|_| "Could not capture Node.js output.")?;
    if too_large.load(Ordering::Relaxed) {
        return Err("Node.js output exceeded the 1 MB limit.".into());
    }
    Ok(NodeRunnerOutput {
        stdout: String::from_utf8_lossy(&stdout).into_owned(),
        stderr: String::from_utf8_lossy(&stderr).into_owned(),
        success: status?.success(),
    })
}

fn node_candidates() -> Vec<PathBuf> {
    let name = format!("node{}", std::env::consts::EXE_SUFFIX);
    let mut paths: Vec<PathBuf> =
        std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default())
            .filter(|path| path.is_absolute())
            .map(|path| path.join(&name))
            .collect();
    if cfg!(unix) {
        paths.extend([
            PathBuf::from("/opt/homebrew/bin/node"),
            PathBuf::from("/usr/local/bin/node"),
            PathBuf::from("/usr/bin/node"),
        ]);
    }
    if let Some(home) = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }) {
        let versions = PathBuf::from(home).join(".nvm/versions/node");
        if let Ok(entries) = fs::read_dir(versions) {
            let mut installed: Vec<_> = entries
                .filter_map(Result::ok)
                .filter_map(|entry| {
                    let version =
                        Version::parse(entry.file_name().to_str()?.trim_start_matches('v')).ok()?;
                    Some((version, entry.path().join("bin").join(&name)))
                })
                .collect();
            installed.sort_by(|a, b| b.0.cmp(&a.0));
            paths.extend(installed.into_iter().map(|(_, path)| path));
        }
    }
    paths
}

fn find_node() -> Option<PathBuf> {
    let started = Instant::now();
    let mut seen = HashSet::new();
    for path in node_candidates() {
        if !path.is_file() {
            continue;
        }
        let identity = fs::canonicalize(&path).unwrap_or_else(|_| path.clone());
        if !seen.insert(identity) {
            continue;
        }
        let remaining = NODE_SEARCH_TIMEOUT.saturating_sub(started.elapsed());
        if remaining.is_zero() {
            break;
        }
        let mut command = Command::new(&path);
        command.env_clear().arg("--version");
        let Ok(output) = run_process(&mut command, Stdio::null(), VERSION_TIMEOUT.min(remaining))
        else {
            continue;
        };
        let Ok(version) = Version::parse(output.stdout.trim().trim_start_matches('v')) else {
            continue;
        };
        if output.success && version.pre.is_empty() && version >= Version::new(22, 13, 0) {
            return Some(path);
        }
    }
    None
}

fn run_node(path: &Path, source: &str, timeout: Duration) -> Result<NodeRunnerOutput, String> {
    if source.len() > MAX_SOURCE {
        return Err("Node.js source is too large.".into());
    }
    let directory = tempfile::tempdir().map_err(|_| "Could not prepare Node.js execution.")?;
    let source_path = directory.path().join("source.js");
    let mut source_file =
        fs::File::create(&source_path).map_err(|_| "Could not prepare Node.js execution.")?;
    source_file
        .write_all(source.as_bytes())
        .map_err(|_| "Could not prepare Node.js execution.")?;
    drop(source_file);
    let input = fs::File::open(source_path).map_err(|_| "Could not prepare Node.js execution.")?;
    let mut command = Command::new(path);
    command.env_clear().current_dir(directory.path()).args([
        "--input-type=module",
        "--enable-source-maps",
        "--permission",
        "--no-warnings",
        "--max-old-space-size=256",
        "-",
    ]);
    run_process(&mut command, Stdio::from(input), timeout)
}

#[tauri::command]
pub(crate) async fn node_runner_run(
    window: WebviewWindow,
    source: String,
) -> Result<NodeRunnerOutput, String> {
    if window.label() != "main" {
        return Err("Node Runner is only available in the main window.".into());
    }
    if source.len() > MAX_SOURCE {
        return Err("Node.js source is too large.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let path = find_node().ok_or(NODE_REQUIRED)?;
        run_node(&path, &source, EXECUTION_TIMEOUT)
    })
    .await
    .map_err(|_| "Node.js execution failed.")?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn executes_esm_and_captures_stdout_and_stderr() {
        let Some(node) = find_node() else { return };
        let output = run_node(
            &node,
            "console.log('hello'); console.error('note');",
            EXECUTION_TIMEOUT,
        )
        .unwrap();
        assert!(output.success);
        assert_eq!(output.stdout, "hello\n");
        assert_eq!(output.stderr, "note\n");
    }

    #[test]
    fn returns_node_failure_with_error_output() {
        let Some(node) = find_node() else { return };
        let output = run_node(
            &node,
            "throw new Error('example failure')",
            EXECUTION_TIMEOUT,
        )
        .unwrap();
        assert!(!output.success);
        assert!(output.stderr.contains("example failure"));
    }

    #[test]
    fn stops_nonterminating_programs() {
        let Some(node) = find_node() else { return };
        let error = run_node(&node, "while (true) {}", Duration::from_millis(250)).unwrap_err();
        assert_eq!(error, "Node.js execution timed out.");
    }

    #[test]
    fn bounds_output_and_source() {
        let Some(node) = find_node() else { return };
        let error = run_node(
            &node,
            "console.log('a'.repeat(2 * 1024 * 1024))",
            EXECUTION_TIMEOUT,
        )
        .unwrap_err();
        assert_eq!(error, "Node.js output exceeded the 1 MB limit.");
        assert_eq!(
            run_node(&node, &"a".repeat(MAX_SOURCE + 1), EXECUTION_TIMEOUT).unwrap_err(),
            "Node.js source is too large."
        );
    }
}
