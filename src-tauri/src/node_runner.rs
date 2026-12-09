use semver::Version;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    collections::HashSet,
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    thread,
    time::{Duration, Instant},
};
use tauri::{Manager, WebviewWindow};

const MAX_SOURCE: usize = 6 * 1024 * 1024;
const MAX_OUTPUT: usize = 1024 * 1024;
const EXECUTION_TIMEOUT: Duration = Duration::from_secs(10);
const VERSION_TIMEOUT: Duration = Duration::from_secs(3);
const NODE_SEARCH_TIMEOUT: Duration = Duration::from_secs(6);
const NODE_REQUIRED: &str =
    "Node.js 22.13 or newer is required. Choose Install & Run if available.";
const INSTALL_VERSION: &str = "26.14.0";
const MAX_DOWNLOAD: u64 = 128 * 1024 * 1024;
const MAX_BINARY: u64 = 256 * 1024 * 1024;
static INSTALL_LOCK: Mutex<()> = Mutex::new(());

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct NodeRunnerStatus {
    version: Option<String>,
    install_version: Option<&'static str>,
}

struct NodeRuntime {
    path: PathBuf,
    version: String,
}

struct NodeArtifact {
    name: &'static str,
    sha256: &'static str,
    compressed: bool,
}

fn artifact() -> Option<NodeArtifact> {
    // Pin the official release checksums so only known binaries can be installed.
    let (name, sha256, compressed) = match (std::env::consts::OS, std::env::consts::ARCH) {
        ("macos", "aarch64") => (
            "node-v26.14.0-darwin-arm64.tar.gz",
            "1c65aaa7d4f1a86e3448f09c536ea45f6e23e2ef472390eee080e9a8deb9a1fe",
            true,
        ),
        ("macos", "x86_64") => (
            "node-v26.14.0-darwin-x64.tar.gz",
            "beb83702da2b17cef03a9b714ece776ccdc4cc424c21d6403e4f5d12d9a74ce8",
            true,
        ),
        ("linux", "aarch64") => (
            "node-v26.14.0-linux-arm64.tar.gz",
            "206121672327663b8b41d73a3a72bd412f4e5d336aad55cbdb3abe4af06787c7",
            true,
        ),
        ("linux", "x86_64") => (
            "node-v26.14.0-linux-x64.tar.gz",
            "a7fa9204c3f21869de0e3e6658ad8fbd119ade99de373d5791c3b72a7f34341c",
            true,
        ),
        ("windows", "aarch64") => (
            "win-arm64/node.exe",
            "9293a4d810886722876081fb58cbc0eef998dbc680e49dbe05d7a38af5b909b3",
            false,
        ),
        ("windows", "x86_64") => (
            "win-x64/node.exe",
            "14c768f33959dd5678c37be4d8c31784f6821dedd3b7fe49831858d6d1345623",
            false,
        ),
        _ => return None,
    };
    Some(NodeArtifact {
        name,
        sha256,
        compressed,
    })
}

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

fn find_node() -> Option<NodeRuntime> {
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
        if let Some(version) = node_version(&path, VERSION_TIMEOUT.min(remaining)) {
            return Some(NodeRuntime { path, version });
        }
    }
    None
}

fn node_version(path: &Path, timeout: Duration) -> Option<String> {
    let mut command = Command::new(path);
    command.env_clear().arg("--version");
    let output = run_process(&mut command, Stdio::null(), timeout).ok()?;
    let version = Version::parse(output.stdout.trim().trim_start_matches('v')).ok()?;
    (output.success && version.pre.is_empty() && version >= Version::new(22, 13, 0))
        .then(|| version.to_string())
}

fn private_binary(directory: &Path) -> PathBuf {
    directory
        .join("node-runner")
        .join(INSTALL_VERSION)
        .join(format!("node{}", std::env::consts::EXE_SUFFIX))
}

fn installed_node(directory: &Path) -> Option<NodeRuntime> {
    find_node().or_else(|| {
        let path = private_binary(directory);
        let version = node_version(&path, VERSION_TIMEOUT)?;
        (version == INSTALL_VERSION).then_some(NodeRuntime { path, version })
    })
}

fn download_artifact(artifact: &NodeArtifact, destination: &mut fs::File) -> Result<(), String> {
    let url = format!(
        "https://nodejs.org/dist/v{INSTALL_VERSION}/{}",
        artifact.name
    );
    let mut response = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(180))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|error| error.to_string())?
        .get(url)
        .send()
        .and_then(|response| response.error_for_status())
        .map_err(|error| format!("Node.js download failed: {error}"))?;
    copy_verified(&mut response, destination, artifact.sha256)
}

