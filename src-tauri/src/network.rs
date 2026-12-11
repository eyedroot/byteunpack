use std::{
    collections::HashMap,
    io::{Read, Seek, SeekFrom},
    net::IpAddr,
    process::{Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};

use serde::Serialize;
use tauri::{AppHandle, Manager, State, WebviewWindow};

#[derive(Default)]
pub(crate) struct NetworkState {
    requests: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct NetworkResult {
    output: String,
    elapsed_ms: u64,
}

fn valid_host(host: &str) -> bool {
    if host.parse::<IpAddr>().is_ok() {
        return true;
    }
    if host.is_empty() || host.len() > 253 || !host.is_ascii() {
        return false;
    }
    let domain = host.strip_suffix('.').unwrap_or(host);
    !domain.is_empty()
        && domain.split('.').all(|label| {
            !label.is_empty()
                && label.len() <= 63
                && !label.starts_with('-')
                && !label.ends_with('-')
                && label
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
        })
}

fn command_for(
    tool: &str,
    host: &str,
    record: &str,
    short: bool,
) -> Result<(Command, Duration), String> {
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (tool, host, record, short);
        return Err("Network diagnostics are available on macOS.".into());
    }
    #[cfg(target_os = "macos")]
    {
        if matches!(tool, "dns-lookup" | "ping" | "traceroute") && !valid_host(host) {
            return Err("Enter a valid domain or IP address.".into());
        }
        match tool {
            "dns-lookup" => {
                if !matches!(
                    record,
                    "A" | "AAAA" | "CNAME" | "MX" | "NS" | "TXT" | "SOA" | "PTR" | "SRV" | "CAA"
                ) {
                    return Err("Unsupported DNS record type.".into());
                }
                let mut command = Command::new("/usr/bin/dig");
                // User-specific .digrc flags can override the selected output format.
                command.env_remove("HOME");
                if record == "PTR" && host.parse::<IpAddr>().is_ok() {
                    command.args(["-x", host]);
                } else {
                    command.args(["-q", host, "-t", record]);
                }
                if short {
                    command.arg("+short");
                } else {
                    command.args(["+noall", "+answer", "+comments", "+stats"]);
                }
                command.args(["+time=3", "+tries=1"]);
                Ok((command, Duration::from_secs(10)))
            }
            "traceroute" => {
                let binary = if host.parse::<std::net::Ipv6Addr>().is_ok() {
                    "/usr/sbin/traceroute6"
                } else {
                    "/usr/sbin/traceroute"
                };
                let mut command = Command::new(binary);
                command.args(["-n", "-m", "20", "-q", "1", "-w", "1", host]);
                Ok((command, Duration::from_secs(35)))
            }
            "ping" => {
                let mut command = if host.parse::<std::net::Ipv6Addr>().is_ok() {
                    Command::new("/sbin/ping6")
                } else {
                    let mut command = Command::new("/sbin/ping");
                    command.args(["-W", "1000", "-t", "8"]);
                    command
                };
                command.args(["-n", "-c", "4", host]);
                Ok((command, Duration::from_secs(25)))
            }
            "speed-test" => {
                let mut command = Command::new("/usr/bin/networkQuality");
                command.args(["-c", "-M", "45"]);
                Ok((command, Duration::from_secs(60)))
            }
            _ => Err("Unsupported network tool.".into()),
        }
    }
}

fn speed_output(raw: &str) -> Result<String, String> {
    let value: serde_json::Value = serde_json::from_str(raw)
        .map_err(|_| "Could not read network speed results.".to_string())?;
    let mut lines = Vec::new();
    for (key, label) in [("dl_throughput", "Download"), ("ul_throughput", "Upload")] {
        if let Some(bits_per_second) = value.get(key).and_then(|item| item.as_f64()) {
            lines.push(format!(
                "{label}: {:.2} Mbps",
                bits_per_second / 1_000_000.0
            ));
        }
    }
    if let Some(latency) = value.get("base_rtt").and_then(|item| item.as_f64()) {
        lines.push(format!("Idle latency: {latency:.2} ms"));
    }
    if let Some(rpm) = value.get("responsiveness").and_then(|item| item.as_f64()) {
        lines.push(format!("Responsiveness: {rpm:.0} RPM"));
    }
    if lines.is_empty() {
        return Err("Network speed results did not contain measurements.".into());
    }
    if let Some(interface) = value.get("interface_name").and_then(|item| item.as_str()) {
        lines.push(format!("Interface: {interface}"));
    }
    Ok(lines.join("\n"))
}

fn run_command(
    mut command: Command,
    timeout: Duration,
    cancelled: &AtomicBool,
    tool: &str,
    on_output: Option<&dyn Fn(String)>,
) -> Result<NetworkResult, String> {
    let mut stdout = tempfile::tempfile().map_err(|error| error.to_string())?;
    let mut stderr = tempfile::tempfile().map_err(|error| error.to_string())?;
    command
        .stdin(Stdio::null())
        .stdout(Stdio::from(
            stdout.try_clone().map_err(|error| error.to_string())?,
        ))
        .stderr(Stdio::from(
            stderr.try_clone().map_err(|error| error.to_string())?,
        ));
    if cancelled.load(Ordering::SeqCst) {
        return Err("Cancelled".into());
    }
    let started = Instant::now();
    let mut child = command
        .spawn()
        .map_err(|error| format!("Could not start network diagnostic: {error}"))?;
    #[cfg(target_os = "macos")]
    let mut streamed = Vec::new();
    let status = loop {
        if cancelled.load(Ordering::SeqCst) || started.elapsed() >= timeout {
            let _ = child.kill();
            let _ = child.wait();
            return Err(if cancelled.load(Ordering::SeqCst) {
                "Cancelled".into()
            } else {
                "Network diagnostic timed out.".into()
            });
        }
        #[cfg(target_os = "macos")]
        if let Some(send) = on_output {
            // The child shares the file offset. A positional read leaves its writes undisturbed.
            use std::os::unix::fs::FileExt;
            let mut chunk = [0; 4096];
            if let Ok(count) = stdout.read_at(&mut chunk, streamed.len() as u64) {
                if count > 0 && streamed.len() < 256 * 1024 {
                    streamed.extend_from_slice(&chunk[..count]);
                    send(String::from_utf8_lossy(&streamed).into_owned());
                }
            }
        }
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) => std::thread::sleep(Duration::from_millis(50)),
            Err(error) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(error.to_string());
            }
        }
    };
    stdout
        .seek(SeekFrom::Start(0))
        .map_err(|error| error.to_string())?;
    stderr
        .seek(SeekFrom::Start(0))
        .map_err(|error| error.to_string())?;
    let mut output = String::new();
    stdout
        .take(256 * 1024)
        .read_to_string(&mut output)
        .map_err(|error| error.to_string())?;
    let mut errors = String::new();
    stderr
        .take(16 * 1024)
        .read_to_string(&mut errors)
        .map_err(|error| error.to_string())?;
    if !status.success() && !(tool == "ping" && output.contains("packets transmitted")) {
        let details = [errors.trim(), output.trim()]
            .into_iter()
            .filter(|part| !part.is_empty())
            .collect::<Vec<_>>()
            .join("\n");
        return Err(if details.is_empty() {
            format!("Network diagnostic exited with status {status}.")
        } else {
            details
        });
    }
    if tool == "speed-test" {
        output = speed_output(&output)?;
    } else if !errors.trim().is_empty() {
        output = format!("{}\n{}", errors.trim(), output.trim());
    }
    Ok(NetworkResult {
        output: output.trim().to_owned(),
        elapsed_ms: started.elapsed().as_millis().min(u64::MAX as u128) as u64,
    })
}

