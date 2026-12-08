use objc2::MainThreadMarker;
use objc2_app_kit::{NSEvent, NSScreen, NSWindow};
use objc2_foundation::{NSPoint, NSRect, NSSize};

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

pub(super) fn place_at_pointer(window: &NSWindow, mtm: MainThreadMarker) {
    let pointer = NSEvent::mouseLocation();
    let screens = NSScreen::screens(mtm);
    let screen = (0..screens.count())
        .map(|index| screens.objectAtIndex(index))
        .find(|screen| contains(screen.frame(), pointer))
        .or_else(|| window.screen())
        .or_else(|| NSScreen::mainScreen(mtm));

    if let Some(screen) = screen {
        window.setFrame_display(
            panel_frame(screen.visibleFrame(), window.frame().size),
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
}
