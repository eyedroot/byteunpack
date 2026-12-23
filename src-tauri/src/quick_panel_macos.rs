use std::cell::RefCell;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};

use crate::quick_panel_state::PanelState;
use objc2::{define_class, msg_send, rc::Retained, MainThreadOnly};
use objc2_app_kit::{
    NSBackingStoreType, NSEvent, NSEventType, NSPanel, NSResponder, NSWindow, NSWindowButton,
    NSWindowCollectionBehavior, NSWindowStyleMask, NSWindowTitleVisibility,
};
use objc2_foundation::{MainThreadMarker, NSPoint, NSRect, NSSize, NSString};
use tauri::{AppHandle, Manager, WebviewWindow};

static RTL: AtomicBool = AtomicBool::new(false);

#[derive(Clone, Copy)]
struct HeaderDrag {
    pointer: NSPoint,
    frame: NSRect,
    resize: bool,
}

fn top_left_corner(location: NSPoint, size: NSSize) -> bool {
    location.x <= 16.0 && location.y >= size.height - 16.0
}

fn resize_from_top_left(frame: NSRect, dx: f64, dy: f64, minimum: NSSize) -> NSRect {
    let width = (frame.size.width - dx).max(minimum.width);
    let height = (frame.size.height + dy).max(minimum.height);
    NSRect::new(
        NSPoint::new(frame.origin.x + frame.size.width - width, frame.origin.y),
        NSSize::new(width, height),
    )
}

fn draggable_header(x: f64, width: f64, rtl: bool) -> bool {
    if rtl {
        x > 48.0
    } else {
        x < width - 48.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn corner_resize_keeps_bottom_right_fixed_at_minimum_size_and_when_growing() {
        let frame = NSRect::new(NSPoint::new(100.0, 50.0), NSSize::new(680.0, 480.0));
        assert!(top_left_corner(NSPoint::new(10.0, 470.0), frame.size));
        assert!(!top_left_corner(NSPoint::new(20.0, 470.0), frame.size));
        assert!(!top_left_corner(NSPoint::new(10.0, 460.0), frame.size));
        let minimum = NSSize::new(410.0, 340.0);
        assert_eq!(
            resize_from_top_left(frame, 400.0, -200.0, minimum),
            NSRect::new(NSPoint::new(370.0, 50.0), minimum)
        );
        assert_eq!(
            resize_from_top_left(frame, -80.0, 60.0, minimum),
            NSRect::new(NSPoint::new(20.0, 50.0), NSSize::new(760.0, 540.0))
        );
    }

    #[test]
    fn leaves_close_control_interactive_in_both_directions() {
        assert!(draggable_header(100.0, 680.0, false));
        assert!(!draggable_header(660.0, 680.0, false));
        assert!(!draggable_header(20.0, 680.0, true));
        assert!(draggable_header(100.0, 680.0, true));
    }
}

pub(super) fn set_language(rtl: bool, title: &str) {
    RTL.store(rtl, Ordering::Relaxed);
    PANEL.with(|cell| {
        if let Some(panel) = cell.borrow().as_ref() {
            panel.setTitle(&NSString::from_str(title));
        }
    });
}

define_class!(
    #[unsafe(super(NSPanel))]
    #[thread_kind = MainThreadOnly]
    #[name = "ByteUnpackQuickPanel"]
    struct QuickPanel;

    impl QuickPanel {
        #[unsafe(method(canBecomeKeyWindow))]
        fn can_become_key_window(&self) -> bool { true }

        #[unsafe(method(canBecomeMainWindow))]
        fn can_become_main_window(&self) -> bool { false }

        #[unsafe(method(sendEvent:))]
        fn send_event(&self, event: &NSEvent) {
            let kind = event.r#type();
            if kind == NSEventType::LeftMouseDown {
                let location = event.locationInWindow();
                let frame = self.frame();
                let resize = top_left_corner(location, frame.size);
                let on_header = location.y > frame.size.height - 48.0
                    && draggable_header(location.x, frame.size.width, RTL.load(Ordering::Relaxed));
                HEADER_DRAG.with(|drag| *drag.borrow_mut() = (resize || on_header).then(|| HeaderDrag {
                    pointer: NSEvent::mouseLocation(),
                    frame,
                    resize,
                }));
                if resize || on_header {
                    return;
                }
            } else if kind == NSEventType::LeftMouseDragged {
                if let Some(drag) = HEADER_DRAG.with(|drag| *drag.borrow()) {
                    let pointer = NSEvent::mouseLocation();
                    let dx = pointer.x - drag.pointer.x;
                    let dy = pointer.y - drag.pointer.y;
                    if drag.resize {
                        let frame = resize_from_top_left(drag.frame, dx, dy, self.contentMinSize());
                        self.setFrame_display(frame, true);
                    } else {
                        self.setFrameOrigin(NSPoint::new(
                            drag.frame.origin.x + dx,
                            drag.frame.origin.y + dy,
                        ));
                    }
                    return;
                }
            } else if kind == NSEventType::LeftMouseUp
                && HEADER_DRAG.with(|drag| drag.borrow_mut().take().is_some())
            {
                save_panel(self);
                return;
            }
            unsafe { let _: () = msg_send![super(self), sendEvent: event]; }
            if kind == NSEventType::LeftMouseUp {
                save_panel(self);
            }
        }
    }
);

thread_local! {
    static PANEL: RefCell<Option<Retained<QuickPanel>>> = const { RefCell::new(None) };
    static STATE_PATH: RefCell<Option<PathBuf>> = const { RefCell::new(None) };
    static LAST_FRAME: RefCell<Option<NSRect>> = const { RefCell::new(None) };
    static HEADER_DRAG: RefCell<Option<HeaderDrag>> = const { RefCell::new(None) };
}

fn state_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_config_dir()
        .map(|directory| directory.join("quick-panel.json"))
        .map_err(|error| error.to_string())
}

