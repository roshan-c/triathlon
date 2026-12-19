#![forbid(unsafe_code)]

#[cfg(not(target_arch = "wasm32"))]
pub mod api;
pub mod models;
#[cfg(not(target_arch = "wasm32"))]
pub mod offline;
pub mod state;
pub mod theme;
#[cfg(target_arch = "wasm32")]
pub mod web_api;
#[cfg(not(target_arch = "wasm32"))]
pub mod ws;
