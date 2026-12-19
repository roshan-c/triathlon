#![forbid(unsafe_code)]

use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserConfig {
    pub server_url: String,
    pub token: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: String,
    pub key: String,
    pub name: String,
    pub github_repo: Option<String>,
    pub github_installation_id: Option<i64>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Issue {
    pub id: String,
    pub project_id: String,
    pub number: i64,
    pub identifier: String,
    pub title: String,
    pub body_md: String,
    pub status: String,
    pub priority: String,
    pub labels: Vec<String>,
    pub github_issue_number: Option<i64>,
    pub github_sync_enabled: bool,
    #[serde(default)]
    pub parent_id: Option<String>,
    #[serde(default)]
    pub cycle_id: Option<String>,
    pub revision: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IssueComment {
    pub id: String,
    pub issue_id: String,
    pub author: String,
    pub body_md: String,
    pub github_comment_id: Option<i64>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IssueDetailResponse {
    pub issue: Issue,
    pub comments: Vec<IssueComment>,
    pub linked_documents: Vec<Document>,
    pub linked_pull_requests: Vec<PullRequest>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Document {
    pub id: String,
    pub project_id: String,
    pub parent_id: Option<String>,
    pub slug: String,
    pub title: String,
    pub body_md: String,
    #[serde(default = "default_doc_format")]
    pub format: String,
    #[serde(default)]
    pub blob_key: Option<String>,
    #[serde(default)]
    pub content_type: Option<String>,
    #[serde(default)]
    pub byte_size: Option<i64>,
    pub revision: i64,
    pub created_at: String,
    pub updated_at: String,
}

fn default_doc_format() -> String {
    "markdown".to_owned()
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentLink {
    pub document_id: String,
    pub issue_id: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PullRequest {
    pub id: String,
    pub project_id: String,
    pub github_number: i64,
    pub title: String,
    pub body_md: String,
    pub state: String,
    pub draft: bool,
    pub head_ref: String,
    pub head_sha: String,
    pub base_ref: String,
    pub author: String,
    pub ci_status: String,
    pub review_state: String,
    pub linked_issue_ids: Vec<String>,
    pub updated_at: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrDiffFile {
    pub filename: String,
    pub status: String,
    pub additions: i64,
    pub deletions: i64,
    pub patch: Option<String>,
    pub previous_filename: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrReviewComment {
    pub id: i64,
    pub path: String,
    pub line: Option<i64>,
    pub side: String,
    pub body: String,
    pub author: String,
    pub created_at: String,
    pub in_reply_to_id: Option<i64>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrCheckRun {
    pub id: i64,
    pub name: String,
    pub status: String,
    pub conclusion: Option<String>,
    pub html_url: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrDetailResponse {
    pub pr: PullRequest,
    pub files: Vec<PrDiffFile>,
    pub comments: Vec<PrReviewComment>,
    pub checks: Vec<PrCheckRun>,
    pub diff_text: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncResponse {
    pub seq: i64,
    pub projects: Vec<Project>,
    pub issues: Vec<Issue>,
    pub documents: Vec<Document>,
    pub document_links: Vec<DocumentLink>,
    pub pull_requests: Vec<PullRequest>,
    #[serde(default)]
    pub cycles: Vec<Cycle>,
    #[serde(default)]
    pub relations: Vec<IssueRelation>,
    #[serde(default)]
    pub inbox: Vec<InboxItem>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentUploadResponse {
    pub id: String,
    pub url: String,
    pub filename: String,
    pub content_type: String,
    pub byte_size: i64,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[serde(default)]
pub struct Cycle {
    pub id: String,
    pub project_id: String,
    pub number: i64,
    pub name: String,
    pub starts_at: String,
    pub ends_at: String,
    pub status: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[serde(default)]
pub struct CreateCycleInput {
    pub project_id: String,
    pub name: String,
    pub starts_at: String,
    pub ends_at: String,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[serde(default)]
pub struct IssueRelation {
    pub id: String,
    pub source_issue_id: String,
    pub target_issue_id: String,
    pub kind: String,
    pub created_at: String,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[serde(default)]
pub struct CreateIssueRelationInput {
    pub target_issue_id: String,
    pub kind: String,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[serde(default)]
pub struct InboxItem {
    pub id: String,
    pub project_id: String,
    pub kind: String,
    pub title: String,
    pub body: String,
    pub entity_type: String,
    pub entity_id: String,
    pub read_at: Option<String>,
    pub created_at: String,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[serde(default)]
pub struct SearchHit {
    pub entity_type: String,
    pub entity_id: String,
    pub project_id: String,
    pub title: String,
    pub snippet: String,
    pub identifier: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateIssueInput {
    pub project_id: String,
    pub title: String,
    pub body_md: String,
    pub status: String,
    pub priority: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cycle_id: Option<String>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateIssueInput {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub body_md: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub priority: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cycle_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub revision: Option<i64>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateCommentInput {
    pub body_md: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateDocumentInput {
    pub title: String,
    pub body_md: String,
    pub revision: i64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrInlineCommentInput {
    pub path: String,
    pub line: i64,
    pub side: String,
    pub body: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SubmitPrReviewInput {
    pub event: String,
    pub body: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub comments: Vec<PrInlineCommentInput>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthMeResponse {
    pub authenticated: bool,
    pub login: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiTokenInfo {
    pub id: String,
    pub name: String,
    pub last_used_at: Option<String>,
    pub created_at: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateTokenResponse {
    pub token: String,
    pub info: ApiTokenInfo,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateTokenInput {
    pub name: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateProjectInput {
    pub key: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub github_repo: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub github_installation_id: Option<i64>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateDocumentInput {
    pub project_id: String,
    pub title: String,
    pub body_md: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubInstalledRepo {
    pub full_name: String,
    pub installation_id: i64,
    pub is_private: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubAppInfoResponse {
    pub configured: bool,
    pub slug: Option<String>,
    pub install_url: Option<String>,
    pub repos: Vec<GitHubInstalledRepo>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubSyncBackfillResponse {
    pub synced_prs: i64,
    pub synced_issues: i64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MergePrInput {
    pub method: String,
}

pub const STATUSES: [&str; 6] = ["backlog", "todo", "in_progress", "in_review", "done", "canceled"];

pub const PRIORITIES: [&str; 5] = ["urgent", "high", "medium", "low", "none"];

pub fn status_label(status: &str) -> &'static str {
    match status {
        "backlog" => "Backlog",
        "todo" => "Todo",
        "in_progress" => "In Progress",
        "in_review" => "In Review",
        "done" => "Done",
        "canceled" => "Canceled",
        _ => "Unknown",
    }
}

pub fn priority_label(priority: &str) -> &'static str {
    match priority {
        "urgent" => "Urgent",
        "high" => "High",
        "medium" => "Medium",
        "low" => "Low",
        _ => "None",
    }
}

pub fn format_bytes(bytes: Option<i64>) -> String {
    let Some(b) = bytes else { return String::new() };
    if b < 0 {
        return String::new();
    }
    if b < 1024 {
        format!("{b} B")
    } else if b < 1024 * 1024 {
        format!("{:.1} KB", b as f64 / 1024.0)
    } else {
        format!("{:.2} MB", b as f64 / (1024.0 * 1024.0))
    }
}

pub fn is_image_filename(filename: &str) -> bool {
    let lower = filename.to_ascii_lowercase();
    let ext = lower.rsplit('.').next().unwrap_or("");
    matches!(ext, "png" | "jpg" | "jpeg" | "webp" | "gif" | "avif")
}

pub fn image_content_type(filename: &str) -> &'static str {
    let lower = filename.to_ascii_lowercase();
    match lower.rsplit('.').next().unwrap_or("") {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "avif" => "image/avif",
        _ => "application/octet-stream",
    }
}

pub fn cycle_status_label(status: &str) -> &'static str {
    match status {
        "active" => "Active",
        "upcoming" => "Upcoming",
        "completed" | "done" => "Completed",
        "canceled" => "Canceled",
        _ => "Planned",
    }
}

pub fn cycle_date_range(starts_at: &str, ends_at: &str) -> String {
    let start = starts_at.get(..10).unwrap_or(starts_at);
    let end = ends_at.get(..10).unwrap_or(ends_at);
    format!("{start} → {end}")
}
