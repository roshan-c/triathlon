//! Apple `WKWebView` bridge for Rune [`NativeView`](rune::NativeView) slots.
//!
//! Rune hosts an empty `UIView` (iOS) or `NSView` (macOS) container for each `NativeView`
//! slot. This module lazily creates a `WKWebView`, attaches it as a direct subview of that
//! container, and loads the standalone HTML document into it.

#![allow(unsafe_code)]

use rune::NativeView;

/// Loads `html` into a `WKWebView` hosted inside `slot`.
///
/// Returns `false` when called off the main thread, on an unbacked slot, or when the platform
/// window handle is unavailable (for example headless tests).
pub fn load_html_into_native_view(slot: &NativeView, html: &str) -> bool {
    #[cfg(target_os = "ios")]
    {
        ios::load_html(slot, html)
    }
    #[cfg(target_os = "macos")]
    {
        macos::load_html(slot, html)
    }
}

#[cfg(target_os = "ios")]
mod ios {
    use std::cell::RefCell;
    use std::collections::HashMap;
    use std::ptr;

    use objc2::rc::{Allocated, Retained};
    use objc2::runtime::{AnyClass, AnyObject, Bool};
    use objc2::{MainThreadMarker, msg_send};
    use objc2_foundation::NSString;
    use objc2_ui_kit::{UIView, UIViewAutoresizing};
    use objc2_web_kit::WKWebViewConfiguration;
    use raw_window_handle::{HasWindowHandle, RawWindowHandle};

    use rune::NativeView;

    thread_local! {
        static WEBVIEWS: RefCell<HashMap<u64, Retained<AnyObject>>> = RefCell::new(HashMap::new());
    }

    pub(super) fn load_html(slot: &NativeView, html: &str) -> bool {
        let Some(mtm) = MainThreadMarker::new() else {
            return false;
        };
        let Ok(handle) = slot.window_handle() else {
            return false;
        };
        let RawWindowHandle::UiKit(ui_handle) = handle.as_raw() else {
            return false;
        };
        let Some(cls) = AnyClass::get(c"WKWebView") else {
            return false;
        };
        let container_ptr = ui_handle.ui_view.as_ptr().cast::<UIView>();
        // SAFETY: Rune's `NativeView` owns a live main-thread `UIView` container and the
        // `WindowHandle` borrows it for this call; we only touch it on the main thread.
        let container: &UIView = unsafe { &*container_ptr };
        let key = slot.id().get();
        let mask = UIViewAutoresizing::FlexibleWidth.union(UIViewAutoresizing::FlexibleHeight);

        let webview = WEBVIEWS.with(|cell| {
            let mut map = cell.borrow_mut();
            if let Some(existing) = map.get(&key) {
                return existing.clone();
            }
            let config = unsafe { WKWebViewConfiguration::new(mtm) };
            // `allowsInlineMediaPlayback` exists on iOS but is omitted from objc2-web-kit's
            // generated bindings; send it directly to the configuration object.
            let _: () = unsafe {
                msg_send![&*config, setAllowsInlineMediaPlayback: Bool::new(true)]
            };
            let allocated: Allocated<AnyObject> = unsafe { msg_send![cls, alloc] };
            let bounds = container.bounds();
            let created: Retained<AnyObject> = unsafe {
                msg_send![allocated, initWithFrame: bounds, configuration: &*config]
            };
            let _: () = unsafe { msg_send![&*created, setAutoresizingMask: mask] };
            let _: () = unsafe { msg_send![container, addSubview: &*created] };
            let _: () = unsafe { msg_send![&*created, setFrame: bounds] };
            map.insert(key, created.clone());
            created
        });

        let bounds = container.bounds();
        let ns_html = NSString::from_str(html);
        unsafe {
            let _: () = msg_send![&*webview, setAutoresizingMask: mask];
            let _: () = msg_send![&*webview, setFrame: bounds];
            let _: Option<Retained<AnyObject>> = msg_send![
                &*webview,
                loadHTMLString: &*ns_html,
                baseURL: ptr::null::<AnyObject>()
            ];
        }
        slot.set_occupied(true);
        true
    }
}

#[cfg(target_os = "macos")]
mod macos {
    use std::cell::RefCell;
    use std::collections::HashMap;

    use objc2::MainThreadMarker;
    use objc2::rc::Retained;
    use objc2_app_kit::{NSAutoresizingMaskOptions, NSView};
    use objc2_foundation::NSString;
    use objc2_web_kit::{WKWebView, WKWebViewConfiguration};
    use raw_window_handle::{HasWindowHandle, RawWindowHandle};

    use rune::NativeView;

    thread_local! {
        static WEBVIEWS: RefCell<HashMap<u64, Retained<WKWebView>>> = RefCell::new(HashMap::new());
    }

    pub(super) fn load_html(slot: &NativeView, html: &str) -> bool {
        let Some(mtm) = MainThreadMarker::new() else {
            return false;
        };
        let Ok(handle) = slot.window_handle() else {
            return false;
        };
        let RawWindowHandle::AppKit(app_handle) = handle.as_raw() else {
            return false;
        };
        let container_ptr = app_handle.ns_view.as_ptr().cast::<NSView>();
        // SAFETY: Rune's `NativeView` owns a live main-thread `NSView` container and the
        // `WindowHandle` borrows it for this call; we only touch it on the main thread.
        let container: &NSView = unsafe { &*container_ptr };
        let key = slot.id().get();
        let mask = NSAutoresizingMaskOptions::ViewWidthSizable
            .union(NSAutoresizingMaskOptions::ViewHeightSizable);

        let webview = WEBVIEWS.with(|cell| {
            let mut map = cell.borrow_mut();
            if let Some(existing) = map.get(&key) {
                return existing.clone();
            }
            let config = unsafe { WKWebViewConfiguration::new(mtm) };
            let bounds = container.bounds();
            let created = unsafe {
                WKWebView::initWithFrame_configuration(mtm.alloc::<WKWebView>(), bounds, &config)
            };
            created.setAutoresizingMask(mask);
            container.addSubview(&created);
            created.setFrame(bounds);
            map.insert(key, created.clone());
            created
        });

        let bounds = container.bounds();
        let ns_html = NSString::from_str(html);
        webview.setAutoresizingMask(mask);
        webview.setFrame(bounds);
        unsafe {
            let _ = webview.loadHTMLString_baseURL(&ns_html, None);
        }
        slot.set_occupied(true);
        true
    }
}
