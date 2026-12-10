use std::cell::RefCell;
use std::sync::atomic::{AtomicBool, Ordering};

use objc2::{define_class, msg_send, rc::Retained, MainThreadOnly};
use objc2_app_kit::{
    NSBackingStoreType, NSEvent, NSEventType, NSPanel, NSResponder, NSWindow,
    NSWindowButton, NSWindowCollectionBehavior, NSWindowStyleMask, NSWindowTitleVisibility,
};
use objc2_foundation::{MainThreadMarker, NSPoint, NSRect, NSSize, NSString};
use tauri::WebviewWindow;

static RTL: AtomicBool = AtomicBool::new(false);

fn draggable_header(x: f64, width: f64, rtl: bool) -> bool {
    if rtl {
        x > 48.0
    } else {
        x < width - 48.0
    }
}

#[cfg(test)]
mod tests {
    use super::draggable_header;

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
            let location = event.locationInWindow();
            let frame = self.frame();
            if event.r#type() == NSEventType::LeftMouseDown
                && location.y > frame.size.height - 48.0
                && draggable_header(location.x, frame.size.width, RTL.load(Ordering::Relaxed))
            {
                self.performWindowDragWithEvent(event);
                return;
            }
            unsafe { let _: () = msg_send![super(self), sendEvent: event]; }
        }
    }
);

thread_local! {
    static PANEL: RefCell<Option<Retained<QuickPanel>>> = const { RefCell::new(None) };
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
    let panel = panel_for(window, mtm)?;
    crate::quick_panel_position::place_at_pointer(&panel, mtm);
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
    PANEL.with(|cell| {
        if let Some(panel) = cell.borrow().as_ref() {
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
