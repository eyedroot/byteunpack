#[tauri::command]
pub(super) async fn open_input_monitoring_settings(
    window: tauri::WebviewWindow,
) -> Result<(), String> {
    if window.label() != "settings" {
        return Err("This action is unavailable in this window.".into());
    }

    #[cfg(target_os = "macos")]
    {
        let (send, receive) = tokio::sync::oneshot::channel();
        window
            .run_on_main_thread(move || {
                let _ = send.send(open_settings());
            })
            .map_err(|error| error.to_string())?;
        receive.await.map_err(|error| error.to_string())?
    }

    #[cfg(not(target_os = "macos"))]
    Err("Input Monitoring settings are only available on macOS.".into())
}

#[cfg(target_os = "macos")]
fn open_settings() -> Result<(), String> {
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSApplication, NSWorkspace};
    use objc2_foundation::{NSString, NSURL};

    let mtm = MainThreadMarker::new().ok_or("System Settings requires the main thread.")?;
    let url = NSURL::URLWithString(&NSString::from_str(
        "x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent",
    ))
    .ok_or("The Input Monitoring settings link is invalid.")?;
    // Hand activation to System Settings while ByteUnpack's settings window owns it.
    NSApplication::sharedApplication(mtm).yieldActivationToApplicationWithBundleIdentifier(
        &NSString::from_str("com.apple.systempreferences"),
    );
    if NSWorkspace::sharedWorkspace().openURL(&url) {
        Ok(())
    } else {
        Err("macOS could not open Input Monitoring settings.".into())
    }
}
