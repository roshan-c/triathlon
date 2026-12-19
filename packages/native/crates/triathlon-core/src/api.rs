#![forbid(unsafe_code)]

use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::Serialize;
use serde::de::DeserializeOwned;

use crate::models::{
    ApiTokenInfo, AttachmentUploadResponse, AuthMeResponse, CreateCommentInput, CreateCycleInput,
    CreateDocumentInput, CreateIssueInput, CreateIssueRelationInput, CreateProjectInput,
    CreateTokenInput, CreateTokenResponse, Cycle, Document, GitHubAppInfoResponse,
    GitHubSyncBackfillResponse, Issue, IssueComment, IssueDetailResponse, IssueRelation,
    MergePrInput, PrDetailResponse, PrInlineCommentInput, Project, SearchHit,
    SubmitPrReviewInput, SyncResponse, UpdateDocumentInput, UpdateIssueInput, UserConfig,
    image_content_type,
};

fn data_dir() -> Option<PathBuf> {
    #[cfg(target_os = "ios")]
    {
        let home = std::env::var_os("HOME")?;
        Some(PathBuf::from(home).join("Documents"))
    }
    #[cfg(not(target_os = "ios"))]
    {
        let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME"))?;
        Some(PathBuf::from(home).join(".triathlon"))
    }
}

pub fn config_path() -> Option<PathBuf> {
    let dir = data_dir()?;
    #[cfg(target_os = "ios")]
    {
        Some(dir.join("triathlon-config.json"))
    }
    #[cfg(not(target_os = "ios"))]
    {
        Some(dir.join("config.json"))
    }
}

pub fn cache_path() -> Option<PathBuf> {
    let dir = data_dir()?;
    #[cfg(target_os = "ios")]
    {
        Some(dir.join("triathlon-cache.json"))
    }
    #[cfg(not(target_os = "ios"))]
    {
        Some(dir.join("cache.json"))
    }
}

pub fn outbox_path() -> Option<PathBuf> {
    let dir = data_dir()?;
    #[cfg(target_os = "ios")]
    {
        Some(dir.join("triathlon-outbox.json"))
    }
    #[cfg(not(target_os = "ios"))]
    {
        Some(dir.join("outbox.json"))
    }
}

pub fn load_config() -> UserConfig {
    let Some(path) = config_path() else {
        return default_config();
    };
    let Ok(raw) = fs::read_to_string(path) else {
        return default_config();
    };
    serde_json::from_str::<UserConfig>(&raw).unwrap_or_else(|_| default_config())
}

pub fn save_config(cfg: &UserConfig) -> Result<(), String> {
    let path = config_path().ok_or_else(|| "Home directory is not set".to_owned())?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create config dir: {e}"))?;
    }
    let body = serde_json::to_string_pretty(cfg).map_err(|e| format!("Serialize error: {e}"))?;
    fs::write(path, format!("{body}\n")).map_err(|e| format!("Failed to write config: {e}"))
}

pub fn load_cache() -> Option<SyncResponse> {
    let path = cache_path()?;
    let raw = fs::read_to_string(path).ok()?;
    serde_json::from_str::<SyncResponse>(&raw).ok()
}

pub fn save_cache(sync: &SyncResponse) {
    let Some(path) = cache_path() else { return };
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(body) = serde_json::to_string(sync) {
        let _ = fs::write(path, body);
    }
}

fn default_config() -> UserConfig {
    UserConfig {
        server_url: String::new(),
        token: String::new(),
    }
}

#[derive(Clone, Debug)]
pub struct ApiClient {
    base_url: String,
    token: String,
}

impl ApiClient {
    pub fn new(server_url: &str, token: &str) -> Self {
        Self {
            base_url: server_url.trim().trim_end_matches('/').to_owned(),
            token: token.trim().to_owned(),
        }
    }

    pub fn base_url(&self) -> &str {
        &self.base_url
    }

    pub fn token(&self) -> &str {
        &self.token
    }

    fn agent(&self) -> ureq::Agent {
        ureq::Agent::config_builder()
            .timeout_global(Some(Duration::from_secs(25)))
            .http_status_as_error(false)
            .build()
            .into()
    }

    fn auth_header(&self) -> String {
        format!("Bearer {}", self.token)
    }

