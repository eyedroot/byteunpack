use serde::Deserialize;

#[cfg(target_os = "macos")]
thread_local! {
    static DRAG_REGIONS: std::cell::RefCell<Option<(isize, Vec<DragRect>)>> =
        const { std::cell::RefCell::new(None) };
    static DRAG_STATE: std::cell::RefCell<Option<DragState>> =
        const { std::cell::RefCell::new(None) };
    static MOUSE_MONITOR: std::cell::RefCell<Option<objc2::rc::Retained<objc2::runtime::AnyObject>>> =
        const { std::cell::RefCell::new(None) };
}

#[cfg(target_os = "macos")]
#[derive(Clone)]
struct DragState {
    window: objc2::rc::Retained<objc2_app_kit::NSWindow>,
    mouse_origin: objc2_foundation::NSPoint,
    window_origin: objc2_foundation::NSPoint,
}

#[derive(Deserialize, Clone)]
pub(super) struct DragRect {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

#[cfg(target_os = "macos")]
pub(super) fn install_mouse_monitor() {
    use block2::RcBlock;
    use objc2_app_kit::{NSEvent, NSEventMask};
    let handler = RcBlock::new(|event: std::ptr::NonNull<NSEvent>| -> *mut NSEvent {
        let event_ref = unsafe { event.as_ref() };
        use objc2_app_kit::NSEventType;
        let kind = event_ref.r#type();
        if kind == NSEventType::LeftMouseUp {
            DRAG_STATE.with(|state| *state.borrow_mut() = None);
            return event.as_ptr();
        }
        if kind == NSEventType::LeftMouseDragged {
            let active = DRAG_STATE.with(|state| state.borrow().clone());
            if let Some(active) = active {
                let mouse = NSEvent::mouseLocation();
                active.window.setFrameOrigin(objc2_foundation::NSPoint::new(
                    active.window_origin.x + mouse.x - active.mouse_origin.x,
                    active.window_origin.y + mouse.y - active.mouse_origin.y,
                ));
            }
            return event.as_ptr();
        }
        DRAG_STATE.with(|state| *state.borrow_mut() = None);
        let Some(marker) = objc2::MainThreadMarker::new() else {
            return event.as_ptr();
        };
        let Some(window) = event_ref.window(marker) else {
            return event.as_ptr();
        };
        let location = event_ref.locationInWindow();
        let y = window.frame().size.height - location.y;
        let inside = DRAG_REGIONS.with(|saved| {
            let saved = saved.borrow();
            let Some((number, regions)) = saved.as_ref() else {
                return false;
            };
            *number == event_ref.windowNumber()
                && regions.iter().any(|rect| {
                    location.x >= rect.x
                        && location.x < rect.x + rect.width
                        && y >= rect.y
                        && y < rect.y + rect.height
                })
        });
        if inside && event_ref.clickCount() == 1 {
            let window_origin = window.frame().origin;
            let mouse_origin = NSEvent::mouseLocation();
            DRAG_STATE.with(|state| {
                *state.borrow_mut() = Some(DragState {
                    window,
                    mouse_origin,
                    window_origin,
                });
            });
        }
        event.as_ptr()
    });
    let monitor = unsafe {
        NSEvent::addLocalMonitorForEventsMatchingMask_handler(
            NSEventMask::LeftMouseDown | NSEventMask::LeftMouseDragged | NSEventMask::LeftMouseUp,
            &handler,
        )
    };
    MOUSE_MONITOR.with(|saved| *saved.borrow_mut() = monitor);
}

#[cfg(target_os = "macos")]
#[tauri::command]
pub(super) async fn set_drag_regions(
    window: tauri::WebviewWindow,
    regions: Vec<DragRect>,
) -> Result<(), String> {
    let (sender, receiver) = tokio::sync::oneshot::channel();
    let scheduled = window.clone();
    window
        .run_on_main_thread(move || {
            let result = (|| {
                use objc2_app_kit::NSWindow;
                if scheduled.label() != "main" {
                    return Err("Only the workspace supports custom drag regions".to_string());
                }
                let pointer =
                    scheduled.ns_window().map_err(|error| error.to_string())? as *mut NSWindow;
                let native = unsafe { pointer.as_ref() }.ok_or("Window unavailable")?;
                DRAG_REGIONS
                    .with(|saved| *saved.borrow_mut() = Some((native.windowNumber(), regions)));
                Ok(())
            })();
            let _ = sender.send(result);
        })
        .map_err(|error| error.to_string())?;
    receiver.await.map_err(|error| error.to_string())?
}

#[cfg(not(target_os = "macos"))]
#[tauri::command]
pub(super) async fn set_drag_regions(
    _window: tauri::WebviewWindow,
    _regions: Vec<DragRect>,
) -> Result<(), String> {
    Ok(())
}
