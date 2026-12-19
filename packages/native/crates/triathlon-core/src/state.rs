#![forbid(unsafe_code)]

use std::path::PathBuf;
#[cfg(not(target_arch = "wasm32"))]
use std::sync::Arc;
#[cfg(not(target_arch = "wasm32"))]
use std::sync::atomic::{AtomicU64, Ordering};
#[cfg(not(target_arch = "wasm32"))]
use std::sync::mpsc::{self, Receiver, Sender};
#[cfg(not(target_arch = "wasm32"))]
use std::thread;

#[cfg(target_arch = "wasm32")]
use rune::AppHandle;
use rune::TextEdit;
#[cfg(not(target_arch = "wasm32"))]
use rune::Waker;
use rune_kit::SwipeState;
use rune_kit::diff::{Annotation, DiffState, LineRange, LineRef, Side, parse as parse_diff};
use rune_kit::shell::PaneState;

#[cfg(not(target_arch = "wasm32"))]
use crate::api::{ApiClient, load_cache, load_config, save_config};
use crate::models::{
    ApiTokenInfo, AuthMeResponse, CreateDocumentInput, CreateIssueInput, CreateProjectInput,
    CreateTokenResponse, Document, GitHubAppInfoResponse, GitHubSyncBackfillResponse, Issue,
    IssueComment, IssueDetailResponse, PRIORITIES, PrDetailResponse, PrInlineCommentInput, Project,
    PullRequest, STATUSES, SyncResponse, UpdateDocumentInput, UpdateIssueInput,
};
#[cfg(not(target_arch = "wasm32"))]
use crate::models::UserConfig;
#[cfg(target_arch = "wasm32")]
use crate::web_api::{
    WebClient, connect_web_ws, web_hide_doc_overlay, web_navigate, web_show_doc_overlay,
    web_trigger_upload,
};
#[cfg(not(target_arch = "wasm32"))]
use crate::ws::spawn_ws_loop;

