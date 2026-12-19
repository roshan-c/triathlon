#![deny(unsafe_code)]

#[cfg(any(target_os = "ios", target_os = "macos"))]
#[allow(unsafe_code)]
pub mod apple_webview;
#[cfg(not(target_arch = "wasm32"))]
pub mod api;
pub mod mhtml;
pub mod models;
#[cfg(not(target_arch = "wasm32"))]
pub mod offline;
pub mod state;
pub mod theme;
#[cfg(target_arch = "wasm32")]
pub mod web_api;
#[cfg(not(target_arch = "wasm32"))]
pub mod ws;
