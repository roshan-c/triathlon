#![forbid(unsafe_code)]

use serde::Serialize;
use serde::de::DeserializeOwned;
use wasm_bindgen::JsCast;
use wasm_bindgen::closure::Closure;
use wasm_bindgen_futures::JsFuture;
use web_sys::{Headers, MessageEvent, RequestCredentials, RequestInit, Response, WebSocket};

use crate::models::{
    CreateCommentInput, CreateIssueInput, Document, Issue, IssueComment, IssueDetailResponse,
    MergePrInput, PrDetailResponse, PrInlineCommentInput, SubmitPrReviewInput, SyncResponse,
    UpdateDocumentInput, UpdateIssueInput,
};

#[derive(Clone, Debug)]
pub struct WebClient {
    base_url: String,
    token: String,
}

impl WebClient {
    pub fn new(base_url: &str, token: &str) -> Self {
        Self {
            base_url: base_url.trim().trim_end_matches('/').to_owned(),
            token: token.trim().to_owned(),
        }
    }

    fn url(&self, path: &str) -> String {
        if self.base_url.is_empty() {
            path.to_owned()
        } else {
            format!("{}{}", self.base_url, path)
        }
    }

    async fn fetch_text(&self, method: &str, path: &str, body: Option<String>) -> Result<String, String> {
        let window = web_sys::window().ok_or_else(|| "No browser window".to_owned())?;
        let headers = Headers::new().map_err(|e| format!("{e:?}"))?;
        headers.set("Accept", "application/json").map_err(|e| format!("{e:?}"))?;
        if body.is_some() {
            headers
                .set("Content-Type", "application/json")
                .map_err(|e| format!("{e:?}"))?;
        }
        if !self.token.is_empty() {
            headers
                .set("Authorization", &format!("Bearer {}", self.token))
                .map_err(|e| format!("{e:?}"))?;
        }

        let init = RequestInit::new();
        init.set_method(method);
        init.set_headers(&headers);
        init.set_credentials(RequestCredentials::SameOrigin);
        if let Some(b) = body {
            init.set_body(&wasm_bindgen::JsValue::from_str(&b));
        }

        let promise = window.fetch_with_str_and_init(&self.url(path), &init);
        let resp: Response = JsFuture::from(promise)
            .await
            .map_err(|e| format!("Fetch failed: {e:?}"))?
            .dyn_into()
            .map_err(|_| "Invalid Response".to_owned())?;
        let status = resp.status();
        let text_promise = resp.text().map_err(|e| format!("Read failed: {e:?}"))?;
        let text = JsFuture::from(text_promise)
            .await
            .map_err(|e| format!("Body failed: {e:?}"))?
            .as_string()
            .unwrap_or_default();
        if !(200..300).contains(&status) {
            return Err(format!("HTTP {status}: {}", text.chars().take(140).collect::<String>()));
        }
        Ok(text)
    }

    async fn get_json<T: DeserializeOwned>(&self, path: &str) -> Result<T, String> {
        let raw = self.fetch_text("GET", path, None).await?;
        serde_json::from_str(&raw).map_err(|e| format!("Invalid JSON: {e}"))
    }

    async fn send_json<B: Serialize, T: DeserializeOwned>(
        &self,
        method: &str,
        path: &str,
        body: &B,
    ) -> Result<T, String> {
        let json = serde_json::to_string(body).map_err(|e| format!("Encode error: {e}"))?;
        let raw = self.fetch_text(method, path, Some(json)).await?;
        serde_json::from_str(&raw).map_err(|e| format!("Invalid JSON: {e}"))
    }

    pub async fn sync(&self) -> Result<SyncResponse, String> {
        self.get_json("/api/sync?since=0").await
    }

    pub async fn get_issue(&self, id: &str) -> Result<IssueDetailResponse, String> {
        self.get_json(&format!("/api/issues/{id}")).await
    }

    pub async fn create_issue(&self, input: &CreateIssueInput) -> Result<Issue, String> {
        self.send_json("POST", "/api/issues", input).await
    }

    pub async fn update_issue(&self, id: &str, input: &UpdateIssueInput) -> Result<Issue, String> {
        self.send_json("PATCH", &format!("/api/issues/{id}"), input).await
    }

    pub async fn add_comment(&self, issue_id: &str, body_md: &str) -> Result<IssueComment, String> {
        let input = CreateCommentInput {
            body_md: body_md.to_owned(),
        };
        self.send_json("POST", &format!("/api/issues/{issue_id}/comments"), &input)
            .await
    }

    pub async fn update_document(&self, id: &str, input: &UpdateDocumentInput) -> Result<Document, String> {
        self.send_json("PATCH", &format!("/api/documents/{id}"), input).await
    }

    pub async fn get_pr(&self, id: &str) -> Result<PrDetailResponse, String> {
        self.get_json(&format!("/api/prs/{id}")).await
    }

    pub async fn submit_pr_review(
        &self,
        id: &str,
        event: &str,
        body: &str,
        comments: Vec<PrInlineCommentInput>,
    ) -> Result<(), String> {
        let input = SubmitPrReviewInput {
            event: event.to_owned(),
            body: body.to_owned(),
            comments,
        };
        let _: serde_json::Value = self
            .send_json("POST", &format!("/api/prs/{id}/reviews"), &input)
            .await?;
        Ok(())
    }

    pub async fn merge_pr(&self, id: &str, method: &str) -> Result<(), String> {
        let input = MergePrInput {
            method: method.to_owned(),
        };
        let _: serde_json::Value = self
            .send_json("POST", &format!("/api/prs/{id}/merge"), &input)
            .await?;
        Ok(())
    }

    pub async fn rerun_pr_checks(&self, id: &str) -> Result<(), String> {
        let _ = self
            .fetch_text("POST", &format!("/api/prs/{id}/rerun-checks"), None)
            .await?;
        Ok(())
    }
}

pub fn connect_web_ws(
    on_status: impl Fn(bool) + 'static,
    on_delta: impl Fn() + 'static,
) {
    let Some(window) = web_sys::window() else { return };
    let Ok(proto) = window.location().protocol() else { return };
    let Ok(host) = window.location().host() else { return };
    let scheme = if proto == "https:" { "wss" } else { "ws" };
    let url = format!("{scheme}://{host}/api/ws");

    let Ok(ws) = WebSocket::new(&url) else { return };

    let on_open_cb = on_status;
    let open_closure = Closure::<dyn FnMut()>::new(move || {
        on_open_cb(true);
    });
    ws.set_onopen(Some(open_closure.as_ref().unchecked_ref()));
    open_closure.forget();

    let ws_for_msg = ws.clone();
    let msg_closure = Closure::<dyn FnMut(MessageEvent)>::new(move |ev: MessageEvent| {
        if let Some(raw) = ev.data().as_string() {
            if raw.contains("\"ping\"") {
                let _ = ws_for_msg.send_with_str("{\"type\":\"pong\"}");
            } else if raw.contains("\"delta\"") {
                on_delta();
            }
        }
    });
    ws.set_onmessage(Some(msg_closure.as_ref().unchecked_ref()));
    msg_closure.forget();
}