#[tauri::command]
pub(crate) async fn network_run(
    window: WebviewWindow,
    app: AppHandle,
    request_id: String,
    tool: String,
    host: String,
    record: String,
    short: bool,
    on_progress: tauri::ipc::Channel<String>,
) -> Result<NetworkResult, String> {
    if window.label() != "main" {
        return Err("Network diagnostics are unavailable in this window.".into());
    }
    if request_id.is_empty() || request_id.len() > 128 {
        return Err("Invalid run request.".into());
    }
    let (command, timeout) = command_for(&tool, host.trim(), &record, short)?;
    let cancelled = Arc::new(AtomicBool::new(false));
    let state = app.state::<NetworkState>();
    {
        let mut requests = state.requests.lock().map_err(|error| error.to_string())?;
        if requests.contains_key(&request_id) {
            return Err("Run request already exists.".into());
        }
        requests.insert(request_id.clone(), cancelled.clone());
    }
    let result = tauri::async_runtime::spawn_blocking(move || {
        let send = |output| {
            let _ = on_progress.send(output);
        };
        let stream = matches!(tool.as_str(), "ping" | "traceroute");
        run_command(command, timeout, &cancelled, &tool, stream.then_some(&send))
    })
    .await
    .map_err(|error| error.to_string());
    state
        .requests
        .lock()
        .map_err(|error| error.to_string())?
        .remove(&request_id);
    result?
}