    fn url(&self, path: &str) -> String {
        format!("{}{}", self.base_url, path)
    }

    fn get_text(&self, path: &str) -> Result<String, String> {
        let mut resp = self
            .agent()
            .get(&self.url(path))
            .header("Accept", "application/json")
            .header("Authorization", &self.auth_header())
            .call()
            .map_err(|e| format!("Request failed: {e}"))?;
        let status = resp.status().as_u16();
        let text = resp
            .body_mut()
            .read_to_string()
            .map_err(|e| format!("Read failed: {e}"))?;
        if !(200..300).contains(&status) {
            return Err(format!("HTTP {status}: {}", summarize(&text)));
        }
        Ok(text)
    }

    fn get_json<T: DeserializeOwned>(&self, path: &str) -> Result<T, String> {
        let text = self.get_text(path)?;
        serde_json::from_str(&text).map_err(|e| format!("Invalid JSON: {e}"))
    }

    fn send_json<B: Serialize, T: DeserializeOwned>(
        &self,
        method: &str,
        path: &str,
        body: &B,
    ) -> Result<T, String> {
        let payload = serde_json::to_string(body).map_err(|e| format!("JSON encode error: {e}"))?;
        let agent = self.agent();
        let url = self.url(path);
        let mut resp = match method {
            "POST" => agent
                .post(&url)
                .header("Accept", "application/json")
                .header("Content-Type", "application/json")
                .header("Authorization", &self.auth_header())
                .send(&payload),
            "PATCH" => agent
                .patch(&url)
                .header("Accept", "application/json")
                .header("Content-Type", "application/json")
                .header("Authorization", &self.auth_header())
                .send(&payload),
            _ => return Err(format!("Unsupported method {method}")),
        }
        .map_err(|e| format!("Request failed: {e}"))?;
        let status = resp.status().as_u16();
        let text = resp
            .body_mut()
            .read_to_string()
            .map_err(|e| format!("Read failed: {e}"))?;
        if !(200..300).contains(&status) {
            return Err(format!("HTTP {status}: {}", summarize(&text)));
        }
        serde_json::from_str(&text).map_err(|e| format!("Invalid JSON: {e}"))
    }

    pub fn sync(&self) -> Result<SyncResponse, String> {
        let resp: SyncResponse = self.get_json("/api/sync?since=0")?;
        save_cache(&resp);
        Ok(resp)
    }

    pub fn get_issue(&self, id: &str) -> Result<IssueDetailResponse, String> {
        self.get_json(&format!("/api/issues/{id}"))
    }

    pub fn create_issue(&self, input: &CreateIssueInput) -> Result<Issue, String> {
        self.send_json("POST", "/api/issues", input)
    }

    pub fn update_issue(&self, id: &str, input: &UpdateIssueInput) -> Result<Issue, String> {
        self.send_json("PATCH", &format!("/api/issues/{id}"), input)
    }

    pub fn add_comment(&self, issue_id: &str, body_md: &str) -> Result<IssueComment, String> {
        let input = CreateCommentInput {
            body_md: body_md.to_owned(),
        };
        self.send_json("POST", &format!("/api/issues/{issue_id}/comments"), &input)
    }

    pub fn update_document(&self, id: &str, input: &UpdateDocumentInput) -> Result<Document, String> {
        self.send_json("PATCH", &format!("/api/documents/{id}"), input)
    }

    pub fn upload_document(&self, project_id: &str, path: &Path) -> Result<Document, String> {
        let filename = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("document.html");
        let file_bytes = fs::read(path).map_err(|e| format!("Cannot read {filename}: {e}"))?;
        let boundary = "----TriathlonNativeBoundary7MA4YWxkTrZu0gW";
        let mut body = Vec::with_capacity(file_bytes.len() + 512);

        body.extend_from_slice(
            format!(
                "--{boundary}\r\nContent-Disposition: form-data; name=\"projectId\"\r\n\r\n{project_id}\r\n"
            )
            .as_bytes(),
        );
        let safe_name = filename.replace('"', "_");
        body.extend_from_slice(
            format!(
                "--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{safe_name}\"\r\nContent-Type: application/octet-stream\r\n\r\n"
            )
            .as_bytes(),
        );
        body.extend_from_slice(&file_bytes);
        body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());

