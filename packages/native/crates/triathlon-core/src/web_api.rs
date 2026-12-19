#![forbid(unsafe_code)]

use serde::Serialize;
use serde::de::DeserializeOwned;
use wasm_bindgen::JsCast;
use wasm_bindgen::closure::Closure;
use wasm_bindgen_futures::JsFuture;
use web_sys::{Headers, MessageEvent, RequestCredentials, RequestInit, Response, WebSocket};

use crate::models::{
    ApiTokenInfo, AuthMeResponse, CreateCommentInput, CreateCycleInput, CreateDocumentInput,
    CreateIssueInput, CreateIssueRelationInput, CreateProjectInput, CreateTokenInput,
    CreateTokenResponse, Cycle, Document, GitHubAppInfoResponse, GitHubSyncBackfillResponse,
    Issue, IssueComment, IssueDetailResponse, IssueRelation, MergePrInput, PrDetailResponse,
    PrInlineCommentInput, Project, SearchHit, SubmitPrReviewInput, SyncResponse,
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

    pub async fn auth_me(&self) -> Result<AuthMeResponse, String> {
        self.get_json("/api/auth/me").await
    }

    pub async fn logout(&self) -> Result<(), String> {
        let _ = self.fetch_text("POST", "/api/auth/logout", None).await?;
        Ok(())
    }

    pub async fn create_project(&self, input: &CreateProjectInput) -> Result<Project, String> {
        self.send_json("POST", "/api/projects", input).await
    }

    pub async fn delete_project(&self, id: &str) -> Result<(), String> {
        let _ = self
            .fetch_text("DELETE", &format!("/api/projects/{id}"), None)
            .await?;
        Ok(())
    }

    pub async fn sync_project_github(&self, id: &str) -> Result<GitHubSyncBackfillResponse, String> {
        self.send_json("POST", &format!("/api/projects/{id}/github-sync"), &serde_json::json!({}))
            .await
    }

    pub async fn github_app_info(&self) -> Result<GitHubAppInfoResponse, String> {
        self.get_json("/api/github/app").await
    }

    pub async fn create_document(&self, input: &CreateDocumentInput) -> Result<Document, String> {
        self.send_json("POST", "/api/documents", input).await
    }

    pub async fn delete_document(&self, id: &str) -> Result<(), String> {
        let _ = self
            .fetch_text("DELETE", &format!("/api/documents/{id}"), None)
            .await?;
        Ok(())
    }

    pub async fn delete_issue(&self, id: &str) -> Result<(), String> {
        let _ = self
            .fetch_text("DELETE", &format!("/api/issues/{id}"), None)
            .await?;
        Ok(())
    }

    pub async fn list_tokens(&self) -> Result<Vec<ApiTokenInfo>, String> {
        self.get_json("/api/tokens").await
    }

    pub async fn create_token(&self, name: &str) -> Result<CreateTokenResponse, String> {
        let input = CreateTokenInput { name: name.to_owned() };
        self.send_json("POST", "/api/tokens", &input).await
    }

    pub async fn revoke_token(&self, id: &str) -> Result<(), String> {
        let _ = self
            .fetch_text("DELETE", &format!("/api/tokens/{id}"), None)
            .await?;
        Ok(())
    }

    pub async fn mark_inbox_read(&self, id: &str) -> Result<(), String> {
        let _ = self
            .fetch_text("POST", &format!("/api/inbox/{id}/read"), None)
            .await?;
        Ok(())
    }

    pub async fn mark_all_inbox_read(&self) -> Result<(), String> {
        let _ = self.fetch_text("POST", "/api/inbox/read-all", None).await?;
        Ok(())
    }

    pub async fn delete_inbox_item(&self, id: &str) -> Result<(), String> {
        let _ = self
            .fetch_text("DELETE", &format!("/api/inbox/{id}"), None)
            .await?;
        Ok(())
    }

    pub async fn create_cycle(&self, input: &CreateCycleInput) -> Result<Cycle, String> {
        self.send_json("POST", "/api/cycles", input).await
    }

    pub async fn rollover_cycle(&self, id: &str) -> Result<Cycle, String> {
        self.send_json(
            "POST",
            &format!("/api/cycles/{id}/rollover"),
            &serde_json::json!({}),
        )
        .await
    }

    pub async fn create_issue_relation(
        &self,
        issue_id: &str,
        target_issue_id: &str,
        kind: &str,
    ) -> Result<IssueRelation, String> {
        let input = CreateIssueRelationInput {
            target_issue_id: target_issue_id.to_owned(),
            kind: kind.to_owned(),
        };
        self.send_json("POST", &format!("/api/issues/{issue_id}/relations"), &input)
            .await
    }

    pub async fn delete_relation(&self, id: &str) -> Result<(), String> {
        let _ = self
            .fetch_text("DELETE", &format!("/api/relations/{id}"), None)
            .await?;
        Ok(())
    }

    pub async fn search_workspace(
        &self,
        query: &str,
        project_id: Option<&str>,
    ) -> Result<Vec<SearchHit>, String> {
        let mut path = format!("/api/search?q={}", encode_query_param(query.trim()));
        if let Some(pid) = project_id.filter(|p| !p.is_empty()) {
            path.push_str("&projectId=");
            path.push_str(&encode_query_param(pid));
        }
        let text = self.fetch_text("GET", &path, None).await?;
        parse_search_hits(&text)
    }
}

