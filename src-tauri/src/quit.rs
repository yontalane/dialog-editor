//! Quitting from outside the app on a Mac: the Dock icon's Quit, logging out,
//! restarting and shutting down. The system asks the app's delegate first, and
//! the window library's delegate has no answer to give, so the app would end
//! without the save prompt. This adds the answer: wait while the window closes
//! as usual, then quit if it closed and stay if it didn't.

use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, Ordering};

use objc2::runtime::{AnyObject, Imp, Sel};
use objc2::{MainThreadMarker, ffi, sel};
use objc2_app_kit::{NSApplication, NSApplicationTerminateReply};
use tauri::{AppHandle, Manager};

static APP: OnceLock<AppHandle> = OnceLock::new();
/// Whether the system is waiting to hear if the app may quit.
static ASKED: AtomicBool = AtomicBool::new(false);

/// Adds the answer to the delegate. Call once, on the main thread, when the
/// app has started.
pub fn watch(app: &AppHandle) {
    let delegate = NSApplication::sharedApplication(MainThreadMarker::new().unwrap())
        .delegate()
        .unwrap();
    let object: &AnyObject = (*delegate).as_ref();
    let answer: extern "C-unwind" fn(
        &AnyObject,
        Sel,
        &NSApplication,
    ) -> NSApplicationTerminateReply = should_quit;
    // SAFETY: the function takes and returns what the encoding says and what
    // AppKit expects: an unsigned integer, from the delegate, the selector and
    // the application.
    let added = unsafe {
        ffi::class_addMethod(
            (object.class() as *const objc2::runtime::AnyClass).cast_mut(),
            sel!(applicationShouldTerminate:),
            std::mem::transmute::<
                extern "C-unwind" fn(
                    &AnyObject,
                    Sel,
                    &NSApplication,
                ) -> NSApplicationTerminateReply,
                Imp,
            >(answer),
            c"Q@:@".as_ptr(),
        )
    };
    assert!(
        added.as_bool(),
        "the window library now answers applicationShouldTerminate: itself"
    );
    APP.set(app.clone()).unwrap();
}

extern "C-unwind" fn should_quit(
    _delegate: &AnyObject,
    _selector: Sel,
    _app: &NSApplication,
) -> NSApplicationTerminateReply {
    let Some(window) = APP.get().and_then(|app| app.get_webview_window("main")) else {
        return NSApplicationTerminateReply::TerminateNow;
    };
    // Asked again while the first time is still open: one prompt is enough.
    if !ASKED.swap(true, Ordering::Relaxed) {
        drop(window.close());
    }
    NSApplicationTerminateReply::TerminateLater
}

/// Tells the system whether to quit, if it's waiting to hear. Call on the main thread.
pub fn answer(quit: bool) {
    if ASKED.swap(false, Ordering::Relaxed) {
        NSApplication::sharedApplication(MainThreadMarker::new().unwrap())
            .replyToApplicationShouldTerminate(quit);
    }
}
