#![forbid(unsafe_code)]

use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::Sender;
use std::thread;
use std::time::Duration;

use rune::Waker;
use tungstenite::Message;
use tungstenite::client::IntoClientRequest;
use tungstenite::http::header::{AUTHORIZATION, HeaderValue};

use crate::state::ApiEvent;

fn ws_url(server_url: &str) -> Option<String> {
    let trimmed = server_url.trim().trim_end_matches('/');
    if let Some(rest) = trimmed.strip_prefix("https://") {
        Some(format!("wss://{rest}/api/ws"))
    } else if let Some(rest) = trimmed.strip_prefix("http://") {
        Some(format!("ws://{rest}/api/ws"))
    } else {
        None
    }
}

pub fn spawn_ws_loop(
    server_url: String,
    token: String,
    generation: u64,
    active_gen: Arc<AtomicU64>,
    tx: Sender<ApiEvent>,
    waker: Option<Waker>,
) {
    let Some(url) = ws_url(&server_url) else {
        return;
    };
    if token.trim().is_empty() {
        return;
    }

    thread::spawn(move || {
        let mut backoff_secs = 2u64;
        while active_gen.load(Ordering::Relaxed) == generation {
            let Ok(mut req) = url.as_str().into_client_request() else {
                return;
            };
            if let Ok(val) = HeaderValue::from_str(&format!("Bearer {}", token.trim())) {
                req.headers_mut().insert(AUTHORIZATION, val);
            }

            match tungstenite::connect(req) {
                Ok((mut socket, _)) => {
                    backoff_secs = 2;
                    let _ = tx.send(ApiEvent::WsStatus(true));
                    if let Some(w) = &waker {
                        w();
                    }

                    loop {
                        if active_gen.load(Ordering::Relaxed) != generation {
                            let _ = socket.close(None);
                            return;
                        }
                        match socket.read() {
                            Ok(Message::Text(text)) => {
                                let raw = text.as_str();
                                if raw.contains("\"ping\"") {
                                    let _ = socket.send(Message::Text("{\"type\":\"pong\"}".into()));
                                } else if raw.contains("\"delta\"") {
                                    let _ = tx.send(ApiEvent::WsDelta);
                                    if let Some(w) = &waker {
                                        w();
                                    }
                                }
                            }
                            Ok(Message::Ping(payload)) => {
                                let _ = socket.send(Message::Pong(payload));
                            }
                            Ok(Message::Close(_)) | Err(_) => break,
                            Ok(_) => {}
                        }
                    }

                    let _ = tx.send(ApiEvent::WsStatus(false));
                    if let Some(w) = &waker {
                        w();
                    }
                }
                Err(_) => {
                    let _ = tx.send(ApiEvent::WsStatus(false));
                    if let Some(w) = &waker {
                        w();
                    }
                }
            }

            if active_gen.load(Ordering::Relaxed) != generation {
                return;
            }
            thread::sleep(Duration::from_secs(backoff_secs));
            backoff_secs = (backoff_secs * 2).min(30);
        }
    });
}
