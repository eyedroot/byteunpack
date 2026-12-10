use crate::quick_panel_state::{Offset, PanelState};
use core_foundation::{
    base::TCFType,
    string::CFString,
    uuid::{CFUUIDCreateString, CFUUIDRef, CFUUID},
};
use objc2::MainThreadMarker;
use objc2_app_kit::{NSEvent, NSScreen, NSWindow};
use objc2_foundation::{NSPoint, NSRect, NSSize};

#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    fn CGDisplayCreateUUIDFromDisplayID(display: u32) -> CFUUIDRef;
}

fn screen_id(screen: &NSScreen) -> Option<String> {
    use objc2::msg_send;
    use objc2::runtime::AnyObject;
    use objc2_foundation::NSString;
    let descriptions = screen.deviceDescription();
    let key = NSString::from_str("NSScreenNumber");
    let number: *mut AnyObject = unsafe { msg_send![&*descriptions, objectForKey: &*key] };
    if number.is_null() {
        return None;
    }
    let display: u32 = unsafe { msg_send![number, unsignedIntValue] };
    let uuid = unsafe { CGDisplayCreateUUIDFromDisplayID(display) };
    if uuid.is_null() {
        return None;
    }
    let uuid = unsafe { CFUUID::wrap_under_create_rule(uuid) };
    let string = unsafe { CFUUIDCreateString(std::ptr::null(), uuid.as_concrete_TypeRef()) };
    if string.is_null() {
        return None;
    }
    Some(unsafe { CFString::wrap_under_create_rule(string) }.to_string())
}

fn contains(frame: NSRect, point: NSPoint) -> bool {
    point.x >= frame.origin.x
        && point.x < frame.origin.x + frame.size.width
        && point.y >= frame.origin.y
        && point.y < frame.origin.y + frame.size.height
}

fn panel_frame(visible: NSRect, requested: NSSize) -> NSRect {
    let width = requested.width.min(visible.size.width).max(0.0);
    let height = requested.height.min(visible.size.height).max(0.0);
    let spare_width = visible.size.width - width;
    let spare_height = visible.size.height - height;

    NSRect::new(
        NSPoint::new(
            visible.origin.x + spare_width / 2.0,
            visible.origin.y + spare_height * 2.0 / 3.0,
        ),
        NSSize::new(width, height),
    )
}

fn restored_frame(visible: NSRect, requested: NSSize, saved: Option<Offset>) -> NSRect {
    let mut result = panel_frame(visible, requested);
    if let Some(saved) = saved.filter(|value| value.x.is_finite() && value.top.is_finite()) {
        result.origin.x = (visible.origin.x + saved.x).clamp(
            visible.origin.x,
            visible.origin.x + visible.size.width - result.size.width,
        );
        result.origin.y = (visible.origin.y + visible.size.height - saved.top - result.size.height)
            .clamp(
                visible.origin.y,
                visible.origin.y + visible.size.height - result.size.height,
            );
    }
    result
}

pub(super) fn capture(window: &NSWindow, state: &mut PanelState, resized: bool) {
    let Some(screen) = window.screen() else {
        return;
    };
    let Some(id) = screen_id(&screen) else { return };
    let visible = screen.visibleFrame();
    let frame = window.frame();
    if frame.size.width.is_finite()
        && frame.size.height.is_finite()
        && frame.size.width > 0.0
        && frame.size.height > 0.0
    {
        state.record_size(frame.size.width, frame.size.height, resized);
        state.record_position(
            id,
            Offset {
                x: frame.origin.x - visible.origin.x,
                top: visible.origin.y + visible.size.height - frame.origin.y - frame.size.height,
            },
        );
    }
}

pub(super) fn place_at_pointer(window: &NSWindow, mtm: MainThreadMarker, state: &PanelState) {
    let pointer = NSEvent::mouseLocation();
    let screens = NSScreen::screens(mtm);
    let screen = (0..screens.count())
        .map(|index| screens.objectAtIndex(index))
        .find(|screen| contains(screen.frame(), pointer))
        .or_else(|| window.screen())
        .or_else(|| NSScreen::mainScreen(mtm));

    if let Some(screen) = screen {
        let size = window.frame().size;
        let width = state
            .width
            .filter(|value| value.is_finite() && *value >= 410.0)
            .unwrap_or(size.width);
        let height = state
            .height
            .filter(|value| value.is_finite() && *value >= 340.0)
            .unwrap_or(size.height);
        let offset = screen_id(&screen).and_then(|id| state.positions.get(&id).copied());
        window.setFrame_display(
            restored_frame(screen.visibleFrame(), NSSize::new(width, height), offset),
            true,
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rect(x: f64, y: f64, width: f64, height: f64) -> NSRect {
        NSRect::new(NSPoint::new(x, y), NSSize::new(width, height))
    }

    #[test]
    fn pointer_selection_uses_the_screen_frame_in_appkit_coordinates() {
        let left = rect(-1920.0, -120.0, 1920.0, 1080.0);
        let above = rect(0.0, 900.0, 1600.0, 900.0);

        assert!(contains(left, NSPoint::new(-1919.0, 20.0)));
        assert!(contains(above, NSPoint::new(150.0, 1300.0)));
        assert!(!contains(left, NSPoint::new(0.0, 20.0)));
        assert!(!contains(above, NSPoint::new(150.0, 899.0)));
    }

    #[test]
    fn panel_is_centered_in_the_visible_screen_area() {
        let frame = panel_frame(
            rect(-1440.0, 45.0, 1440.0, 855.0),
            NSSize::new(680.0, 480.0),
        );
        assert_eq!(frame, rect(-1060.0, 295.0, 680.0, 480.0));
    }

    #[test]
    fn oversized_panel_is_clamped_to_the_available_work_area() {
        let visible = rect(1500.0, 1000.0, 500.0, 300.0);
        assert_eq!(panel_frame(visible, NSSize::new(680.0, 480.0)), visible);
    }

    #[test]
    fn panel_dimensions_are_preserved_when_they_fit() {
        let frame = panel_frame(rect(0.0, -900.0, 1200.0, 840.0), NSSize::new(410.0, 340.0));
        assert_eq!(frame.size, NSSize::new(410.0, 340.0));
        assert_eq!(frame.origin.x, 395.0);
        assert!((frame.origin.y - (-566.6666666666667)).abs() < 0.000001);
    }

    #[test]
    fn saved_top_left_is_relative_to_each_display_work_area() {
        let visible = rect(-1440.0, 45.0, 1440.0, 855.0);
        let restored = restored_frame(
            visible,
            NSSize::new(680.0, 480.0),
            Some(Offset { x: 30.0, top: 60.0 }),
        );
        assert_eq!(restored, rect(-1410.0, 360.0, 680.0, 480.0));
    }

    #[test]
    fn saved_position_is_clamped_after_display_changes() {
        let visible = rect(100.0, 200.0, 800.0, 600.0);
        let saved = Some(Offset {
            x: 4000.0,
            top: -200.0,
        });
        assert_eq!(
            restored_frame(visible, NSSize::new(680.0, 480.0), saved),
            rect(220.0, 320.0, 680.0, 480.0)
        );
        assert_eq!(
            restored_frame(visible, NSSize::new(900.0, 900.0), saved),
            visible
        );
        assert_eq!(
            restored_frame(visible, NSSize::new(680.0, 480.0), None),
            panel_frame(visible, NSSize::new(680.0, 480.0))
        );
    }
}
