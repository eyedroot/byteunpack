#[cfg(target_os = "macos")]
mod macos {
    use std::{
        ffi::c_void,
        ptr,
        sync::atomic::{AtomicBool, AtomicU64, Ordering},
        time::{Duration, Instant},
    };
    use tauri_plugin_clipboard_manager::ClipboardExt;

    type Event = *mut c_void;
    type Tap = *mut c_void;
    type RunLoop = *mut c_void;
    type Source = *mut c_void;

    #[link(name = "ApplicationServices", kind = "framework")]
    extern "C" {
        fn CGPreflightListenEventAccess() -> bool;
        fn CGRequestListenEventAccess() -> bool;
        fn CGEventTapCreate(
            tap: u32,
            place: u32,
            options: u32,
            events: u64,
            callback: extern "C" fn(*mut c_void, u32, Event, *mut c_void) -> Event,
            context: *mut c_void,
        ) -> Tap;
        fn CGEventTapEnable(tap: Tap, enable: bool);
        fn CGEventGetIntegerValueField(event: Event, field: u32) -> i64;
        fn CGEventGetFlags(event: Event) -> u64;
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        fn CFRunLoopGetCurrent() -> RunLoop;
        fn CFMachPortCreateRunLoopSource(
            allocator: *const c_void,
            port: Tap,
            order: isize,
        ) -> Source;
        fn CFRunLoopAddSource(runloop: RunLoop, source: Source, mode: *const c_void);
        fn CFRunLoopRemoveSource(runloop: RunLoop, source: Source, mode: *const c_void);
        fn CFRelease(object: *const c_void);
        static kCFRunLoopCommonModes: *const c_void;
    }

    static ENABLED: AtomicBool = AtomicBool::new(false);
    static GENERATION: AtomicU64 = AtomicU64::new(0);
    const COMMAND: u64 = 1 << 20;
    const EXTRA_MODIFIERS: u64 = (1 << 17) | (1 << 18) | (1 << 19);
    const KEY_DOWN: u32 = 10;
    const FLAGS_CHANGED: u32 = 12;
    const TAP_TIMEOUT: u32 = 0xFFFF_FFFE;
    const AUTOREPEAT: u32 = 8;
    const KEYCODE: u32 = 9;
    const LETTER_C: i64 = 8;

    #[derive(Default)]
    struct Gesture {
        first: Option<(Instant, isize)>,
    }

    impl Gesture {
        fn modifiers_changed(&mut self, flags: u64) {
            if flags & COMMAND == 0 || flags & EXTRA_MODIFIERS != 0 {
                self.first = None;
            }
        }

        fn key(
            &mut self,
            now: Instant,
            key: i64,
            flags: u64,
            repeat: bool,
            clipboard_count: isize,
        ) -> Option<isize> {
            if repeat {
                return None;
            }
            if key != LETTER_C || flags & COMMAND == 0 || flags & EXTRA_MODIFIERS != 0 {
                self.first = None;
                return None;
            }
            if let Some((first, count)) = self.first.take() {
                if now.duration_since(first) <= Duration::from_millis(650) {
                    return Some(count);
                }
            }
            self.first = Some((now, clipboard_count));
            None
        }
    }

    struct Context {
        app: tauri::AppHandle,
        gesture: Gesture,
        tap: Tap,
    }

    thread_local! {
        static MONITOR: std::cell::RefCell<Option<(Tap, Source, RunLoop, *mut Context)>> =
            const { std::cell::RefCell::new(None) };
    }

    extern "C" fn callback(_: *mut c_void, kind: u32, event: Event, context: *mut c_void) -> Event {
        if !ENABLED.load(Ordering::Acquire) || context.is_null() {
            return event;
        }
        let context = unsafe { &mut *(context as *mut Context) };
        if kind == TAP_TIMEOUT {
            // A passive tap can be disabled by macOS if the main thread is briefly busy.
            context.gesture = Gesture::default();
            unsafe { CGEventTapEnable(context.tap, true) };
            return event;
        }
        if event.is_null() {
            return event;
        }
        let flags = unsafe { CGEventGetFlags(event) };
        if kind == FLAGS_CHANGED {
            context.gesture.modifiers_changed(flags);
            return event;
        }
        if kind != KEY_DOWN || unsafe { CGEventGetIntegerValueField(event, AUTOREPEAT) != 0 } {
            return event;
        }
        let generation = GENERATION.fetch_add(1, Ordering::AcqRel).wrapping_add(1);
        let key = unsafe { CGEventGetIntegerValueField(event, KEYCODE) };
        let before = if key == LETTER_C && flags & COMMAND != 0 && flags & EXTRA_MODIFIERS == 0 {
            objc2_app_kit::NSPasteboard::generalPasteboard().changeCount()
        } else {
            0
        };
        if let Some(first_count) = context
            .gesture
            .key(Instant::now(), key, flags, false, before)
        {
            let app = context.app.clone();
            std::thread::spawn(move || {
                for _ in 0..10 {
                    std::thread::sleep(Duration::from_millis(30));
                    if !ENABLED.load(Ordering::Acquire)
                        || GENERATION.load(Ordering::Acquire) != generation
                    {
                        return;
                    }
                    let pasteboard = objc2_app_kit::NSPasteboard::generalPasteboard();
                    if pasteboard.changeCount() != first_count {
                        if let Ok(text) = app.clipboard().read_text() {
                            if !text.is_empty()
                                && ENABLED.load(Ordering::Acquire)
                                && GENERATION.load(Ordering::Acquire) == generation
                            {
                                crate::quick_panel::show_with_input(&app, text);
                            }
                        }
                        return;
                    }
                }
            });
        }
        event
    }