#[tauri::command]
pub(crate) fn network_cancel(
    window: WebviewWindow,
    state: State<'_, NetworkState>,
    request_id: String,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Network diagnostics are unavailable in this window.".into());
    }
    if let Some(cancelled) = state
        .requests
        .lock()
        .map_err(|error| error.to_string())?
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
    fn accepts_domains_and_ips_but_not_command_options_or_urls() {
        for host in [
            "example.com",
            "_sip._tcp.example.com",
            "localhost",
            "example.com.",
            "127.0.0.1",
            "2001:db8::1",
        ] {
            assert!(valid_host(host), "{host}");
        }
        for host in [
            "",
            "-f",
            "@1.1.1.1",
            "example.com extra",
            "https://example.com",
            "a..com",
            "example.com;echo",
        ] {
            assert!(!valid_host(host), "{host}");
        }
    }

    #[test]
    fn formats_network_quality_measurements_in_correct_units() {
        let output = speed_output(r#"{"dl_throughput":123000000,"ul_throughput":45600000,"base_rtt":8.25,"responsiveness":600,"interface_name":"en0"}"#).unwrap();
        assert!(output.contains("Download: 123.00 Mbps"));
        assert!(output.contains("Upload: 45.60 Mbps"));
        assert!(output.contains("Idle latency: 8.25 ms"));
        assert!(output.contains("Responsiveness: 600 RPM"));
        assert!(speed_output("{}").is_err());
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn rejects_invalid_targets_and_record_types_before_spawning() {
        assert!(command_for("dns-lookup", "example.com", "AXFR", false).is_err());
        assert!(command_for("dns-lookup", "-x", "A", false).is_err());
        assert!(command_for("traceroute", "example.com;id", "", false).is_err());
        assert!(command_for("dns-lookup", "127.0.0.1", "PTR", true).is_ok());
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn traceroute_executes_on_loopback() {
        let (command, timeout) = command_for("traceroute", "127.0.0.1", "", false).unwrap();
        let output = run_command(
            command,
            timeout,
            &AtomicBool::new(false),
            "traceroute",
            None,
        )
        .unwrap();
        assert!(output.output.contains("127.0.0.1"));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn ping_executes_on_loopback() {
        let (command, timeout) = command_for("ping", "127.0.0.1", "", false).unwrap();
        let snapshots = std::cell::RefCell::new(Vec::new());
        let capture = |text| snapshots.borrow_mut().push(text);
        let output = run_command(
            command,
            timeout,
            &AtomicBool::new(false),
            "ping",
            Some(&capture),
        )
        .unwrap();
        assert!(snapshots
            .borrow()
            .iter()
            .any(|text: &String| { text.contains("icmp_seq=0") && !text.contains("icmp_seq=1") }));
        assert!(output.output.contains("4 packets transmitted"));
        assert!(
            output.output.contains("0.0% packet loss") || output.output.contains("0% packet loss")
        );
    }

    #[cfg(unix)]
    #[test]
    fn process_can_be_cancelled() {
        let cancelled = Arc::new(AtomicBool::new(false));
        let flag = cancelled.clone();
        let thread = std::thread::spawn(move || {
            let mut command = Command::new("/bin/sleep");
            command.arg("10");
            run_command(command, Duration::from_secs(15), &flag, "test", None)
        });
        std::thread::sleep(Duration::from_millis(100));
        cancelled.store(true, Ordering::SeqCst);
        assert_eq!(thread.join().unwrap().err().as_deref(), Some("Cancelled"));
    }
}