#[derive(Clone, PartialEq, Eq, Debug)]
pub enum AuthState {
    Checking,
    Authenticated(String),
    Unauthenticated,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum View {
    Issues,
    Documents,
    Prs,
    Settings,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum DocMode {
    Preview,
    Edit,
}

#[derive(Clone, Debug)]
pub enum PaletteAction {
    SwitchView(View),
    NewIssue,
    SyncNow,
    ToggleTheme,
    OpenIssue(String),
    OpenDoc(String),
    OpenPr(String),
}

#[derive(Clone, Debug)]
pub struct PaletteEntry {
    pub key: String,
    pub label: String,
    pub detail: String,
    pub action: PaletteAction,
}

pub enum ApiEvent {
    AuthChecked(Result<AuthMeResponse, String>),
    LoggedOut,
    SyncLoaded(Result<SyncResponse, String>),
    WsStatus(bool),
    WsDelta,
    ProjectCreated(Result<Project, String>),
    ProjectDeleted(String, Result<(), String>),
    ProjectGitHubSynced(Result<GitHubSyncBackfillResponse, String>),
    GitHubAppLoaded(Result<GitHubAppInfoResponse, String>),
    TokensLoaded(Result<Vec<ApiTokenInfo>, String>),
    TokenCreated(Result<CreateTokenResponse, String>),
    TokenRevoked(String, Result<(), String>),
    IssueDetailLoaded(String, Result<IssueDetailResponse, String>),
    IssueCreated(Result<Issue, String>),
    IssueUpdated(Result<Issue, String>),
    IssueDeleted(String, Result<(), String>),
    CommentAdded(String, Result<IssueComment, String>),
    DocumentCreated(Result<Document, String>),
    DocumentUpdated(Result<Document, String>),
    DocumentDeleted(String, Result<(), String>),
    DocumentUploaded(Result<Document, String>),
    PrDetailLoaded(String, Result<PrDetailResponse, String>),
    PrReviewed(String, String, Result<(), String>),
    PrMerged(String, Result<(), String>),
    PrChecksRerun(Result<(), String>),
}

pub struct AppState {
    pub sidebar: PaneState,
    pub swipe_rows: SwipeState<String>,
    pub view: View,
    pub dark_mode: bool,
    pub auth_state: AuthState,

    // Connection / config
    pub server_url: TextEdit,
    pub token: TextEdit,
    pub syncing: bool,
    pub ws_connected: bool,
    pub status_message: Option<String>,
    pub error: Option<String>,
    pub pending_open_url: Option<String>,

    // Settings: projects, GitHub App, API tokens
    pub new_project_key: TextEdit,
    pub new_project_name: TextEdit,
    pub github_app: Option<GitHubAppInfoResponse>,
    pub tokens: Vec<ApiTokenInfo>,
    pub new_token_name: TextEdit,
    pub created_token_secret: Option<String>,

    // Workspace data
    pub projects: Vec<Project>,
    pub issues: Vec<Issue>,
    pub documents: Vec<Document>,
    pub pull_requests: Vec<PullRequest>,
    pub active_project_id: Option<String>,

    // Command palette (Cmd+K / Ctrl+K)
    pub palette_open: bool,
    pub palette_query: TextEdit,

    // Issues view state + keyboard triage
    pub status_filter: Option<String>,
    pub search: TextEdit,
    pub focused_issue_idx: usize,
    pub selected_issue_id: Option<String>,
    pub selected_issue_comments: Vec<IssueComment>,
    pub comment_draft: TextEdit,
    pub loading_detail: bool,

    // New issue modal
    pub new_issue_open: bool,
    pub new_issue_title: TextEdit,
    pub new_issue_body: TextEdit,
    pub new_issue_status: String,
    pub new_issue_priority: String,

    // Documents view state
    pub selected_doc_id: Option<String>,
    pub doc_mode: DocMode,
    pub doc_title_edit: TextEdit,
    pub doc_body_edit: TextEdit,
    pub doc_allow_scripts: bool,
    pub uploading_doc: bool,

    // Pull Requests view state
    pub selected_pr_id: Option<String>,
    pub pr_detail: Option<PrDetailResponse>,
    pub pr_diff: DiffState,
    pub loading_pr: bool,
    pub pr_inline_target: Option<LineRange>,
    pub pr_inline_draft: TextEdit,

    // Background channel & WS lifecycle (native) / AppHandle (wasm32)
    #[cfg(not(target_arch = "wasm32"))]
    tx: Sender<ApiEvent>,
    #[cfg(not(target_arch = "wasm32"))]
    rx: Receiver<ApiEvent>,
    #[cfg(not(target_arch = "wasm32"))]
    waker: Option<Waker>,
    #[cfg(not(target_arch = "wasm32"))]
    ws_gen: Arc<AtomicU64>,
    #[cfg(target_arch = "wasm32")]
    web_handle: Option<AppHandle<AppState>>,
}

impl AppState {
    pub fn new() -> Self {
        #[cfg(not(target_arch = "wasm32"))]
        let cfg = load_config();
        #[cfg(not(target_arch = "wasm32"))]
        let (tx, rx) = mpsc::channel();
        #[cfg(not(target_arch = "wasm32"))]
        let initial_view = if cfg.token.trim().is_empty() {
            View::Settings
        } else {
            View::Issues
        };
        #[cfg(target_arch = "wasm32")]
        let initial_view = View::Issues;

        #[cfg(not(target_arch = "wasm32"))]
        let (initial_url, initial_token) = (cfg.server_url, cfg.token);
        #[cfg(target_arch = "wasm32")]
        let (initial_url, initial_token) = (String::new(), String::new());

        #[cfg(not(target_arch = "wasm32"))]
        let auth_state = if initial_token.trim().is_empty() {
            AuthState::Unauthenticated
        } else {
            AuthState::Authenticated("token".to_owned())
        };
        #[cfg(target_arch = "wasm32")]
        let auth_state = AuthState::Checking;

        #[allow(unused_mut)]
        let mut state = Self {
            sidebar: PaneState::new(224.0).range(176.0, 320.0),
            swipe_rows: SwipeState::new(),
            view: initial_view,
            dark_mode: true,
            auth_state,
            server_url: TextEdit::new(initial_url),
            token: TextEdit::new(initial_token),
            syncing: false,
            ws_connected: false,
            status_message: None,
            error: None,
            pending_open_url: None,
            new_project_key: TextEdit::new(""),
            new_project_name: TextEdit::new(""),
            github_app: None,
            tokens: Vec::new(),
            new_token_name: TextEdit::new(""),
            created_token_secret: None,
            projects: Vec::new(),
            issues: Vec::new(),
            documents: Vec::new(),
            pull_requests: Vec::new(),
            active_project_id: None,
            palette_open: false,
            palette_query: TextEdit::new(""),
            status_filter: None,
            search: TextEdit::new(""),
            focused_issue_idx: 0,
            selected_issue_id: None,
            selected_issue_comments: Vec::new(),
            comment_draft: TextEdit::new(""),
            loading_detail: false,
            new_issue_open: false,
            new_issue_title: TextEdit::new(""),
            new_issue_body: TextEdit::new(""),
            new_issue_status: "todo".to_owned(),
            new_issue_priority: "medium".to_owned(),
            selected_doc_id: None,
            doc_mode: DocMode::Preview,
            doc_title_edit: TextEdit::new(""),
            doc_body_edit: TextEdit::new(""),
            doc_allow_scripts: false,
            uploading_doc: false,
            selected_pr_id: None,
            pr_detail: None,
            pr_diff: DiffState::new(Vec::new()),
            loading_pr: false,
            pr_inline_target: None,
            pr_inline_draft: TextEdit::new(""),
            #[cfg(not(target_arch = "wasm32"))]
            tx,
            #[cfg(not(target_arch = "wasm32"))]
            rx,
            #[cfg(not(target_arch = "wasm32"))]
            waker: None,
            #[cfg(not(target_arch = "wasm32"))]
            ws_gen: Arc::new(AtomicU64::new(0)),
            #[cfg(target_arch = "wasm32")]
            web_handle: None,
        };

        #[cfg(not(target_arch = "wasm32"))]
        if state.has_credentials()
            && let Some(cached) = load_cache()
        {
            state.projects = cached.projects;
            state.issues = cached.issues;
            state.documents = cached.documents;
            state.pull_requests = cached.pull_requests;
        }
        state
    }

    #[cfg(not(target_arch = "wasm32"))]
    pub fn set_waker(&mut self, waker: Waker) {
        self.waker = Some(waker);
    }

    #[cfg(target_arch = "wasm32")]
    pub fn set_web_handle(&mut self, handle: AppHandle<AppState>) {
        self.web_handle = Some(handle);
    }

    #[cfg(not(target_arch = "wasm32"))]
    pub fn client(&self) -> ApiClient {
        ApiClient::new(&self.server_url.text, &self.token.text)
    }

    #[cfg(target_arch = "wasm32")]
    pub fn web_client(&self) -> WebClient {
        WebClient::new(&self.server_url.text, &self.token.text)
    }

    pub fn has_credentials(&self) -> bool {
        #[cfg(target_arch = "wasm32")]
        {
            true
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            !self.server_url.text.trim().is_empty() && !self.token.text.trim().is_empty()
        }
    }

    #[cfg(not(target_arch = "wasm32"))]
    fn spawn(&self, work: impl FnOnce(ApiClient) -> ApiEvent + Send + 'static) {
        let client = self.client();
        let tx = self.tx.clone();
        let waker = self.waker.clone();
        thread::spawn(move || {
            let event = work(client);
            let _ = tx.send(event);
            if let Some(w) = waker {
                w();
            }
        });
    }

    #[cfg(target_arch = "wasm32")]
    fn spawn_web<F>(&self, fut: F)
    where
        F: std::future::Future<Output = ApiEvent> + 'static,
    {
        let Some(handle) = self.web_handle.clone() else {
            return;
        };
        wasm_bindgen_futures::spawn_local(async move {
            let event = fut.await;
            handle.update(move |s, _| {
                s.apply_event(event);
            });
        });
    }

    pub fn start_realtime(&mut self) {
        if !self.has_credentials() {
            return;
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let next_gen = self.ws_gen.fetch_add(1, Ordering::Relaxed) + 1;
            spawn_ws_loop(
                self.server_url.text.clone(),
                self.token.text.clone(),
                next_gen,
                self.ws_gen.clone(),
                self.tx.clone(),
                self.waker.clone(),
            );
        }
        #[cfg(target_arch = "wasm32")]
        if let Some(handle) = self.web_handle.clone() {
            let h1 = handle.clone();
            let h2 = handle;
            connect_web_ws(
                move |connected| {
                    h1.update(move |s, _| s.apply_event(ApiEvent::WsStatus(connected)));
                },
                move || {
                    h2.update(|s, _| s.apply_event(ApiEvent::WsDelta));
                },
            );
        }
    }

    pub fn check_auth(&mut self) {
        #[cfg(target_arch = "wasm32")]
        {
            self.auth_state = AuthState::Checking;
            let client = self.web_client();
            self.spawn_web(async move { ApiEvent::AuthChecked(client.auth_me().await) });
        }
        #[cfg(not(target_arch = "wasm32"))]
        if self.has_credentials() {
            self.start_sync();
            self.start_realtime();
        }
    }

    pub fn sign_in_with_github(&mut self) {
        #[cfg(target_arch = "wasm32")]
        web_navigate("/api/auth/github/login");
        #[cfg(not(target_arch = "wasm32"))]
        {
            self.view = View::Settings;
        }
    }

    pub fn sign_out(&mut self) {
        self.hide_doc_overlay();
        #[cfg(target_arch = "wasm32")]
        {
            let client = self.web_client();
            self.spawn_web(async move {
                let _ = client.logout().await;
                ApiEvent::LoggedOut
            });
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            self.token = TextEdit::new("");
            self.auth_state = AuthState::Unauthenticated;
            self.view = View::Settings;
        }
    }

    pub fn set_view(&mut self, view: View) {
        self.view = view;
        if view == View::Settings {
            self.load_settings_data();
        }
        self.sync_doc_overlay();
    }

    pub fn load_settings_data(&mut self) {
        if !self.has_credentials() {
            return;
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            self.spawn(|client| ApiEvent::GitHubAppLoaded(client.github_app_info()));
            self.spawn(|client| ApiEvent::TokensLoaded(client.list_tokens()));
        }
        #[cfg(target_arch = "wasm32")]
        {
            let c1 = self.web_client();
            self.spawn_web(async move { ApiEvent::GitHubAppLoaded(c1.github_app_info().await) });
            let c2 = self.web_client();
            self.spawn_web(async move { ApiEvent::TokensLoaded(c2.list_tokens().await) });
        }
    }

    pub fn create_project(&mut self) {
        let key = self.new_project_key.text.trim().to_uppercase();
        let name = self.new_project_name.text.trim().to_owned();
        if key.len() < 2 || name.is_empty() {
            self.error = Some("Project key (2+ chars) and name are required.".to_owned());
            return;
        }
        let input = CreateProjectInput {
            key,
            name,
            github_repo: None,
            github_installation_id: None,
        };
        self.new_project_key = TextEdit::new("");
        self.new_project_name = TextEdit::new("");
        self.status_message = Some("Creating project…".to_owned());
        #[cfg(not(target_arch = "wasm32"))]
        self.spawn(move |client| ApiEvent::ProjectCreated(client.create_project(&input)));
        #[cfg(target_arch = "wasm32")]
        {
            let client = self.web_client();
            self.spawn_web(async move { ApiEvent::ProjectCreated(client.create_project(&input).await) });
        }
    }

    pub fn delete_project(&mut self, id: String) {
        self.status_message = Some("Deleting project…".to_owned());
        #[cfg(not(target_arch = "wasm32"))]
        self.spawn(move |client| {
            let res = client.delete_project(&id);
            ApiEvent::ProjectDeleted(id, res)
        });
        #[cfg(target_arch = "wasm32")]
        {
            let client = self.web_client();
            self.spawn_web(async move {
                let res = client.delete_project(&id).await;
                ApiEvent::ProjectDeleted(id, res)
            });
        }
    }

    pub fn sync_project_github(&mut self, id: String) {
        self.status_message = Some("Syncing GitHub PRs & Issues…".to_owned());
        #[cfg(not(target_arch = "wasm32"))]
        self.spawn(move |client| ApiEvent::ProjectGitHubSynced(client.sync_project_github(&id)));
        #[cfg(target_arch = "wasm32")]
        {
            let client = self.web_client();
            self.spawn_web(async move {
                ApiEvent::ProjectGitHubSynced(client.sync_project_github(&id).await)
            });
        }
    }

    pub fn create_token(&mut self) {
        let name = self.new_token_name.text.trim().to_owned();
        let name = if name.is_empty() {
            "Personal Token".to_owned()
        } else {
            name
        };
        self.new_token_name = TextEdit::new("");
        self.created_token_secret = None;
        self.status_message = Some("Creating API token…".to_owned());
        #[cfg(not(target_arch = "wasm32"))]
        self.spawn(move |client| ApiEvent::TokenCreated(client.create_token(&name)));
        #[cfg(target_arch = "wasm32")]
        {
            let client = self.web_client();
            self.spawn_web(async move { ApiEvent::TokenCreated(client.create_token(&name).await) });
        }
    }

    pub fn revoke_token(&mut self, id: String) {
        self.status_message = Some("Revoking token…".to_owned());
        #[cfg(not(target_arch = "wasm32"))]
        self.spawn(move |client| {
            let res = client.revoke_token(&id);
            ApiEvent::TokenRevoked(id, res)
        });
        #[cfg(target_arch = "wasm32")]
        {
            let client = self.web_client();
            self.spawn_web(async move {
                let res = client.revoke_token(&id).await;
                ApiEvent::TokenRevoked(id, res)
            });
        }
    }

    pub fn delete_selected_issue(&mut self) {
        let Some(id) = self.selected_issue_id.clone() else {
            return;
        };
        self.delete_issue_by_id(id);
    }

    pub fn delete_issue_by_id(&mut self, id: String) {
        self.status_message = Some("Deleting issue…".to_owned());
        #[cfg(not(target_arch = "wasm32"))]
        self.spawn(move |client| {
            let res = client.delete_issue(&id);
            ApiEvent::IssueDeleted(id, res)
        });
        #[cfg(target_arch = "wasm32")]
        {
            let client = self.web_client();
            self.spawn_web(async move {
                let res = client.delete_issue(&id).await;
                ApiEvent::IssueDeleted(id, res)
            });
        }
    }

    pub fn toggle_issue_done(&mut self, id: String) {
        let next = self
            .issues
            .iter()
            .find(|i| i.id == id)
            .map(|i| if i.status == "done" { "in_progress" } else { "done" })
            .unwrap_or("done");
        self.update_issue_status(id, next.to_owned());
    }

    pub fn cycle_issue_status_by_id(&mut self, id: String) {
        let Some(current) = self.issues.iter().find(|i| i.id == id).map(|i| i.status.clone())
        else {
            return;
        };
        let pos = STATUSES.iter().position(|s| *s == current).unwrap_or(0);
        let next = STATUSES[(pos + 1) % STATUSES.len()];
        self.update_issue_status(id, next.to_owned());
    }

    pub fn cycle_issue_priority_by_id(&mut self, id: String) {
        let Some(current) = self.issues.iter().find(|i| i.id == id).map(|i| i.priority.clone())
        else {
            return;
        };
        let pos = PRIORITIES.iter().position(|p| *p == current).unwrap_or(0);
        let next = PRIORITIES[(pos + 1) % PRIORITIES.len()];
        self.update_issue_priority(id, next.to_owned());
    }

    pub fn approve_pr_by_id(&mut self, pr_id: String) {
        self.status_message = Some("Submitting APPROVE…".to_owned());
        #[cfg(not(target_arch = "wasm32"))]
        self.spawn(move |client| {
            let res = client.submit_pr_review(&pr_id, "APPROVE", "", Vec::new());
            ApiEvent::PrReviewed(pr_id, "approved".to_owned(), res)
        });
        #[cfg(target_arch = "wasm32")]
        {
            let client = self.web_client();
            self.spawn_web(async move {
                let res = client.submit_pr_review(&pr_id, "APPROVE", "", Vec::new()).await;
                ApiEvent::PrReviewed(pr_id, "approved".to_owned(), res)
            });
        }
    }

    pub fn go_back(&mut self) -> bool {
        if self.new_issue_open {
            self.close_new_issue();
            return true;
        }
        if self.view == View::Issues && self.selected_issue_id.is_some() {
            self.selected_issue_id = None;
            return true;
        }
        if self.view == View::Documents && self.selected_doc_id.is_some() {
            self.selected_doc_id = None;
            self.sync_doc_overlay();
            return true;
        }
        if self.view == View::Prs && self.selected_pr_id.is_some() {
            self.selected_pr_id = None;
            return true;
        }
        false
    }

    pub fn step_view(&mut self, delta: isize) -> bool {
        let tabs = [View::Issues, View::Documents, View::Prs, View::Settings];
        let idx = tabs.iter().position(|v| *v == self.view).unwrap_or(0) as isize;
        let next = (idx + delta).clamp(0, (tabs.len() - 1) as isize) as usize;
        if tabs[next] == self.view {
            return false;
        }
        self.set_view(tabs[next]);
        true
    }

    pub fn create_new_document(&mut self) {
        let Some(project_id) = self
            .active_project_id
            .clone()
            .or_else(|| self.projects.first().map(|p| p.id.clone()))
        else {
            self.error = Some("Create or sync a project first.".to_owned());
            return;
        };
        let n = self.documents.len() + 1;
        let input = CreateDocumentInput {
            project_id,
            title: format!("Untitled Doc {n}"),
            body_md: "# Untitled\n\n".to_owned(),
        };
        self.status_message = Some("Creating document…".to_owned());
        #[cfg(not(target_arch = "wasm32"))]
        self.spawn(move |client| ApiEvent::DocumentCreated(client.create_document(&input)));
        #[cfg(target_arch = "wasm32")]
        {
            let client = self.web_client();
            self.spawn_web(async move {
                ApiEvent::DocumentCreated(client.create_document(&input).await)
            });
        }
    }

    pub fn delete_selected_document(&mut self) {
        let Some(id) = self.selected_doc_id.clone() else {
            return;
        };
        self.delete_document_by_id(id);
    }

    pub fn delete_document_by_id(&mut self, id: String) {
        self.hide_doc_overlay();
        self.status_message = Some("Deleting document…".to_owned());
        #[cfg(not(target_arch = "wasm32"))]
        self.spawn(move |client| {
            let res = client.delete_document(&id);
            ApiEvent::DocumentDeleted(id, res)
        });
        #[cfg(target_arch = "wasm32")]
        {
            let client = self.web_client();
            self.spawn_web(async move {
                let res = client.delete_document(&id).await;
                ApiEvent::DocumentDeleted(id, res)
            });
        }
    }

    pub fn toggle_doc_scripts(&mut self) {
        self.doc_allow_scripts = !self.doc_allow_scripts;
        self.sync_doc_overlay();
    }

    pub fn trigger_web_upload(&mut self) {
        let Some(project_id) = self
            .active_project_id
            .clone()
            .or_else(|| self.projects.first().map(|p| p.id.clone()))
        else {
            self.error = Some("Create or sync a project first.".to_owned());
            return;
        };
        #[cfg(target_arch = "wasm32")]
        {
            web_trigger_upload(&project_id);
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let _ = project_id;
            self.status_message = Some("Drag & drop .html, .mhtml, or .md files onto the window.".to_owned());
        }
    }

    pub fn hide_doc_overlay(&self) {
        #[cfg(target_arch = "wasm32")]
        web_hide_doc_overlay();
    }

    pub fn sync_doc_overlay(&self) {
        #[cfg(target_arch = "wasm32")]
        {
            let modal_open = self.palette_open || self.new_issue_open || self.pr_inline_target.is_some();
            if !modal_open
                && self.view == View::Documents
                && matches!(self.auth_state, AuthState::Authenticated(_))
                && let Some(doc_id) = &self.selected_doc_id
                && let Some(doc) = self.documents.iter().find(|d| &d.id == doc_id)
                && matches!(
                    doc.format.to_ascii_lowercase().as_str(),
                    "html" | "htm" | "mhtml" | "mht"
                )
            {
                web_show_doc_overlay(&doc.id, &doc.format, self.doc_allow_scripts);
                return;
            }
            web_hide_doc_overlay();
        }
    }

    pub fn start_sync(&mut self) {
        if !self.has_credentials() {
            self.view = View::Settings;
            self.error = Some("Enter your Triathlon server URL and API token.".to_owned());
            return;
        }
        self.syncing = true;
        self.error = None;
        #[cfg(not(target_arch = "wasm32"))]
        self.spawn(|client| ApiEvent::SyncLoaded(client.sync()));
        #[cfg(target_arch = "wasm32")]
        {
            let client = self.web_client();
            self.spawn_web(async move { ApiEvent::SyncLoaded(client.sync().await) });
        }
    }

    pub fn save_settings_and_sync(&mut self) {
        #[cfg(not(target_arch = "wasm32"))]
        {
            let cfg = UserConfig {
                server_url: self.server_url.text.trim().to_owned(),
                token: self.token.text.trim().to_owned(),
            };
            if let Err(err) = save_config(&cfg) {
                self.error = Some(err);
                return;
            }
        }
        self.status_message = Some("Saved config".to_owned());
        self.view = View::Issues;
        self.start_sync();
        self.start_realtime();
    }

    pub fn cycle_project(&mut self) {
        if self.projects.is_empty() {
            return;
        }
        let next = match &self.active_project_id {
            None => Some(self.projects[0].id.clone()),
            Some(current) => {
                let idx = self.projects.iter().position(|p| &p.id == current);
                match idx {
                    Some(i) if i + 1 < self.projects.len() => Some(self.projects[i + 1].id.clone()),
                    _ => None,
                }
            }
        };
        self.active_project_id = next;
        self.selected_issue_id = None;
        self.selected_doc_id = None;
        self.selected_pr_id = None;
        self.focused_issue_idx = 0;
    }

    pub fn active_project_label(&self) -> String {
        match &self.active_project_id {
            None => "All".to_owned(),
            Some(pid) => self
                .projects
                .iter()
                .find(|p| &p.id == pid)
                .map(|p| p.key.clone())
                .unwrap_or_else(|| "All".to_owned()),
        }
    }

    pub fn open_palette(&mut self) {
        self.palette_query = TextEdit::new("");
        self.palette_query.focused = true;
        self.palette_open = true;
        self.sync_doc_overlay();
    }

    pub fn close_palette(&mut self) {
        self.palette_open = false;
        self.sync_doc_overlay();
    }

    pub fn palette_entries(&self) -> Vec<PaletteEntry> {
        let q = self.palette_query.text.trim().to_lowercase();
        let mut items = vec![
            PaletteEntry {
                key: "pal-new".into(),
                label: "New Issue".into(),
                detail: "Action".into(),
                action: PaletteAction::NewIssue,
            },
            PaletteEntry {
                key: "pal-issues".into(),
                label: "Go to Issues".into(),
                detail: "View".into(),
                action: PaletteAction::SwitchView(View::Issues),
            },
            PaletteEntry {
                key: "pal-docs".into(),
                label: "Go to Documents".into(),
                detail: "View".into(),
                action: PaletteAction::SwitchView(View::Documents),
            },
            PaletteEntry {
                key: "pal-prs".into(),
                label: "Go to Pull Requests".into(),
                detail: "View".into(),
                action: PaletteAction::SwitchView(View::Prs),
            },
            PaletteEntry {
                key: "pal-sync".into(),
                label: "Sync Now".into(),
                detail: "Action".into(),
                action: PaletteAction::SyncNow,
            },
            PaletteEntry {
                key: "pal-theme".into(),
                label: if self.dark_mode {
                    "Switch to Light Theme".into()
                } else {
                    "Switch to Dark Theme".into()
                },
                detail: "Theme".into(),
                action: PaletteAction::ToggleTheme,
            },
        ];

        for issue in self.issues.iter().take(30) {
            items.push(PaletteEntry {
                key: format!("pal-iss-{}", issue.id),
                label: format!("{}  {}", issue.identifier, issue.title),
                detail: issue.status.clone(),
                action: PaletteAction::OpenIssue(issue.id.clone()),
            });
        }
        for doc in self.documents.iter().take(20) {
            items.push(PaletteEntry {
                key: format!("pal-doc-{}", doc.id),
                label: doc.title.clone(),
                detail: doc.format.to_uppercase(),
                action: PaletteAction::OpenDoc(doc.id.clone()),
            });
        }
        for pr in self.pull_requests.iter().take(20) {
            items.push(PaletteEntry {
                key: format!("pal-pr-{}", pr.id),
                label: format!("#{}  {}", pr.github_number, pr.title),
                detail: pr.state.clone(),
                action: PaletteAction::OpenPr(pr.id.clone()),
            });
        }

        if !q.is_empty() {
            items.retain(|entry| {
                entry.label.to_lowercase().contains(&q) || entry.detail.to_lowercase().contains(&q)
            });
        }
        items.truncate(10);
        items
    }

    pub fn run_palette_action(&mut self, action: PaletteAction) {
        self.palette_open = false;
        match action {
            PaletteAction::SwitchView(v) => {
                self.set_view(v);
                if v == View::Issues {
                    self.selected_issue_id = None;
                }
                if v == View::Prs {
                    self.selected_pr_id = None;
                }
            }
            PaletteAction::NewIssue => self.open_new_issue(),
            PaletteAction::SyncNow => {
                self.start_sync();
                self.sync_doc_overlay();
            }
            PaletteAction::ToggleTheme => {
                self.dark_mode = !self.dark_mode;
                self.sync_doc_overlay();
            }
            PaletteAction::OpenIssue(id) => {
                self.set_view(View::Issues);
                self.open_issue(id);
            }
            PaletteAction::OpenDoc(id) => {
                self.set_view(View::Documents);
                self.open_document(id);
            }
            PaletteAction::OpenPr(id) => {
                self.set_view(View::Prs);
                self.open_pr(id);
            }
        }
    }

    pub fn move_issue_focus(&mut self, delta: isize) {
        let len = self.filtered_issues().len();
        if len == 0 {
            self.focused_issue_idx = 0;
            return;
        }
        let next = (self.focused_issue_idx as isize + delta).clamp(0, (len - 1) as isize);
        self.focused_issue_idx = next as usize;
    }

    pub fn open_focused_issue(&mut self) {
        let id = self
            .filtered_issues()
            .get(self.focused_issue_idx)
            .map(|i| i.id.clone());
        if let Some(id) = id {
            self.open_issue(id);
        }
    }

    pub fn cycle_focused_status(&mut self) {
        let target = if let Some(id) = &self.selected_issue_id {
            self.issues.iter().find(|i| &i.id == id).map(|i| (i.id.clone(), i.status.clone()))
        } else {
            self.filtered_issues()
                .get(self.focused_issue_idx)
                .map(|i| (i.id.clone(), i.status.clone()))
        };
        let Some((id, current)) = target else { return };
        let pos = STATUSES.iter().position(|s| *s == current).unwrap_or(0);
        let next = STATUSES[(pos + 1) % STATUSES.len()];
        self.update_issue_status(id, next.to_owned());
    }

    pub fn cycle_focused_priority(&mut self) {
        let target = if let Some(id) = &self.selected_issue_id {
            self.issues
                .iter()
                .find(|i| &i.id == id)
                .map(|i| (i.id.clone(), i.priority.clone()))
        } else {
            self.filtered_issues()
                .get(self.focused_issue_idx)
                .map(|i| (i.id.clone(), i.priority.clone()))
        };
        let Some((id, current)) = target else { return };
        let pos = PRIORITIES.iter().position(|p| *p == current).unwrap_or(0);
        let next = PRIORITIES[(pos + 1) % PRIORITIES.len()];
        self.update_issue_priority(id, next.to_owned());
    }

    pub fn open_issue(&mut self, id: String) {
        self.selected_issue_id = Some(id.clone());
        self.selected_issue_comments.clear();
        self.comment_draft = TextEdit::new("");
        self.loading_detail = true;
        #[cfg(not(target_arch = "wasm32"))]
        self.spawn(move |client| {
            let res = client.get_issue(&id);
            ApiEvent::IssueDetailLoaded(id, res)
        });
        #[cfg(target_arch = "wasm32")]
        {
            let client = self.web_client();
            self.spawn_web(async move {
                let res = client.get_issue(&id).await;
                ApiEvent::IssueDetailLoaded(id, res)
            });
        }
    }

    pub fn update_issue_status(&mut self, id: String, status: String) {
        let rev = self.issues.iter().find(|i| i.id == id).map(|i| i.revision);
        if let Some(issue) = self.issues.iter_mut().find(|i| i.id == id) {
            issue.status = status.clone();
        }
        let input = UpdateIssueInput {
            status: Some(status),
            revision: rev,
            ..Default::default()
        };
        #[cfg(not(target_arch = "wasm32"))]
        self.spawn(move |client| ApiEvent::IssueUpdated(client.update_issue(&id, &input)));
        #[cfg(target_arch = "wasm32")]
        {
            let client = self.web_client();
            self.spawn_web(async move { ApiEvent::IssueUpdated(client.update_issue(&id, &input).await) });
        }
    }

    pub fn update_issue_priority(&mut self, id: String, priority: String) {
        let rev = self.issues.iter().find(|i| i.id == id).map(|i| i.revision);
        if let Some(issue) = self.issues.iter_mut().find(|i| i.id == id) {
            issue.priority = priority.clone();
        }
        let input = UpdateIssueInput {
            priority: Some(priority),
            revision: rev,
            ..Default::default()
        };
        #[cfg(not(target_arch = "wasm32"))]
        self.spawn(move |client| ApiEvent::IssueUpdated(client.update_issue(&id, &input)));
        #[cfg(target_arch = "wasm32")]
        {
            let client = self.web_client();
            self.spawn_web(async move { ApiEvent::IssueUpdated(client.update_issue(&id, &input).await) });
        }
    }

    pub fn submit_comment(&mut self) {
        let Some(issue_id) = self.selected_issue_id.clone() else {
            return;
        };
        let body = self.comment_draft.text.trim().to_owned();
        if body.is_empty() {
            return;
        }
        self.comment_draft = TextEdit::new("");
        #[cfg(not(target_arch = "wasm32"))]
        self.spawn(move |client| {
            let res = client.add_comment(&issue_id, &body);
            ApiEvent::CommentAdded(issue_id, res)
        });
        #[cfg(target_arch = "wasm32")]
        {
            let client = self.web_client();
            self.spawn_web(async move {
                let res = client.add_comment(&issue_id, &body).await;
                ApiEvent::CommentAdded(issue_id, res)
            });
        }
    }

    pub fn open_new_issue(&mut self) {
        if self.projects.is_empty() {
            self.error = Some("No projects available. Sync or create a project first.".to_owned());
            return;
        }
        self.new_issue_title = TextEdit::new("");
        self.new_issue_body = TextEdit::new("");
        self.new_issue_status = "todo".to_owned();
        self.new_issue_priority = "medium".to_owned();
        self.new_issue_open = true;
        self.sync_doc_overlay();
    }

    pub fn close_new_issue(&mut self) {
        self.new_issue_open = false;
        self.sync_doc_overlay();
    }

    pub fn submit_new_issue(&mut self) {
        let title = self.new_issue_title.text.trim().to_owned();
        if title.is_empty() {
            self.error = Some("Issue title is required.".to_owned());
            return;
        }
        let Some(project_id) = self
            .active_project_id
            .clone()
            .or_else(|| self.projects.first().map(|p| p.id.clone()))
        else {
            return;
        };
        let input = CreateIssueInput {
            project_id,
            title,
            body_md: self.new_issue_body.text.clone(),
            status: self.new_issue_status.clone(),
            priority: self.new_issue_priority.clone(),
        };
        self.new_issue_open = false;
        self.sync_doc_overlay();
        #[cfg(not(target_arch = "wasm32"))]
        self.spawn(move |client| ApiEvent::IssueCreated(client.create_issue(&input)));
        #[cfg(target_arch = "wasm32")]
        {
            let client = self.web_client();
            self.spawn_web(async move { ApiEvent::IssueCreated(client.create_issue(&input).await) });
        }
    }

    pub fn open_document(&mut self, id: String) {
        self.selected_doc_id = Some(id.clone());
        self.doc_mode = DocMode::Preview;
        self.doc_allow_scripts = false;
        if let Some(doc) = self.documents.iter().find(|d| d.id == id) {
            self.doc_title_edit = TextEdit::new(doc.title.clone());
            self.doc_body_edit = TextEdit::new(doc.body_md.clone());
        }
        self.sync_doc_overlay();
    }

    pub fn save_document(&mut self) {
        let Some(doc_id) = self.selected_doc_id.clone() else {
            return;
        };
        let Some(doc) = self.documents.iter().find(|d| d.id == doc_id) else {
            return;
        };
        let title = self.doc_title_edit.text.trim().to_owned();
        if title.is_empty() {
            return;
        }
        let input = UpdateDocumentInput {
            title,
            body_md: self.doc_body_edit.text.clone(),
            revision: doc.revision,
        };
        self.status_message = Some("Saving…".to_owned());
        #[cfg(not(target_arch = "wasm32"))]
        self.spawn(move |client| ApiEvent::DocumentUpdated(client.update_document(&doc_id, &input)));
        #[cfg(target_arch = "wasm32")]
        {
            let client = self.web_client();
            self.spawn_web(async move {
                ApiEvent::DocumentUpdated(client.update_document(&doc_id, &input).await)
            });
        }
    }

    pub fn upload_dropped_files(&mut self, paths: &[PathBuf]) {
        #[cfg(target_arch = "wasm32")]
        {
            let _ = paths;
            self.error = Some("Use the Web / Documents view to upload HTML/MHTML files in a browser.".to_owned());
            return;
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let Some(project_id) = self
                .active_project_id
                .clone()
                .or_else(|| self.projects.first().map(|p| p.id.clone()))
            else {
                self.error = Some("Create or sync a project before uploading documents.".to_owned());
                return;
            };
            let supported: Vec<PathBuf> = paths
                .iter()
                .filter(|p| {
                    p.extension()
                        .and_then(|e| e.to_str())
                        .map(|ext| {
                            matches!(
                                ext.to_ascii_lowercase().as_str(),
                                "html" | "htm" | "mhtml" | "mht" | "md" | "markdown"
                            )
                        })
                        .unwrap_or(false)
                })
                .cloned()
                .collect();
            if supported.is_empty() {
                self.error = Some("Drop .html, .mhtml, or .md files to upload.".to_owned());
                return;
            }
            self.uploading_doc = true;
            self.status_message = Some(format!("Uploading {} file(s)…", supported.len()));
            for path in supported {
                let pid = project_id.clone();
                self.spawn(move |client| ApiEvent::DocumentUploaded(client.upload_document(&pid, &path)));
            }
        }
    }

    pub fn open_pr(&mut self, id: String) {
        self.selected_pr_id = Some(id.clone());
        self.pr_detail = None;
        self.pr_diff = DiffState::new(Vec::new());
        self.pr_inline_target = None;
        self.pr_inline_draft = TextEdit::new("");
        self.loading_pr = true;
        #[cfg(not(target_arch = "wasm32"))]
        self.spawn(move |client| {
            let res = client.get_pr(&id);
            ApiEvent::PrDetailLoaded(id, res)
        });
        #[cfg(target_arch = "wasm32")]
        {
            let client = self.web_client();
            self.spawn_web(async move {
                let res = client.get_pr(&id).await;
                ApiEvent::PrDetailLoaded(id, res)
            });
        }
    }

    pub fn start_pr_inline_comment(&mut self, range: LineRange) {
        self.pr_inline_target = Some(range);
        self.pr_inline_draft = TextEdit::new("");
        self.pr_inline_draft.focused = true;
    }

    pub fn submit_pr_inline_comment(&mut self) {
        let Some(pr_id) = self.selected_pr_id.clone() else {
            return;
        };
        let Some(range) = self.pr_inline_target.take() else {
            return;
        };
        let body = self.pr_inline_draft.text.trim().to_owned();
        if body.is_empty() {
            return;
        }
        let path = self
            .pr_diff
            .files()
            .get(range.file)
            .map(|f| f.path().to_owned())
            .unwrap_or_default();
        if path.is_empty() {
            return;
        }
        let side = match range.end.side {
            Side::Old => "LEFT".to_owned(),
            Side::New => "RIGHT".to_owned(),
        };
        let line = range.end.line as i64;
        self.pr_inline_draft = TextEdit::new("");
        self.status_message = Some("Posting review comment…".to_owned());
        let comment = PrInlineCommentInput {
            path,
            line,
            side,
            body,
        };
        #[cfg(not(target_arch = "wasm32"))]
        self.spawn(move |client| {
            let res = client.submit_pr_review(&pr_id, "COMMENT", "", vec![comment]);
            ApiEvent::PrReviewed(pr_id, "commented".to_owned(), res)
        });
        #[cfg(target_arch = "wasm32")]
        {
            let client = self.web_client();
            self.spawn_web(async move {
                let res = client.submit_pr_review(&pr_id, "COMMENT", "", vec![comment]).await;
                ApiEvent::PrReviewed(pr_id, "commented".to_owned(), res)
            });
        }
    }

    pub fn submit_pr_verdict(&mut self, event: &'static str) {
        let Some(pr_id) = self.selected_pr_id.clone() else {
            return;
        };
        let review_state = if event == "APPROVE" {
            "approved"
        } else {
            "changes_requested"
        };
        self.status_message = Some(format!("Submitting {event}…"));
        #[cfg(not(target_arch = "wasm32"))]
        self.spawn(move |client| {
            let res = client.submit_pr_review(&pr_id, event, "", Vec::new());
            ApiEvent::PrReviewed(pr_id, review_state.to_owned(), res)
        });
        #[cfg(target_arch = "wasm32")]
        {
            let client = self.web_client();
            self.spawn_web(async move {
                let res = client.submit_pr_review(&pr_id, event, "", Vec::new()).await;
                ApiEvent::PrReviewed(pr_id, review_state.to_owned(), res)
            });
        }
    }

    pub fn merge_selected_pr(&mut self, method: &'static str) {
        let Some(pr_id) = self.selected_pr_id.clone() else {
            return;
        };
        self.status_message = Some(format!("Merging ({method})…"));
        #[cfg(not(target_arch = "wasm32"))]
        self.spawn(move |client| {
            let res = client.merge_pr(&pr_id, method);
            ApiEvent::PrMerged(pr_id, res)
        });
        #[cfg(target_arch = "wasm32")]
        {
            let client = self.web_client();
            self.spawn_web(async move {
                let res = client.merge_pr(&pr_id, method).await;
                ApiEvent::PrMerged(pr_id, res)
            });
        }
    }

    pub fn rerun_selected_pr_checks(&mut self) {
        let Some(pr_id) = self.selected_pr_id.clone() else {
            return;
        };
        self.status_message = Some("Re-running CI checks…".to_owned());
        #[cfg(not(target_arch = "wasm32"))]
        self.spawn(move |client| ApiEvent::PrChecksRerun(client.rerun_pr_checks(&pr_id)));
        #[cfg(target_arch = "wasm32")]
        {
            let client = self.web_client();
            self.spawn_web(async move { ApiEvent::PrChecksRerun(client.rerun_pr_checks(&pr_id).await) });
        }
    }

    pub fn queue_open_path(&mut self, path_suffix: &str) {
        let url = if path_suffix.starts_with("http://") || path_suffix.starts_with("https://") {
            path_suffix.to_owned()
        } else {
            let base = self.server_url.text.trim().trim_end_matches('/');
            if base.is_empty() {
                path_suffix.to_owned()
            } else {
                format!("{base}{path_suffix}")
            }
        };
        #[cfg(target_arch = "wasm32")]
        {
            let _ = rune::web::open_url(&url);
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            self.pending_open_url = Some(url);
            if let Some(w) = &self.waker {
                w();
            }
        }
    }

    #[cfg(not(target_arch = "wasm32"))]
    pub fn poll_events(&mut self) -> bool {
        let mut changed = false;
        while let Ok(event) = self.rx.try_recv() {
            changed = true;
            self.apply_event(event);
        }
        changed
    }

    pub fn apply_event(&mut self, event: ApiEvent) {
        match event {
                ApiEvent::AuthChecked(Ok(auth)) => {
                    if auth.authenticated {
                        self.auth_state = AuthState::Authenticated(
                            auth.login.unwrap_or_else(|| "user".to_owned()),
                        );
                        self.error = None;
                        self.start_sync();
                        self.start_realtime();
                        self.load_settings_data();
                    } else {
                        self.auth_state = AuthState::Unauthenticated;
                        self.hide_doc_overlay();
                    }
                }
                ApiEvent::AuthChecked(Err(err)) => {
                    self.auth_state = AuthState::Unauthenticated;
                    self.error = Some(err);
                    self.hide_doc_overlay();
                }
                ApiEvent::LoggedOut => {
                    self.auth_state = AuthState::Unauthenticated;
                    self.projects.clear();
                    self.issues.clear();
                    self.documents.clear();
                    self.pull_requests.clear();
                    self.tokens.clear();
                    self.selected_issue_id = None;
                    self.selected_doc_id = None;
                    self.selected_pr_id = None;
                    self.ws_connected = false;
                    self.hide_doc_overlay();
                }
                ApiEvent::ProjectCreated(Ok(project)) => {
                    self.status_message = Some(format!("Created project {}", project.key));
                    self.projects.push(project);
                }
                ApiEvent::ProjectCreated(Err(err)) => {
                    self.error = Some(err);
                }
                ApiEvent::ProjectDeleted(id, Ok(())) => {
                    self.projects.retain(|p| p.id != id);
                    if self.active_project_id.as_deref() == Some(id.as_str()) {
                        self.active_project_id = None;
                    }
                    self.status_message = Some("Project deleted".to_owned());
                    self.start_sync();
                }
                ApiEvent::ProjectDeleted(_, Err(err)) => {
                    self.error = Some(err);
                }
                ApiEvent::ProjectGitHubSynced(Ok(res)) => {
                    self.status_message = Some(format!(
                        "Synced {} PRs & {} issues from GitHub",
                        res.synced_prs, res.synced_issues
                    ));
                    self.start_sync();
                }
                ApiEvent::ProjectGitHubSynced(Err(err)) => {
                    self.error = Some(err);
                }
                ApiEvent::GitHubAppLoaded(Ok(info)) => {
                    self.github_app = Some(info);
                }
                ApiEvent::GitHubAppLoaded(Err(_)) => {}
                ApiEvent::TokensLoaded(Ok(tokens)) => {
                    self.tokens = tokens;
                }
                ApiEvent::TokensLoaded(Err(_)) => {}
                ApiEvent::TokenCreated(Ok(created)) => {
                    self.created_token_secret = Some(created.token.clone());
                    self.tokens.insert(0, created.info);
                    self.status_message = Some("API token created — copy it now".to_owned());
                }
                ApiEvent::TokenCreated(Err(err)) => {
                    self.error = Some(err);
                }
                ApiEvent::TokenRevoked(id, Ok(())) => {
                    self.tokens.retain(|t| t.id != id);
                    self.status_message = Some("API token revoked".to_owned());
                }
                ApiEvent::TokenRevoked(_, Err(err)) => {
                    self.error = Some(err);
                }
                ApiEvent::IssueDeleted(id, Ok(())) => {
                    self.issues.retain(|i| i.id != id);
                    if self.selected_issue_id.as_deref() == Some(id.as_str()) {
                        self.selected_issue_id = None;
                    }
                    self.status_message = Some("Issue deleted".to_owned());
                }
                ApiEvent::IssueDeleted(_, Err(err)) => {
                    self.error = Some(err);
                }
                ApiEvent::DocumentCreated(Ok(doc)) => {
                    let id = doc.id.clone();
                    self.documents.insert(0, doc);
                    self.set_view(View::Documents);
                    self.open_document(id);
                    self.doc_mode = DocMode::Edit;
                    self.status_message = Some("Document created".to_owned());
                }
                ApiEvent::DocumentCreated(Err(err)) => {
                    self.error = Some(err);
                }
                ApiEvent::DocumentDeleted(id, Ok(())) => {
                    self.documents.retain(|d| d.id != id);
                    if self.selected_doc_id.as_deref() == Some(id.as_str()) {
                        self.selected_doc_id = None;
                    }
                    self.sync_doc_overlay();
                    self.status_message = Some("Document deleted".to_owned());
                }
                ApiEvent::DocumentDeleted(_, Err(err)) => {
                    self.error = Some(err);
                }
                ApiEvent::WsStatus(connected) => {
                    self.ws_connected = connected;
                }
                ApiEvent::WsDelta => {
                    if !self.syncing {
                        self.start_sync();
                    }
                }
                ApiEvent::SyncLoaded(Ok(sync)) => {
                    self.syncing = false;
                    self.error = None;
                    self.projects = sync.projects;
                    self.issues = sync.issues;
                    self.documents = sync.documents;
                    self.pull_requests = sync.pull_requests;
                    self.status_message = Some(format!(
                        "{} issues · {} docs · {} PRs",
                        self.issues.len(),
                        self.documents.len(),
                        self.pull_requests.len()
                    ));
                }
                ApiEvent::SyncLoaded(Err(err)) => {
                    self.syncing = false;
                    self.error = Some(err);
                }
                ApiEvent::IssueDetailLoaded(id, Ok(detail)) => {
                    if self.selected_issue_id.as_deref() == Some(id.as_str()) {
                        self.loading_detail = false;
                        self.selected_issue_comments = detail.comments;
                    }
                    if let Some(slot) = self.issues.iter_mut().find(|i| i.id == detail.issue.id) {
                        *slot = detail.issue;
                    }
                }
                ApiEvent::IssueDetailLoaded(_, Err(err)) => {
                    self.loading_detail = false;
                    self.error = Some(err);
                }
                ApiEvent::IssueCreated(Ok(issue)) => {
                    let id = issue.id.clone();
                    self.issues.insert(0, issue);
                    self.status_message = Some("Issue created".to_owned());
                    self.open_issue(id);
                }
                ApiEvent::IssueCreated(Err(err)) => {
                    self.error = Some(err);
                }
                ApiEvent::IssueUpdated(Ok(issue)) => {
                    if let Some(slot) = self.issues.iter_mut().find(|i| i.id == issue.id) {
                        *slot = issue;
                    }
                }
                ApiEvent::IssueUpdated(Err(err)) => {
                    self.error = Some(err);
                }
                ApiEvent::CommentAdded(issue_id, Ok(comment)) => {
                    if self.selected_issue_id.as_deref() == Some(issue_id.as_str()) {
                        self.selected_issue_comments.push(comment);
                    }
                }
                ApiEvent::CommentAdded(_, Err(err)) => {
                    self.error = Some(err);
                }
                ApiEvent::DocumentUpdated(Ok(doc)) => {
                    if let Some(slot) = self.documents.iter_mut().find(|d| d.id == doc.id) {
                        *slot = doc.clone();
                    }
                    self.status_message = Some(format!("Saved {}", doc.slug));
                }
                ApiEvent::DocumentUpdated(Err(err)) => {
                    self.error = Some(err);
                }
                ApiEvent::DocumentUploaded(Ok(doc)) => {
                    self.uploading_doc = false;
                    let id = doc.id.clone();
                    self.status_message = Some(format!("Uploaded {}", doc.title));
                    self.documents.insert(0, doc);
                    self.view = View::Documents;
                    self.open_document(id);
                }
                ApiEvent::DocumentUploaded(Err(err)) => {
                    self.uploading_doc = false;
                    self.error = Some(err);
                }
                ApiEvent::PrDetailLoaded(id, Ok(detail)) => {
                    if self.selected_pr_id.as_deref() == Some(id.as_str()) {
                        self.loading_pr = false;
                        let files = parse_diff(&detail.diff_text);
                        let mut diff = DiffState::new(files);
                        let mut annotations = Vec::new();
                        for comment in &detail.comments {
                            if let Some(line) = comment.line
                                && line > 0
                                && let Some(file_idx) =
                                    diff.files().iter().position(|f| f.path() == comment.path.as_str())
                            {
                                let side = if comment.side == "LEFT" {
                                    Side::Old
                                } else {
                                    Side::New
                                };
                                annotations.push(Annotation::new(
                                    file_idx,
                                    LineRef::new(side, line as u32),
                                    format!("{}: {}", comment.author, comment.body),
                                ));
                            }
                        }
                        if !annotations.is_empty() {
                            diff.set_annotations(annotations);
                        }
                        self.pr_diff = diff;
                        self.pr_detail = Some(detail);
                    }
                }
                ApiEvent::PrDetailLoaded(_, Err(err)) => {
                    self.loading_pr = false;
                    self.error = Some(err);
                }
                ApiEvent::PrReviewed(id, next_state, Ok(())) => {
                    self.status_message = Some(format!("Review submitted ({next_state})"));
                    if let Some(pr) = self.pull_requests.iter_mut().find(|p| p.id == id) {
                        pr.review_state = next_state;
                    }
                    if self.selected_pr_id.as_deref() == Some(id.as_str()) {
                        self.open_pr(id);
                    }
                }
                ApiEvent::PrReviewed(_, _, Err(err)) => {
                    self.error = Some(err);
                }
                ApiEvent::PrMerged(id, Ok(())) => {
                    self.status_message = Some("PR merged".to_owned());
                    if let Some(pr) = self.pull_requests.iter_mut().find(|p| p.id == id) {
                        pr.state = "merged".to_owned();
                    }
                }
                ApiEvent::PrMerged(_, Err(err)) => {
                    self.error = Some(err);
                }
                ApiEvent::PrChecksRerun(Ok(())) => {
                    self.status_message = Some("CI checks re-triggered".to_owned());
                }
                ApiEvent::PrChecksRerun(Err(err)) => {
                    self.error = Some(err);
                }
        }
    }

    pub fn filtered_issues(&self) -> Vec<&Issue> {
        let q = self.search.text.trim().to_lowercase();
        self.issues
            .iter()
            .filter(|issue| {
                if let Some(pid) = &self.active_project_id
                    && &issue.project_id != pid
                {
                    return false;
                }
                if let Some(sf) = &self.status_filter
                    && &issue.status != sf
                {
                    return false;
                }
                if !q.is_empty()
                    && !issue.title.to_lowercase().contains(&q)
                    && !issue.identifier.to_lowercase().contains(&q)
                {
                    return false;
                }
                true
            })
            .collect()
    }

    pub fn filtered_documents(&self) -> Vec<&Document> {
        self.documents
            .iter()
            .filter(|doc| {
                if let Some(pid) = &self.active_project_id {
                    &doc.project_id == pid
                } else {
                    true
                }
            })
            .collect()
    }

    pub fn filtered_prs(&self) -> Vec<&PullRequest> {
        self.pull_requests
            .iter()
            .filter(|pr| {
                if let Some(pid) = &self.active_project_id {
                    &pr.project_id == pid
                } else {
                    true
                }
            })
            .collect()
    }

    pub fn apply_demo_scene(&mut self) {
        self.view = View::Issues;
        self.auth_state = AuthState::Authenticated("octocat".to_owned());
        self.error = None;
        self.syncing = false;
        self.ws_connected = true;
        self.projects = vec![Project {
            id: "proj-1".into(),
            key: "TRI".into(),
            name: "Triathlon".into(),
            github_repo: Some("acme/triathlon".into()),
            github_installation_id: Some(12345),
            created_at: "2026-12-15T10:00:00Z".into(),
            updated_at: "2026-12-16T12:00:00Z".into(),
        }];
        self.issues = vec![
            Issue {
                id: "iss-1".into(),
                project_id: "proj-1".into(),
                number: 1,
                identifier: "TRI-1".into(),
                title: "Unified Rune native workspace (Mac + Windows + iOS)".into(),
                body_md: "## Highlights\n- Live WebSocket `/api/ws` sync + offline cache\n- `⌘K` command palette + `j`/`k`/`s`/`p` triage\n- Inline PR review comments & Squash merge".into(),
                status: "in_progress".into(),
                priority: "high".into(),
                labels: vec!["rune".into(), "native".into()],
                github_issue_number: Some(12),
                github_sync_enabled: true,
                revision: 2,
                created_at: "2026-12-16T10:00:00Z".into(),
                updated_at: "2026-12-16T17:00:00Z".into(),
            },
            Issue {
                id: "iss-2".into(),
                project_id: "proj-1".into(),
                number: 2,
                identifier: "TRI-2".into(),
                title: "Cloudflare R2 storage for saved Canvas MHTML pages".into(),
                body_md: "Store full-page MHTML captures in R2 with sandboxed preview.".into(),
                status: "done".into(),
                priority: "medium".into(),
                labels: vec!["docs".into(), "r2".into()],
                github_issue_number: None,
                github_sync_enabled: false,
                revision: 3,
                created_at: "2026-12-16T11:00:00Z".into(),
                updated_at: "2026-12-16T12:25:00Z".into(),
            },
            Issue {
                id: "iss-3".into(),
                project_id: "proj-1".into(),
                number: 3,
                identifier: "TRI-3".into(),
                title: "Drag-and-drop HTML/MHTML upload into native apps".into(),
                body_md: "Drop saved pages directly onto Triathlon to upload to R2.".into(),
                status: "todo".into(),
                priority: "low".into(),
                labels: vec!["ux".into()],
                github_issue_number: None,
                github_sync_enabled: false,
                revision: 1,
                created_at: "2026-12-16T11:30:00Z".into(),
                updated_at: "2026-12-16T11:30:00Z".into(),
            },
        ];
        self.documents = vec![
            Document {
                id: "doc-1".into(),
                project_id: "proj-1".into(),
                parent_id: None,
                slug: "architecture".into(),
                title: "Architecture".into(),
                body_md: "# Triathlon v4\n\nCloudflare Workers + D1 + Durable Objects + R2.".into(),
                format: "markdown".into(),
                blob_key: None,
                content_type: Some("text/markdown; charset=utf-8".into()),
                byte_size: Some(64),
                revision: 1,
                created_at: "2026-12-15T10:00:00Z".into(),
                updated_at: "2026-12-16T12:00:00Z".into(),
            },
            Document {
                id: "doc-2".into(),
                project_id: "proj-1".into(),
                parent_id: None,
                slug: "week-1-canvas".into(),
                title: "Week 1 — Distributed Systems".into(),
                body_md: String::new(),
                format: "mhtml".into(),
                blob_key: Some("docs/proj-1/demo.mhtml".into()),
                content_type: Some("multipart/related".into()),
                byte_size: Some(1_420_000),
                revision: 1,
                created_at: "2026-12-16T12:00:00Z".into(),
                updated_at: "2026-12-16T12:15:00Z".into(),
            },
        ];
        self.pull_requests = vec![PullRequest {
            id: "pr-1".into(),
            project_id: "proj-1".into(),
            github_number: 18,
            title: "feat(docs): R2 HTML/MHTML viewer".into(),
            body_md: "Adds R2 bucket and sandboxed MHTML renderer.".into(),
            state: "open".into(),
            draft: false,
            head_ref: "feat/r2-docs".into(),
            head_sha: "53471b8".into(),
            base_ref: "main".into(),
            author: "octocat".into(),
            ci_status: "success".into(),
            review_state: "pending".into(),
            linked_issue_ids: vec!["iss-2".into()],
            updated_at: "2026-12-16T12:26:00Z".into(),
        }];
        self.status_message = Some("3 issues · 2 docs · 1 PR".to_owned());
    }
}