fn save_panel(panel: &NSWindow) {
    let frame = panel.frame();
    let previous = LAST_FRAME.with(|value| *value.borrow());
    if previous == Some(frame) {
        return;
    }
    STATE_PATH.with(|value| {
        let value = value.borrow();
        let Some(path) = value.as_ref() else { return };
        let mut state = PanelState::read(path);
        let resized = previous.is_none_or(|previous| previous.size != frame.size);
        crate::quick_panel_position::capture(panel, &mut state, resized);
        if let Err(error) = state.write(path) {
            eprintln!("Could not save Quick Panel position: {error}");
        } else {
            LAST_FRAME.with(|value| *value.borrow_mut() = Some(frame));
        }
    });
}

pub(super) fn save_on_exit() {
    if MainThreadMarker::new().is_none() {
        return;
    }
    PANEL.with(|value| {
        if let Some(panel) = value.borrow().as_ref().filter(|panel| panel.isVisible()) {
            save_panel(panel);
        }
    });
}

pub(super) fn transparency(app: &AppHandle) -> Result<bool, String> {
    Ok(PanelState::read(&state_path(app)?).transparent)
}

pub(super) fn set_transparency(app: &AppHandle, enabled: bool) -> Result<(), String> {
    let path = state_path(app)?;
    let mut state = PanelState::read(&path);
    state.transparent = enabled;
    state.write(&path)?;
    PANEL.with(|value| {
        if let Some(panel) = value.borrow().as_ref() {
            panel.setAlphaValue(if enabled { 0.92 } else { 1.0 });
        }
    });
    Ok(())
}