        let mut resp = self
            .agent()
            .post(&self.url("/api/documents/upload"))
            .header("Accept", "application/json")
            .header("Authorization", &self.auth_header())
            .header("Content-Type", &format!("multipart/form-data; boundary={boundary}"))
            .send(&body[..])
            .map_err(|e| format!("Upload failed: {e}"))?;
        let status = resp.status().as_u16();
        let text = resp
            .body_mut()
            .read_to_string()
            .map_err(|e| format!("Read failed: {e}"))?;
        if !(200..300).contains(&status) {
            return Err(format!("HTTP {status}: {}", summarize(&text)));
        }
        serde_json::from_str(&text).map_err(|e| format!("Invalid JSON: {e}"))
    }

    pub fn get_document_content(&self, id: &str) -> Result<String, String> {
        self.get_text(&format!("/api/documents/{id}/content"))
    }

    pub fn upload_attachment(&self, path: &Path) -> Result<AttachmentUploadResponse, String> {
        let filename = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("attachment");
        let bytes = fs::read(path).map_err(|e| format!("Cannot read {filename}: {e}"))?;
        let content_type = image_content_type(filename);
        self.upload_attachment_bytes(filename, &bytes, content_type)
    }

    pub fn upload_attachment_bytes(
        &self,
        filename: &str,
        bytes: &[u8],
        content_type: &str,
    ) -> Result<AttachmentUploadResponse, String> {
        let boundary = "----TriathlonNativeAttachmentBoundary7MA4YWxkTrZu0gW";
        let safe_name = filename.replace('"', "_");
        let mut body = Vec::with_capacity(bytes.len() + 512);
        body.extend_from_slice(
            format!(
                "--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{safe_name}\"\r\nContent-Type: {content_type}\r\n\r\n"
            )
            .as_bytes(),
        );
        body.extend_from_slice(bytes);
        body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());

        let mut resp = self
            .agent()
            .post(&self.url("/api/attachments"))
            .header("Accept", "application/json")
            .header("Authorization", &self.auth_header())
            .header("Content-Type", &format!("multipart/form-data; boundary={boundary}"))
            .send(&body[..])
            .map_err(|e| format!("Upload failed: {e}"))?;
        let status = resp.status().as_u16();
        let text = resp
            .body_mut()
            .read_to_string()
            .map_err(|e| format!("Read failed: {e}"))?;
        if !(200..300).contains(&status) {
            return Err(format!("HTTP {status}: {}", summarize(&text)));
        }
        serde_json::from_str(&text).map_err(|e| format!("Invalid JSON: {e}"))
    }

    pub fn get_pr(&self, id: &str) -> Result<PrDetailResponse, String> {
        self.get_json(&format!("/api/prs/{id}"))
    }

    pub fn submit_pr_review(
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
        let _: serde_json::Value =
            self.send_json("POST", &format!("/api/prs/{id}/reviews"), &input)?;
        Ok(())
    }

    pub fn merge_pr(&self, id: &str, method: &str) -> Result<(), String> {
        let input = MergePrInput {
            method: method.to_owned(),
        };
        let _: serde_json::Value =
            self.send_json("POST", &format!("/api/prs/{id}/merge"), &input)?;
        Ok(())
    }

    pub fn rerun_pr_checks(&self, id: &str) -> Result<(), String> {
        let mut resp = self
            .agent()
            .post(&self.url(&format!("/api/prs/{id}/rerun-checks")))
            .header("Accept", "application/json")
            .header("Authorization", &self.auth_header())
            .send("")
            .map_err(|e| format!("Request failed: {e}"))?;
        let status = resp.status().as_u16();
        if !(200..300).contains(&status) {
            let text = resp.body_mut().read_to_string().unwrap_or_default();
            return Err(format!("HTTP {status}: {}", summarize(&text)));
        }
        Ok(())
    }

    fn delete_empty(&self, path: &str) -> Result<(), String> {
        let mut resp = self
            .agent()
            .delete(&self.url(path))
            .header("Accept", "application/json")
            .header("Authorization", &self.auth_header())
            .call()
            .map_err(|e| format!("Request failed: {e}"))?;
        let status = resp.status().as_u16();
        if !(200..300).contains(&status) {
            let text = resp.body_mut().read_to_string().unwrap_or_default();
            return Err(format!("HTTP {status}: {}", summarize(&text)));
        }
        Ok(())
    }

    pub fn auth_me(&self) -> Result<AuthMeResponse, String> {
        self.get_json("/api/auth/me")
    }

    pub fn create_project(&self, input: &CreateProjectInput) -> Result<Project, String> {
        self.send_json("POST", "/api/projects", input)
    }

    pub fn delete_project(&self, id: &str) -> Result<(), String> {
        self.delete_empty(&format!("/api/projects/{id}"))
    }

    pub fn sync_project_github(&self, id: &str) -> Result<GitHubSyncBackfillResponse, String> {
        self.send_json("POST", &format!("/api/projects/{id}/github-sync"), &serde_json::json!({}))
    }

    pub fn github_app_info(&self) -> Result<GitHubAppInfoResponse, String> {
        self.get_json("/api/github/app")
    }

    pub fn create_document(&self, input: &CreateDocumentInput) -> Result<Document, String> {
        self.send_json("POST", "/api/documents", input)
    }

    pub fn delete_document(&self, id: &str) -> Result<(), String> {
        self.delete_empty(&format!("/api/documents/{id}"))
    }

    pub fn delete_issue(&self, id: &str) -> Result<(), String> {
        self.delete_empty(&format!("/api/issues/{id}"))
    }

    pub fn list_tokens(&self) -> Result<Vec<ApiTokenInfo>, String> {
        self.get_json("/api/tokens")
    }

    pub fn create_token(&self, name: &str) -> Result<CreateTokenResponse, String> {
        let input = CreateTokenInput { name: name.to_owned() };
        self.send_json("POST", "/api/tokens", &input)
    }

    pub fn revoke_token(&self, id: &str) -> Result<(), String> {
        self.delete_empty(&format!("/api/tokens/{id}"))
    }

    fn post_empty(&self, path: &str) -> Result<(), String> {
        let mut resp = self
            .agent()
            .post(&self.url(path))
            .header("Accept", "application/json")
            .header("Authorization", &self.auth_header())
            .send("")
            .map_err(|e| format!("Request failed: {e}"))?;
        let status = resp.status().as_u16();
        if !(200..300).contains(&status) {
            let text = resp.body_mut().read_to_string().unwrap_or_default();
            return Err(format!("HTTP {status}: {}", summarize(&text)));
        }
        Ok(())
    }

    pub fn mark_inbox_read(&self, id: &str) -> Result<(), String> {
        self.post_empty(&format!("/api/inbox/{id}/read"))
    }

    pub fn mark_all_inbox_read(&self) -> Result<(), String> {
        self.post_empty("/api/inbox/read-all")
    }

    pub fn delete_inbox_item(&self, id: &str) -> Result<(), String> {
        self.delete_empty(&format!("/api/inbox/{id}"))
    }

    pub fn create_cycle(&self, input: &CreateCycleInput) -> Result<Cycle, String> {
        self.send_json("POST", "/api/cycles", input)
    }

    pub fn rollover_cycle(&self, id: &str) -> Result<Cycle, String> {
        self.send_json(
            "POST",
            &format!("/api/cycles/{id}/rollover"),
            &serde_json::json!({}),
        )
    }

    pub fn create_issue_relation(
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
    }

    pub fn delete_relation(&self, id: &str) -> Result<(), String> {
        self.delete_empty(&format!("/api/relations/{id}"))
    }

    pub fn search_workspace(
        &self,
        query: &str,
        project_id: Option<&str>,
    ) -> Result<Vec<SearchHit>, String> {
        let mut path = format!("/api/search?q={}", encode_query_param(query.trim()));
        if let Some(pid) = project_id.filter(|p| !p.is_empty()) {
            path.push_str("&projectId=");
            path.push_str(&encode_query_param(pid));
        }
        let text = self.get_text(&path)?;
        parse_search_hits(&text)
    }
}

fn summarize(text: &str) -> String {
    let trimmed = text.trim();
    if trimmed.len() > 160 {
        format!("{}…", &trimmed[..160])
    } else {
        trimmed.to_owned()
    }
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