pub fn web_navigate(url: &str) {
    if let Some(window) = web_sys::window() {
        let _ = window.location().assign(url);
    }
}

pub fn web_call_bridge(fn_name: &str, args: &[wasm_bindgen::JsValue]) {
    let Some(window) = web_sys::window() else { return };
    let Ok(func_val) = js_sys::Reflect::get(&window, &wasm_bindgen::JsValue::from_str(fn_name))
    else {
        return;
    };
    let Ok(func) = func_val.dyn_into::<js_sys::Function>() else {
        return;
    };
    let js_args = js_sys::Array::new();
    for a in args {
        js_args.push(a);
    }
    let _ = js_sys::Reflect::apply(&func, &window, &js_args);
}

pub fn web_show_doc_overlay(doc_id: &str, format: &str, allow_scripts: bool) {
    web_call_bridge(
        "__triShowDocOverlay",
        &[
            wasm_bindgen::JsValue::from_str(doc_id),
            wasm_bindgen::JsValue::from_str(format),
            wasm_bindgen::JsValue::from_bool(allow_scripts),
        ],
    );
}

pub fn web_hide_doc_overlay() {
    web_call_bridge("__triHideDocOverlay", &[]);
}

pub fn web_trigger_upload(project_id: &str) {
    web_call_bridge(
        "__triUploadDoc",
        &[wasm_bindgen::JsValue::from_str(project_id)],
    );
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


fn encode_query_param(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for byte in value.as_bytes() {
        match *byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(*byte as char);
            }
            b' ' => out.push('+'),
            other => out.push_str(&format!("%{other:02X}")),
        }
    }
    out
}

fn parse_search_hits(text: &str) -> Result<Vec<SearchHit>, String> {
    let value: serde_json::Value =
        serde_json::from_str(text).map_err(|e| format!("Invalid JSON: {e}"))?;
    let array = if let Some(arr) = value.as_array() {
        arr.clone()
    } else if let Some(arr) = value
        .get("hits")
        .or_else(|| value.get("results"))
        .or_else(|| value.get("items"))
        .and_then(|v| v.as_array())
    {
        arr.clone()
    } else if value.is_object() {
        vec![value]
    } else {
        Vec::new()
    };
    serde_json::from_value::<Vec<SearchHit>>(serde_json::Value::Array(array))
        .map_err(|e| format!("Invalid search results: {e}"))
}