fn copy_verified(
    source: &mut impl Read,
    destination: &mut fs::File,
    expected: &str,
) -> Result<(), String> {
    let mut digest = Sha256::new();
    let mut total = 0_u64;
    let mut buffer = [0; 64 * 1024];
    loop {
        let count = source
            .read(&mut buffer)
            .map_err(|error| error.to_string())?;
        if count == 0 {
            break;
        }
        total += count as u64;
        if total > MAX_DOWNLOAD {
            return Err("Node.js download is too large.".into());
        }
        digest.update(&buffer[..count]);
        destination
            .write_all(&buffer[..count])
            .map_err(|error| error.to_string())?;
    }
    if format!("{:x}", digest.finalize()) != expected {
        return Err("Node.js download checksum does not match.".into());
    }
    Ok(())
}

fn extract_binary(
    artifact: &NodeArtifact,
    archive: &Path,
    destination: &mut fs::File,
) -> Result<(), String> {
    let source = fs::File::open(archive).map_err(|error| error.to_string())?;
    if !artifact.compressed {
        let copied = std::io::copy(&mut source.take(MAX_BINARY + 1), destination)
            .map_err(|error| error.to_string())?;
        if copied == 0 || copied > MAX_BINARY {
            return Err("Invalid Node.js binary size.".into());
        }
        return Ok(());
    }
    let expected = format!("{}/bin/node", artifact.name.trim_end_matches(".tar.gz"));
    let mut found = false;
    let mut archive = tar::Archive::new(flate2::read::GzDecoder::new(source));
    for entry in archive.entries().map_err(|error| error.to_string())? {
        let mut entry = entry.map_err(|error| error.to_string())?;
        if entry.path().map_err(|error| error.to_string())?.as_ref() != Path::new(&expected) {
            continue;
        }
        if found || !entry.header().entry_type().is_file() {
            return Err("Invalid Node.js archive entry.".into());
        }
        let size = entry.header().size().map_err(|error| error.to_string())?;
        if size == 0 || size > MAX_BINARY {
            return Err("Invalid Node.js binary size.".into());
        }
        let copied = std::io::copy(&mut entry, destination).map_err(|error| error.to_string())?;
        if copied != size {
            return Err("Incomplete Node.js binary.".into());
        }
        found = true;
    }
    if !found {
        return Err("Node.js binary was not found in the archive.".into());
    }
    Ok(())
}

fn install_node(directory: &Path) -> Result<NodeRuntime, String> {
    let _lock = INSTALL_LOCK
        .lock()
        .map_err(|_| "Node.js installation lock is unavailable.")?;
    if let Some(runtime) = installed_node(directory) {
        return Ok(runtime);
    }
    let artifact = artifact().ok_or("Node.js installation is unavailable for this platform.")?;
    let target = private_binary(directory);
    let parent = target
        .parent()
        .ok_or("Node.js installation path is unavailable.")?;
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    let mut archive = tempfile::NamedTempFile::new_in(parent).map_err(|error| error.to_string())?;
    download_artifact(&artifact, archive.as_file_mut())?;
    let mut binary = tempfile::Builder::new()
        .suffix(std::env::consts::EXE_SUFFIX)
        .tempfile_in(parent)
        .map_err(|error| error.to_string())?;
    extract_binary(&artifact, archive.path(), binary.as_file_mut())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(binary.path(), fs::Permissions::from_mode(0o700))
            .map_err(|error| error.to_string())?;
    }
    binary
        .as_file_mut()
        .sync_all()
        .map_err(|error| error.to_string())?;
    let binary = binary.into_temp_path();
    let version = node_version(&binary, VERSION_TIMEOUT)
        .filter(|version| version == INSTALL_VERSION)
        .ok_or("Downloaded Node.js binary could not be verified.")?;
    binary
        .persist(&target)
        .map_err(|error| format!("Could not install Node.js: {}", error.error))?;
    Ok(NodeRuntime {
        path: target,
        version,
    })
}

fn select_node(
    install: bool,
    find: impl FnOnce() -> Option<NodeRuntime>,
    install_node: impl FnOnce() -> Result<NodeRuntime, String>,
) -> Result<NodeRuntime, String> {
    match find() {
        Some(runtime) => Ok(runtime),
        None if install => install_node(),
        None => Err(NODE_REQUIRED.into()),
    }
}

