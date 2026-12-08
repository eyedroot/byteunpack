use std::{
    io::{self, Write},
    os::unix::process::CommandExt,
    path::Path,
    process::{Child, ChildStdin, Command, Stdio},
};

const HELPER: &str = r#"
IFS= read -r armed || exit 0
[ "$armed" = "relaunch" ] || exit 0
opener=$1
pid=$2
shift 2
attempt=0
while kill -0 "$pid" 2>/dev/null; do
    [ "$attempt" -lt 300 ] || exit 1
    /bin/sleep 0.1
    attempt=$((attempt + 1))
done
exec "$opener" "$@"
"#;

pub(super) struct Relaunch {
    child: Child,
    input: Option<ChildStdin>,
    armed: bool,
}

impl Relaunch {
    pub(super) fn prepare(bundle: &Path) -> io::Result<Self> {
        let mut command = Command::new("/bin/sh");
        command
            .arg("-c")
            .arg(HELPER)
            .arg("byteunpack-relaunch")
            .arg("/usr/bin/open")
            .arg(std::process::id().to_string())
            .arg(bundle)
            .arg("--args")
            .args(std::env::args_os().skip(1))
            .process_group(0)
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        let mut child = command.spawn()?;
        let input = child
            .stdin
            .take()
            .ok_or_else(|| io::Error::other("Relaunch pipe unavailable"))?;
        Ok(Self {
            child,
            input: Some(input),
            armed: false,
        })
    }

    pub(super) fn arm(mut self) -> io::Result<()> {
        self.input
            .take()
            .ok_or_else(|| io::Error::other("Relaunch pipe unavailable"))?
            .write_all(b"relaunch\n")?;
        self.armed = true;
        Ok(())
    }
}

impl Drop for Relaunch {
    fn drop(&mut self) {
        // EOF cancels an unarmed helper while the app is still alive.
        drop(self.input.take());
        if !self.armed {
            let _ = self.child.wait();
        }
    }
}

pub(super) fn app_bundle(app: &tauri::AppHandle) -> io::Result<std::path::PathBuf> {
    use tauri::Manager;

    let executable = tauri::process::current_binary(&app.env())?;
    let macos = executable
        .parent()
        .filter(|path| path.file_name().is_some_and(|name| name == "MacOS"));
    let contents = macos
        .and_then(Path::parent)
        .filter(|path| path.file_name().is_some_and(|name| name == "Contents"));
    contents
        .and_then(Path::parent)
        .filter(|path| path.extension().is_some_and(|ext| ext == "app"))
        .map(Path::to_path_buf)
        .ok_or_else(|| io::Error::other("Cannot identify the running app bundle"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, thread, time::Duration};

    #[test]
    fn helper_reopens_only_after_arming_and_process_exit() {
        let marker =
            std::env::temp_dir().join(format!("byteunpack-relaunch-test-{}", std::process::id()));
        let mut target = Command::new("/bin/sleep").arg("0.5").spawn().unwrap();
        let mut helper = Command::new("/bin/sh")
            .args([
                "-c",
                HELPER,
                "test",
                "/usr/bin/touch",
                &target.id().to_string(),
            ])
            .arg(&marker)
            .stdin(Stdio::piped())
            .spawn()
            .unwrap();
        helper
            .stdin
            .take()
            .unwrap()
            .write_all(b"relaunch\n")
            .unwrap();
        thread::sleep(Duration::from_millis(150));
        assert!(!marker.exists());
        target.wait().unwrap();
        assert!(helper.wait().unwrap().success());
        assert!(marker.exists());
        fs::remove_file(&marker).unwrap();

        let mut canceled = Command::new("/bin/sh")
            .args(["-c", HELPER, "test", "/usr/bin/touch", "0"])
            .arg(&marker)
            .stdin(Stdio::piped())
            .spawn()
            .unwrap();
        drop(canceled.stdin.take());
        assert!(canceled.wait().unwrap().success());
        assert!(!marker.exists());
    }
}