    pub(crate) fn permission_granted() -> bool {
        unsafe { CGPreflightListenEventAccess() }
    }
    pub(crate) fn request_permission() -> bool {
        unsafe { CGRequestListenEventAccess() }
    }

    pub(crate) fn set_enabled(app: &tauri::AppHandle, enabled: bool) -> Result<bool, String> {
        if objc2::MainThreadMarker::new().is_none() {
            return Err("The copy monitor must be configured on the main thread".into());
        }
        if enabled && ENABLED.load(Ordering::Acquire) && permission_granted() {
            return Ok(true);
        }
        GENERATION.fetch_add(1, Ordering::AcqRel);
        ENABLED.store(false, Ordering::Release);
        MONITOR.with(|stored| {
            if let Some((tap, source, runloop, context)) = stored.borrow_mut().take() {
                unsafe {
                    CGEventTapEnable(tap, false);
                    CFRunLoopRemoveSource(runloop, source, kCFRunLoopCommonModes);
                    CFRelease(source);
                    CFRelease(tap);
                    drop(Box::from_raw(context));
                }
            }
            if !enabled {
                return Ok(false);
            }
            if !permission_granted() {
                return Ok(false);
            }
            let context = Box::into_raw(Box::new(Context {
                app: app.clone(),
                gesture: Gesture::default(),
                tap: ptr::null_mut(),
            }));
            let tap = unsafe {
                CGEventTapCreate(
                    1,
                    0,
                    1,
                    (1 << KEY_DOWN) | (1 << FLAGS_CHANGED),
                    callback,
                    context.cast(),
                )
            };
            if tap.is_null() {
                unsafe {
                    drop(Box::from_raw(context));
                }
                return Err("Could not start the global copy monitor".into());
            }
            let source = unsafe { CFMachPortCreateRunLoopSource(ptr::null(), tap, 0) };
            if source.is_null() {
                unsafe {
                    CFRelease(tap);
                    drop(Box::from_raw(context));
                }
                return Err("Could not attach the global copy monitor".into());
            }
            let runloop = unsafe { CFRunLoopGetCurrent() };
            unsafe {
                (*context).tap = tap;
                CFRunLoopAddSource(runloop, source, kCFRunLoopCommonModes);
                CGEventTapEnable(tap, true);
            }
            ENABLED.store(true, Ordering::Release);
            *stored.borrow_mut() = Some((tap, source, runloop, context));
            Ok(true)
        })
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        #[test]
        fn detects_only_two_command_copy_presses() {
            let t = Instant::now();
            let mut g = Gesture::default();
            assert_eq!(g.key(t, 8, COMMAND, false, 4), None);
            assert_eq!(
                g.key(t + Duration::from_millis(80), 8, COMMAND, true, 4),
                None
            );
            assert_eq!(
                g.key(t + Duration::from_millis(160), 8, COMMAND, false, 5),
                Some(4)
            );
            assert_eq!(g.key(t, 8, COMMAND, false, 5), None);
            assert_eq!(
                g.key(t + Duration::from_millis(10), 1, COMMAND, false, 5),
                None
            );
            assert_eq!(
                g.key(t + Duration::from_millis(20), 8, COMMAND, false, 5),
                None
            );
            assert_eq!(
                g.key(t + Duration::from_millis(900), 8, COMMAND, false, 5),
                None
            );
            assert_eq!(
                g.key(
                    t + Duration::from_millis(950),
                    8,
                    COMMAND | (1 << 17),
                    false,
                    5
                ),
                None
            );
        }

        #[test]
        fn releasing_command_resets_the_sequence() {
            let start = Instant::now();
            let mut gesture = Gesture::default();
            assert_eq!(gesture.key(start, LETTER_C, COMMAND, false, 10), None);
            gesture.modifiers_changed(0);
            assert_eq!(
                gesture.key(
                    start + Duration::from_millis(80),
                    LETTER_C,
                    COMMAND,
                    false,
                    11
                ),
                None,
            );
        }
    }
}

#[cfg(target_os = "macos")]
pub(super) use macos::{permission_granted, request_permission, set_enabled};