fn panel_for(
    window: &WebviewWindow,
    mtm: MainThreadMarker,
) -> Result<Retained<QuickPanel>, String> {
    if let Some(panel) = PANEL.with(|cell| cell.borrow().clone()) {
        return Ok(panel);
    }
    let source = window.ns_window().map_err(|error| error.to_string())?;
    let source =
        unsafe { source.cast::<NSWindow>().as_ref() }.ok_or("Quick Panel window is unavailable")?;
    let content = source
        .contentView()
        .ok_or("Quick Panel content is unavailable")?;
    let frame = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(680.0, 480.0));
    let panel: Retained<QuickPanel> = unsafe {
        msg_send![super(QuickPanel::alloc(mtm).set_ivars(())),
            initWithContentRect: frame,
            styleMask: NSWindowStyleMask::Titled | NSWindowStyleMask::Resizable
                | NSWindowStyleMask::FullSizeContentView | NSWindowStyleMask::NonactivatingPanel,
            backing: NSBackingStoreType::Buffered,
            defer: false,
        ]
    };
    unsafe {
        panel.setReleasedWhenClosed(false);
    }
    panel.setTitle(&NSString::from_str("ByteUnpack Quick Panel"));
    panel.setTitleVisibility(NSWindowTitleVisibility::Hidden);
    panel.setTitlebarAppearsTransparent(true);
    panel.setFloatingPanel(true);
    panel.setHidesOnDeactivate(false);
    panel.setBecomesKeyOnlyIfNeeded(false);
    panel.setCollectionBehavior(
        NSWindowCollectionBehavior::CanJoinAllSpaces
            | NSWindowCollectionBehavior::FullScreenAuxiliary,
    );
    panel.setContentMinSize(NSSize::new(410.0, 340.0));
    // Keep the hidden Tauri window as the webview's IPC owner.
    panel.setContentView(Some(&content));
    for kind in [
        NSWindowButton::CloseButton,
        NSWindowButton::MiniaturizeButton,
        NSWindowButton::ZoomButton,
    ] {
        if let Some(button) = panel.standardWindowButton(kind) {
            button.setHidden(true);
        }
    }
    PANEL.with(|cell| *cell.borrow_mut() = Some(panel.clone()));
    Ok(panel)
}

pub(super) fn show(window: &WebviewWindow) -> Result<(), String> {
    let mtm = MainThreadMarker::new().ok_or("Quick Panel requires the main thread")?;
    let path = state_path(window.app_handle())?;
    STATE_PATH.with(|value| *value.borrow_mut() = Some(path.clone()));
    let panel = panel_for(window, mtm)?;
    HEADER_DRAG.with(|drag| *drag.borrow_mut() = None);
    if panel.isVisible() {
        save_panel(&panel);
    }
    let state = PanelState::read(&path);
    panel.setAlphaValue(if state.transparent { 0.92 } else { 1.0 });
    crate::quick_panel_position::place_at_pointer(&panel, mtm, &state);
    LAST_FRAME.with(|value| *value.borrow_mut() = Some(panel.frame()));
    panel.makeKeyAndOrderFront(None);
    window
        .with_webview(|webview| {
            let responder = unsafe { webview.inner().cast::<NSResponder>().as_ref() };
            if let Some(responder) = responder {
                PANEL.with(|cell| {
                    if let Some(panel) = cell.borrow().as_ref() {
                        panel.makeFirstResponder(Some(responder));
                    }
                });
            }
        })
        .map_err(|error| error.to_string())
}

pub(super) fn hide() -> Result<(), String> {
    MainThreadMarker::new().ok_or("Quick Panel requires the main thread")?;
    HEADER_DRAG.with(|drag| *drag.borrow_mut() = None);
    PANEL.with(|cell| {
        if let Some(panel) = cell.borrow().as_ref() {
            save_panel(panel);
            panel.orderOut(None);
        }
    });
    Ok(())
}

pub(super) fn is_focused() -> bool {
    PANEL.with(|cell| {
        cell.borrow()
            .as_ref()
            .is_some_and(|panel| panel.isKeyWindow())
    })
}
