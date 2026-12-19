#![forbid(unsafe_code)]

use std::fs;

use serde::{Deserialize, Serialize};

use crate::api::{ApiClient, outbox_path};
use crate::models::{CreateDocumentInput, CreateIssueInput, UpdateIssueInput};

/// A write mutation that failed while offline and will be replayed in order.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub enum QueuedMutation {
    CreateIssue(CreateIssueInput),
    UpdateIssue { id: String, input: UpdateIssueInput },
    AddComment { issue_id: String, body_md: String },
    CreateDocument(CreateDocumentInput),
    DeleteIssue(String),
    DeleteDocument(String),
}

impl QueuedMutation {
    pub fn execute(&self, client: &ApiClient) -> Result<(), String> {
        match self {
            QueuedMutation::CreateIssue(input) => {
                client.create_issue(input)?;
                Ok(())
            }
            QueuedMutation::UpdateIssue { id, input } => {
                client.update_issue(id, input)?;
                Ok(())
            }
            QueuedMutation::AddComment { issue_id, body_md } => {
                client.add_comment(issue_id, body_md)?;
                Ok(())
            }
            QueuedMutation::CreateDocument(input) => {
                client.create_document(input)?;
                Ok(())
            }
            QueuedMutation::DeleteIssue(id) => client.delete_issue(id),
            QueuedMutation::DeleteDocument(id) => client.delete_document(id),
        }
    }

    pub fn summary(&self) -> String {
        match self {
            QueuedMutation::CreateIssue(input) => format!("Create issue: {}", input.title),
            QueuedMutation::UpdateIssue { id, input } => match &input.status {
                Some(status) => format!("Update issue {id} → {status}"),
                None => format!("Update issue {id}"),
            },
            QueuedMutation::AddComment { issue_id, body_md } => {
                let preview: String = body_md.chars().take(40).collect();
                format!("Comment on {issue_id}: {preview}")
            }
            QueuedMutation::CreateDocument(input) => {
                format!("Create document: {}", input.title)
            }
            QueuedMutation::DeleteIssue(id) => format!("Delete issue {id}"),
            QueuedMutation::DeleteDocument(id) => format!("Delete document {id}"),
        }
    }
}

/// True for connection/transport failures and non-4xx HTTP failures.
/// HTTP 4xx errors are permanent client errors and are not queued offline.
pub fn is_offline_error(err: &str) -> bool {
    if let Some(rest) = err.strip_prefix("HTTP ") {
        let status = rest
            .split(|c: char| !c.is_ascii_digit())
            .next()
            .and_then(|digits| digits.parse::<u16>().ok())
            .unwrap_or(0);
        return !(400..500).contains(&status);
    }
    true
}

pub fn load_outbox() -> Vec<QueuedMutation> {
    let Some(path) = outbox_path() else {
        return Vec::new();
    };
    let Ok(raw) = fs::read_to_string(path) else {
        return Vec::new();
    };
    serde_json::from_str::<Vec<QueuedMutation>>(&raw).unwrap_or_default()
}

pub fn save_outbox(outbox: &[QueuedMutation]) {
    let Some(path) = outbox_path() else {
        return;
    };
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(body) = serde_json::to_string(outbox) {
        let _ = fs::write(path, body);
    }
}

#[cfg(test)]
mod tests {
    use super::is_offline_error;

    #[test]
    fn classifies_offline_vs_client_errors() {
        assert!(is_offline_error("Request failed: connection refused"));
        assert!(is_offline_error("HTTP 500: internal error"));
        assert!(!is_offline_error("HTTP 400: bad request"));
        assert!(!is_offline_error("HTTP 404: not found"));
        assert!(!is_offline_error("HTTP 422: validation failed"));
    }
}