#[tauri::command]
pub(crate) async fn node_runner_status(window: WebviewWindow) -> Result<NodeRunnerStatus, String> {
    if window.label() != "main" {
        return Err("Node Runner is only available in the main window.".into());
    }
    let directory = window
        .app_handle()
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    tauri::async_runtime::spawn_blocking(move || NodeRunnerStatus {
        version: installed_node(&directory).map(|runtime| runtime.version),
        install_version: artifact().map(|_| INSTALL_VERSION),
    })
    .await
    .map_err(|_| "Could not check Node.js availability.".into())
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
    install: bool,
) -> Result<NodeRunnerOutput, String> {
    if window.label() != "main" {
        return Err("Node Runner is only available in the main window.".into());
    }
    if source.len() > MAX_SOURCE {
        return Err("Node.js source is too large.".into());
    }
    let directory = window
        .app_handle()
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        let runtime = select_node(
            install,
            || installed_node(&directory),
            || install_node(&directory),
        )?;
        run_node(&runtime.path, &source, EXECUTION_TIMEOUT)
    })
    .await
    .map_err(|_| "Node.js execution failed.")?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    #[test]
    fn selects_existing_node_and_requires_explicit_install() {
        let installs = Cell::new(0);
        let make_runtime = || NodeRuntime {
            path: PathBuf::from("node"),
            version: "26.14.0".into(),
        };
        let existing = select_node(
            true,
            || Some(make_runtime()),
            || {
                installs.set(installs.get() + 1);
                Ok(make_runtime())
            },
        )
        .unwrap();
        assert_eq!(existing.version, "26.14.0");
        assert_eq!(installs.get(), 0);
        assert!(select_node(
            false,
            || None,
            || {
                installs.set(installs.get() + 1);
                Ok(make_runtime())
            }
        )
        .is_err());
        assert_eq!(installs.get(), 0);
        assert!(select_node(
            true,
            || None,
            || {
                installs.set(installs.get() + 1);
                Ok(make_runtime())
            }
        )
        .is_ok());
        assert_eq!(installs.get(), 1);
    }

    #[test]
    fn verifies_download_hash_before_extracting() {
        let mut file = tempfile::tempfile().unwrap();
        let content = b"Node download fixture";
        let expected = format!("{:x}", Sha256::digest(content));
        assert!(copy_verified(&mut &content[..], &mut file, &expected).is_ok());
        let mut file = tempfile::tempfile().unwrap();
        assert!(copy_verified(&mut &content[..], &mut file, &"0".repeat(64))
            .unwrap_err()
            .contains("checksum"));
    }

    #[test]
    fn extracts_only_the_expected_regular_binary() {
        let dir = tempfile::tempdir().unwrap();
        let archive_path = dir.path().join("download.tar.gz");
        let compressed = fs::File::create(&archive_path).unwrap();
        let encoder = flate2::write::GzEncoder::new(compressed, flate2::Compression::default());
        let mut archive = tar::Builder::new(encoder);
        let mut header = tar::Header::new_gnu();
        header.set_size(4);
        header.set_mode(0o755);
        header.set_cksum();
        archive
            .append_data(&mut header, "node-v26.14.0-test/bin/node", &b"node"[..])
            .unwrap();
        let encoder = archive.into_inner().unwrap();
        encoder.finish().unwrap();
        let artifact = NodeArtifact {
            name: "node-v26.14.0-test.tar.gz",
            sha256: "",
            compressed: true,
        };
        let mut output = tempfile::tempfile().unwrap();
        extract_binary(&artifact, &archive_path, &mut output).unwrap();
        use std::io::{Seek, SeekFrom};
        output.seek(SeekFrom::Start(0)).unwrap();
        let mut bytes = Vec::new();
        output.read_to_end(&mut bytes).unwrap();
        assert_eq!(bytes, b"node");
        let wrong = NodeArtifact {
            name: "different.tar.gz",
            sha256: "",
            compressed: true,
        };
        assert!(extract_binary(&wrong, &archive_path, &mut tempfile::tempfile().unwrap()).is_err());
    }

    #[test]
    fn executes_esm_and_captures_stdout_and_stderr() {
        let Some(node) = find_node() else { return };
        let output = run_node(
            &node.path,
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
            &node.path,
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
        let error =
            run_node(&node.path, "while (true) {}", Duration::from_millis(250)).unwrap_err();
        assert_eq!(error, "Node.js execution timed out.");
    }

    #[test]
    fn bounds_output_and_source() {
        let Some(node) = find_node() else { return };
        let error = run_node(
            &node.path,
            "console.log('a'.repeat(2 * 1024 * 1024))",
            EXECUTION_TIMEOUT,
        )
        .unwrap_err();
        assert_eq!(error, "Node.js output exceeded the 1 MB limit.");
        assert_eq!(
            run_node(&node.path, &"a".repeat(MAX_SOURCE + 1), EXECUTION_TIMEOUT).unwrap_err(),
            "Node.js source is too large."
        );
    }
}
