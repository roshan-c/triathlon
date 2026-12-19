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
    ApiTokenInfo, AttachmentUploadResponse, AuthMeResponse, CreateCycleInput, CreateDocumentInput,
    CreateIssueInput, CreateProjectInput, CreateTokenResponse, Cycle, Document,
    GitHubAppInfoResponse, GitHubSyncBackfillResponse, InboxItem, Issue, IssueComment,
    IssueDetailResponse, IssueRelation, PRIORITIES, PrDetailResponse, PrInlineCommentInput,
    Project, PullRequest, STATUSES, SearchHit, SyncResponse, UpdateDocumentInput,
    UpdateIssueInput,
};
#[cfg(not(target_arch = "wasm32"))]
use crate::models::UserConfig;
#[cfg(not(target_arch = "wasm32"))]
use crate::offline::{QueuedMutation, is_offline_error, load_outbox, save_outbox};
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
    Inbox,
    Documents,
    Prs,
    Cycles,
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
    AttachmentUploaded(Result<AttachmentUploadResponse, String>),
    CycleCreated(Result<Cycle, String>),
    CycleRolledOver(Result<Cycle, String>),
    DocumentContentLoaded(String, Result<String, String>),
    PrDetailLoaded(String, Result<PrDetailResponse, String>),
    PrReviewed(String, String, Result<(), String>),
    PrMerged(String, Result<(), String>),
    PrChecksRerun(Result<(), String>),
    SearchLoaded(Result<Vec<SearchHit>, String>),
    InboxRead(String, Result<(), String>),
    InboxAllRead(Result<(), String>),
    InboxDeleted(String, Result<(), String>),
    SubIssueCreated(Result<Issue, String>),
    #[cfg(not(target_arch = "wasm32"))]
    OfflineQueued(QueuedMutation, String),
    #[cfg(not(target_arch = "wasm32"))]
    OutboxFlushed(usize, Vec<QueuedMutation>),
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
    pub cycles: Vec<Cycle>,
    pub relations: Vec<IssueRelation>,
    pub inbox: Vec<InboxItem>,
    #[cfg(not(target_arch = "wasm32"))]
    pub outbox: Vec<QueuedMutation>,
    #[cfg(not(target_arch = "wasm32"))]
    outbox_flushing: bool,
    pub active_project_id: Option<String>,

    // Command palette (Cmd+K / Ctrl+K)
    pub palette_open: bool,
    pub palette_query: TextEdit,

    // Quick Jump (local + server FTS5 search)
    pub quick_jump_open: bool,
    pub quick_jump_query: TextEdit,
    pub search_results: Vec<SearchHit>,
    pub searching: bool,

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

    // Cycles view form state
    pub new_cycle_name: TextEdit,
    pub new_cycle_start: TextEdit,
    pub new_cycle_end: TextEdit,

    // Documents view state
    pub selected_doc_id: Option<String>,
    pub doc_mode: DocMode,
    pub doc_title_edit: TextEdit,
    pub doc_body_edit: TextEdit,
    pub doc_allow_scripts: bool,
    pub uploading_doc: bool,
    pub doc_raw_html: Option<String>,
    pub doc_html_loading: bool,
    pub doc_html_loaded_id: Option<String>,
    pub doc_webview_dirty: bool,
    #[cfg(not(target_arch = "wasm32"))]
    pub doc_webview: rune::NativeView,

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

        #[cfg(not(target_arch = "wasm32"))]
        let initial_outbox = load_outbox();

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
            cycles: Vec::new(),
            relations: Vec::new(),
            inbox: Vec::new(),
            #[cfg(not(target_arch = "wasm32"))]
            outbox: initial_outbox,
            #[cfg(not(target_arch = "wasm32"))]
            outbox_flushing: false,
            active_project_id: None,
            palette_open: false,
            palette_query: TextEdit::new(""),
            quick_jump_open: false,
            quick_jump_query: TextEdit::new(""),
            search_results: Vec::new(),
            searching: false,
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
            new_cycle_name: TextEdit::new(""),
            new_cycle_start: TextEdit::new(""),
            new_cycle_end: TextEdit::new(""),
            selected_doc_id: None,
            doc_mode: DocMode::Preview,
            doc_title_edit: TextEdit::new(""),
            doc_body_edit: TextEdit::new(""),
            doc_allow_scripts: false,
            uploading_doc: false,
            doc_raw_html: None,
            doc_html_loading: false,
            doc_html_loaded_id: None,
            doc_webview_dirty: false,
            #[cfg(not(target_arch = "wasm32"))]
            doc_webview: rune::NativeView::new(),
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
            state.cycles = cached.cycles;
            state.relations = cached.relations;
            state.inbox = cached.inbox;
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

    #[cfg(not(target_arch = "wasm32"))]
    fn spawn_mutation<T, F, G>(&self, mutation: QueuedMutation, work: F, map: G)
    where
        T: 'static,
        F: FnOnce(&ApiClient) -> Result<T, String> + Send + 'static,
        G: FnOnce(Result<T, String>) -> ApiEvent + Send + 'static,
    {
        let client = self.client();
        let tx = self.tx.clone();
        let waker = self.waker.clone();
        thread::spawn(move || {
            let result = work(&client);
            let event = match result {
                Err(err) if is_offline_error(&err) => ApiEvent::OfflineQueued(mutation, err),
                other => map(other),
            };
            let _ = tx.send(event);
            if let Some(w) = waker {
                w();
            }
        });
    }

    pub fn outbox_len(&self) -> usize {
        #[cfg(not(target_arch = "wasm32"))]
        {
            self.outbox.len()
        }
        #[cfg(target_arch = "wasm32")]
        {
            0
        }
    }

    #[cfg(not(target_arch = "wasm32"))]
    pub fn outbox_items(&self) -> &[QueuedMutation] {
        &self.outbox
    }

    #[cfg(not(target_arch = "wasm32"))]
    pub fn clear_outbox(&mut self) {
        self.outbox.clear();
        save_outbox(&self.outbox);
        self.status_message = Some("Outbox cleared".to_owned());
    }

    #[cfg(not(target_arch = "wasm32"))]
    pub fn retry_outbox_now(&mut self) {
        if self.outbox.is_empty() {
            self.status_message = Some("Outbox is empty — all synced".to_owned());
            return;
        }
        if !self.has_credentials() {
            self.status_message = Some("Set server URL and token to sync".to_owned());
            return;
        }
        self.status_message = Some(format!("Retrying {} queued change(s)…", self.outbox.len()));
        self.flush_outbox();
    }

    #[cfg(not(target_arch = "wasm32"))]
    pub fn flush_outbox(&mut self) {
        if self.outbox.is_empty() || self.outbox_flushing || !self.has_credentials() {
            return;
        }
        self.outbox_flushing = true;
        let queue = self.outbox.clone();
        let client = self.client();
        let tx = self.tx.clone();
        let waker = self.waker.clone();
        thread::spawn(move || {
            let mut flushed = 0usize;
            let mut remaining = Vec::new();
            let mut stopped = false;
            for mutation in queue {
                if stopped {
                    remaining.push(mutation);
                    continue;
                }
                match mutation.execute(&client) {
                    Ok(()) => flushed += 1,
                    Err(err) if is_offline_error(&err) => {
                        stopped = true;
                        remaining.push(mutation);
                    }
                    Err(_) => {
                        // Permanent 4xx rejection: drop the mutation instead of wedging the queue.
                    }
                }
            }
            let _ = tx.send(ApiEvent::OutboxFlushed(flushed, remaining));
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
        {
            let id_call = id.clone();
            let id_event = id.clone();
            let mutation = QueuedMutation::DeleteIssue(id);
            self.spawn_mutation(
                mutation,
                move |client| client.delete_issue(&id_call),
                move |res| ApiEvent::IssueDeleted(id_event, res),
            );
        }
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
        if self.view == View::Cycles {
            self.set_view(View::Issues);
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
        let tabs = [
            View::Issues,
            View::Inbox,
            View::Documents,
            View::Prs,
            View::Cycles,
            View::Settings,
        ];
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
        {
            let mutation = QueuedMutation::CreateDocument(input.clone());
            self.spawn_mutation(
                mutation,
                move |client| client.create_document(&input),
                |res| ApiEvent::DocumentCreated(res),
            );
        }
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
        {
            let id_call = id.clone();
            let id_event = id.clone();
            let mutation = QueuedMutation::DeleteDocument(id);
            self.spawn_mutation(
                mutation,
                move |client| client.delete_document(&id_call),
                move |res| ApiEvent::DocumentDeleted(id_event, res),
            );
        }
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
        self.doc_webview_dirty = true;
        self.sync_doc_overlay();
    }

    pub fn mark_doc_webview_dirty(&mut self) {
        self.doc_webview_dirty = true;
    }

    /// Returns the rendered HTML that should be loaded into the native `WKWebView`, if the
    /// selected HTML/MHTML document content is ready and a reload is pending.
    pub fn take_pending_webview_html(&mut self) -> Option<String> {
        if !self.doc_webview_dirty {
            return None;
        }
        let doc_id = self.selected_doc_id.clone()?;
        if self.doc_html_loading || self.doc_html_loaded_id.as_deref() != Some(doc_id.as_str()) {
            return None;
        }
        let raw = self.doc_raw_html.clone()?;
        let Some(doc) = self.documents.iter().find(|d| d.id == doc_id).cloned() else {
            return None;
        };
        if !crate::mhtml::is_html_document_format(&doc.format) {
            self.doc_webview_dirty = false;
            return None;
        }
        self.doc_webview_dirty = false;
        match crate::mhtml::render_document_html(&raw, &doc.format, self.doc_allow_scripts) {
            Ok(html) => Some(html),
            Err(err) => {
                self.error = Some(err);
                None
            }
        }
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
        self.flush_outbox();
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
                key: "pal-inbox".into(),
                label: "Go to Inbox".into(),
                detail: format!("{} unread", self.unread_inbox_count()),
                action: PaletteAction::SwitchView(View::Inbox),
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
                if v == View::Inbox {
                    self.quick_jump_open = false;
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
        {
            let mutation = QueuedMutation::UpdateIssue {
                id: id.clone(),
                input: input.clone(),
            };
            self.spawn_mutation(
                mutation,
                move |client| client.update_issue(&id, &input),
                |res| ApiEvent::IssueUpdated(res),
            );
        }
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
        {
            let mutation = QueuedMutation::UpdateIssue {
                id: id.clone(),
                input: input.clone(),
            };
            self.spawn_mutation(
                mutation,
                move |client| client.update_issue(&id, &input),
                |res| ApiEvent::IssueUpdated(res),
            );
        }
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
        {
            let issue_call = issue_id.clone();
            let issue_event = issue_id.clone();
            let mutation = QueuedMutation::AddComment {
                issue_id: issue_id.clone(),
                body_md: body.clone(),
            };
            self.spawn_mutation(
                mutation,
                move |client| client.add_comment(&issue_call, &body),
                move |res| ApiEvent::CommentAdded(issue_event, res),
            );
        }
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
            parent_id: None,
            cycle_id: None,
        };
        self.new_issue_open = false;
        self.sync_doc_overlay();
        #[cfg(not(target_arch = "wasm32"))]
        {
            let mutation = QueuedMutation::CreateIssue(input.clone());
            self.spawn_mutation(
                mutation,
                move |client| client.create_issue(&input),
                |res| ApiEvent::IssueCreated(res),
            );
        }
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
        self.doc_raw_html = None;
        self.doc_html_loading = false;
        self.doc_html_loaded_id = None;
        self.doc_webview_dirty = false;
        #[cfg(not(target_arch = "wasm32"))]
        {
            let is_html = self.documents.iter().any(|doc| {
                doc.id == id && crate::mhtml::is_html_document_format(&doc.format)
            });
            if is_html {
                self.doc_html_loading = true;
                let id_call = id.clone();
                let id_event = id;
                self.spawn(move |client| {
                    let res = client.get_document_content(&id_call);
                    ApiEvent::DocumentContentLoaded(id_event, res)
                });
            }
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
            let images: Vec<PathBuf> = paths
                .iter()
                .filter(|p| {
                    p.file_name()
                        .and_then(|n| n.to_str())
                        .map(crate::models::is_image_filename)
                        .unwrap_or(false)
                })
                .cloned()
                .collect();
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
            if images.is_empty() && supported.is_empty() {
                self.error = Some(
                    "Drop images (.png, .jpg, .webp, .gif, .avif) or .html/.mhtml/.md files to upload."
                        .to_owned(),
                );
                return;
            }
            for path in images {
                self.attach_image_file(path);
            }
            if supported.is_empty() {
                return;
            }
            let Some(project_id) = self
                .active_project_id
                .clone()
                .or_else(|| self.projects.first().map(|p| p.id.clone()))
            else {
                self.error = Some("Create or sync a project before uploading documents.".to_owned());
                return;
            };
            self.uploading_doc = true;
            self.status_message = Some(format!("Uploading {} file(s)…", supported.len()));
            for path in supported {
                let pid = project_id.clone();
                self.spawn(move |client| ApiEvent::DocumentUploaded(client.upload_document(&pid, &path)));
            }
        }
    }

    #[cfg(not(target_arch = "wasm32"))]
    pub fn attach_image_file(&mut self, path: PathBuf) {
        let Some(filename) = path
            .file_name()
            .and_then(|n| n.to_str())
            .map(str::to_owned)
        else {
            self.error = Some("Invalid image path.".to_owned());
            return;
        };
        self.error = None;
        self.status_message = Some(format!("Uploading {filename}…"));
        self.spawn(move |client| ApiEvent::AttachmentUploaded(client.upload_attachment(&path)));
    }

    fn insert_attachment_markdown(&mut self, att: &AttachmentUploadResponse) {
        let snippet = format!("\n![{}](/api/attachments/{})\n", att.filename, att.id);
        if self.new_issue_open {
            self.new_issue_body.text.push_str(&snippet);
        } else if self.selected_doc_id.is_some()
            && (self.view == View::Documents || self.doc_mode == DocMode::Edit)
        {
            self.doc_body_edit.text.push_str(&snippet);
        } else if self.selected_issue_id.is_some() {
            self.comment_draft.text.push_str(&snippet);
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
                    self.cycles.clear();
                    self.relations.clear();
                    self.inbox.clear();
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
                    #[cfg(not(target_arch = "wasm32"))]
                    if connected {
                        self.flush_outbox();
                    }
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
                    self.cycles = sync.cycles;
                    self.relations = sync.relations;
                    self.inbox = sync.inbox;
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
                ApiEvent::AttachmentUploaded(Ok(att)) => {
                    self.insert_attachment_markdown(&att);
                    self.status_message = Some("Image uploaded".to_owned());
                }
                ApiEvent::AttachmentUploaded(Err(err)) => {
                    self.error = Some(err);
                }
                ApiEvent::CycleCreated(Ok(cycle)) => {
                    self.status_message = Some(format!("Created cycle {}", cycle.name));
                    if let Some(slot) = self.cycles.iter_mut().find(|c| c.id == cycle.id) {
                        *slot = cycle;
                    } else {
                        self.cycles.push(cycle);
                    }
                }
                ApiEvent::CycleCreated(Err(err)) => {
                    self.error = Some(err);
                }
                ApiEvent::CycleRolledOver(Ok(cycle)) => {
                    self.status_message =
                        Some(format!("Rolled over unfinished issues into {}", cycle.name));
                    if let Some(slot) = self.cycles.iter_mut().find(|c| c.id == cycle.id) {
                        *slot = cycle;
                    } else {
                        self.cycles.push(cycle);
                    }
                    self.start_sync();
                }
                ApiEvent::CycleRolledOver(Err(err)) => {
                    self.error = Some(err);
                }
                ApiEvent::DocumentContentLoaded(id, Ok(raw)) => {
                    if self.selected_doc_id.as_deref() == Some(id.as_str()) {
                        self.doc_raw_html = Some(raw);
                        self.doc_html_loading = false;
                        self.doc_html_loaded_id = Some(id);
                        self.doc_webview_dirty = true;
                    }
                }
                ApiEvent::DocumentContentLoaded(id, Err(err)) => {
                    if self.selected_doc_id.as_deref() == Some(id.as_str()) {
                        self.doc_html_loading = false;
                        self.doc_html_loaded_id = Some(id);
                        self.error = Some(err);
                    }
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
                ApiEvent::SearchLoaded(Ok(hits)) => {
                    self.searching = false;
                    self.search_results = hits;
                }
                ApiEvent::SearchLoaded(Err(_)) => {
                    self.searching = false;
                    self.search_results.clear();
                }
                ApiEvent::InboxRead(_, Ok(())) => {}
                ApiEvent::InboxRead(_, Err(err)) => {
                    self.error = Some(err);
                }
                ApiEvent::InboxAllRead(Ok(())) => {}
                ApiEvent::InboxAllRead(Err(err)) => {
                    self.error = Some(err);
                }
                ApiEvent::InboxDeleted(_, Ok(())) => {}
                ApiEvent::InboxDeleted(_, Err(err)) => {
                    self.error = Some(err);
                }
                ApiEvent::SubIssueCreated(Ok(issue)) => {
                    self.status_message = Some(format!("Created sub-issue {}", issue.identifier));
                    if let Some(slot) = self.issues.iter_mut().find(|i| i.id == issue.id) {
                        *slot = issue;
                    } else {
                        self.issues.insert(0, issue);
                    }
                }
                ApiEvent::SubIssueCreated(Err(err)) => {
                    self.error = Some(err);
                }
                #[cfg(not(target_arch = "wasm32"))]
                ApiEvent::OfflineQueued(mutation, _err) => {
                    self.outbox.push(mutation);
                    save_outbox(&self.outbox);
                    self.status_message =
                        Some(format!("Offline — {} change(s) queued", self.outbox.len()));
                }
                #[cfg(not(target_arch = "wasm32"))]
                ApiEvent::OutboxFlushed(flushed, remaining) => {
                    self.outbox_flushing = false;
                    self.outbox = remaining;
                    save_outbox(&self.outbox);
                    if flushed > 0 && self.outbox.is_empty() {
                        self.status_message = Some(format!("Flushed {flushed} queued change(s)"));
                    } else if flushed > 0 {
                        self.status_message = Some(format!(
                            "Flushed {flushed} queued change(s) — {} remaining",
                            self.outbox.len()
                        ));
                    } else if !self.outbox.is_empty() {
                        self.status_message =
                            Some(format!("Offline — {} change(s) queued", self.outbox.len()));
                    }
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

    pub fn unread_inbox_count(&self) -> usize {
        self.inbox.iter().filter(|item| item.read_at.is_none()).count()
    }

    pub fn mark_inbox_read(&mut self, id: impl AsRef<str>) {
        let id = id.as_ref().to_owned();
        if let Some(item) = self.inbox.iter_mut().find(|item| item.id == id)
            && item.read_at.is_none()
        {
            item.read_at = Some("now".to_owned());
        }
        if !self.has_credentials() {
            return;
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let id = id.clone();
            self.spawn(move |client| {
                let res = client.mark_inbox_read(&id);
                ApiEvent::InboxRead(id, res)
            });
        }
        #[cfg(target_arch = "wasm32")]
        {
            let client = self.web_client();
            let id = id.clone();
            self.spawn_web(async move {
                let res = client.mark_inbox_read(&id).await;
                ApiEvent::InboxRead(id, res)
            });
        }
    }

    pub fn mark_all_inbox_read(&mut self) {
        for item in &mut self.inbox {
            if item.read_at.is_none() {
                item.read_at = Some("now".to_owned());
            }
        }
        if !self.has_credentials() {
            return;
        }
        #[cfg(not(target_arch = "wasm32"))]
        self.spawn(|client| ApiEvent::InboxAllRead(client.mark_all_inbox_read()));
        #[cfg(target_arch = "wasm32")]
        {
            let client = self.web_client();
            self.spawn_web(async move { ApiEvent::InboxAllRead(client.mark_all_inbox_read().await) });
        }
    }

    pub fn dismiss_inbox_item(&mut self, id: impl AsRef<str>) {
        let id = id.as_ref().to_owned();
        self.inbox.retain(|item| item.id != id);
        if !self.has_credentials() {
            return;
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let id = id.clone();
            self.spawn(move |client| {
                let res = client.delete_inbox_item(&id);
                ApiEvent::InboxDeleted(id, res)
            });
        }
        #[cfg(target_arch = "wasm32")]
        {
            let client = self.web_client();
            let id = id.clone();
            self.spawn_web(async move {
                let res = client.delete_inbox_item(&id).await;
                ApiEvent::InboxDeleted(id, res)
            });
        }
    }

    pub fn open_inbox_item(&mut self, item: &InboxItem) {
        let id = item.id.clone();
        let entity_type = item.entity_type.to_ascii_lowercase();
        let entity_id = item.entity_id.clone();
        self.mark_inbox_read(id);
        match entity_type.as_str() {
            "issue" => {
                self.set_view(View::Issues);
                self.open_issue(entity_id);
            }
            "document" | "doc" => {
                self.set_view(View::Documents);
                self.open_document(entity_id);
            }
            "pull_request" | "pullrequest" | "pr" => {
                self.set_view(View::Prs);
                self.open_pr(entity_id);
            }
            _ => {}
        }
    }

    pub fn cycle_name(&self, id: &str) -> Option<String> {
        self.cycles
            .iter()
            .find(|cycle| cycle.id == id)
            .map(|cycle| cycle.name.clone())
    }

    pub fn cycles_for_active_project(&self) -> Vec<&Cycle> {
        let mut cycles: Vec<&Cycle> = self
            .cycles
            .iter()
            .filter(|cycle| match &self.active_project_id {
                Some(pid) => &cycle.project_id == pid,
                None => true,
            })
            .collect();
        cycles.sort_by_key(|cycle| cycle.number);
        cycles
    }

    pub fn cycle_issue_counts(&self, cycle_id: &str) -> (usize, usize) {
        let mut total = 0usize;
        let mut done = 0usize;
        for issue in &self.issues {
            if issue.cycle_id.as_deref() == Some(cycle_id) {
                total += 1;
                if issue.status == "done" {
                    done += 1;
                }
            }
        }
        (done, total)
    }

    pub fn create_cycle_from_form(&mut self) {
        let name = self.new_cycle_name.text.trim().to_owned();
        let starts_at = self.new_cycle_start.text.trim().to_owned();
        let ends_at = self.new_cycle_end.text.trim().to_owned();
        if name.is_empty() {
            self.error = Some("Cycle name is required.".to_owned());
            return;
        }
        if starts_at.is_empty() || ends_at.is_empty() {
            self.error = Some("Cycle start and end dates are required.".to_owned());
            return;
        }
        let Some(project_id) = self
            .active_project_id
            .clone()
            .or_else(|| self.projects.first().map(|p| p.id.clone()))
        else {
            self.error = Some("Create or sync a project first.".to_owned());
            return;
        };
        let input = CreateCycleInput {
            project_id,
            name,
            starts_at,
            ends_at,
        };
        self.new_cycle_name = TextEdit::new("");
        self.new_cycle_start = TextEdit::new("");
        self.new_cycle_end = TextEdit::new("");
        self.error = None;
        self.status_message = Some("Creating cycle…".to_owned());
        #[cfg(not(target_arch = "wasm32"))]
        self.spawn(move |client| ApiEvent::CycleCreated(client.create_cycle(&input)));
        #[cfg(target_arch = "wasm32")]
        {
            let client = self.web_client();
            self.spawn_web(async move { ApiEvent::CycleCreated(client.create_cycle(&input).await) });
        }
    }

    pub fn rollover_cycle_by_id(&mut self, id: String) {
        self.error = None;
        self.status_message = Some("Rolling over unfinished issues…".to_owned());
        #[cfg(not(target_arch = "wasm32"))]
        self.spawn(move |client| ApiEvent::CycleRolledOver(client.rollover_cycle(&id)));
        #[cfg(target_arch = "wasm32")]
        {
            let client = self.web_client();
            self.spawn_web(async move {
                ApiEvent::CycleRolledOver(client.rollover_cycle(&id).await)
            });
        }
    }

    pub fn cycle_issue_cycle_by_id(&mut self, id: impl AsRef<str>) {
        let id = id.as_ref().to_owned();
        let Some(issue) = self.issues.iter().find(|issue| issue.id == id).cloned() else {
            return;
        };
        let mut cycles: Vec<Cycle> = self
            .cycles
            .iter()
            .filter(|cycle| cycle.project_id == issue.project_id)
            .cloned()
            .collect();
        cycles.sort_by_key(|cycle| cycle.number);
        if cycles.is_empty() {
            self.status_message = Some("No cycles in this project".to_owned());
            return;
        }
        let next_idx = match issue
            .cycle_id
            .as_deref()
            .and_then(|cid| cycles.iter().position(|cycle| cycle.id == cid))
        {
            Some(pos) => (pos + 1) % cycles.len(),
            None => 0,
        };
        let next_id = cycles[next_idx].id.clone();
        self.update_issue_cycle(id, Some(next_id));
    }

    pub fn update_issue_cycle(&mut self, id: String, cycle_id: Option<String>) {
        let rev = self.issues.iter().find(|issue| issue.id == id).map(|issue| issue.revision);
        if let Some(issue) = self.issues.iter_mut().find(|issue| issue.id == id) {
            issue.cycle_id = cycle_id.clone();
        }
        let input = UpdateIssueInput {
            cycle_id,
            revision: rev,
            ..Default::default()
        };
        #[cfg(not(target_arch = "wasm32"))]
        {
            let mutation = QueuedMutation::UpdateIssue {
                id: id.clone(),
                input: input.clone(),
            };
            self.spawn_mutation(
                mutation,
                move |client| client.update_issue(&id, &input),
                |res| ApiEvent::IssueUpdated(res),
            );
        }
        #[cfg(target_arch = "wasm32")]
        {
            let client = self.web_client();
            self.spawn_web(async move { ApiEvent::IssueUpdated(client.update_issue(&id, &input).await) });
        }
    }

    pub fn sub_issues(&self, parent_id: &str) -> Vec<&Issue> {
        self.issues
            .iter()
            .filter(|issue| issue.parent_id.as_deref() == Some(parent_id))
            .collect()
    }

    pub fn create_sub_issue(&mut self, parent_id: impl AsRef<str>, title: impl AsRef<str>) {
        let parent_id = parent_id.as_ref().to_owned();
        let title = title.as_ref().trim().to_owned();
        if title.is_empty() {
            self.error = Some("Sub-issue title is required.".to_owned());
            return;
        }
        let Some(parent) = self
            .issues
            .iter()
            .find(|issue| issue.id == parent_id)
            .cloned()
        else {
            self.error = Some("Parent issue not found.".to_owned());
            return;
        };
        let project_id = parent.project_id.clone();
        let number = self
            .issues
            .iter()
            .filter(|issue| issue.project_id == project_id)
            .map(|issue| issue.number)
            .max()
            .unwrap_or(0)
            + 1;
        let prefix = parent
            .identifier
            .split('-')
            .next()
            .unwrap_or("ISS")
            .to_owned();
        let identifier = format!("{prefix}-{number}");
        #[cfg(target_arch = "wasm32")]
        let _ = &identifier;
        let input = CreateIssueInput {
            project_id: project_id.clone(),
            title: title.clone(),
            body_md: String::new(),
            status: "todo".to_owned(),
            priority: "medium".to_owned(),
            parent_id: Some(parent_id.clone()),
            cycle_id: parent.cycle_id.clone(),
        };
        #[cfg(not(target_arch = "wasm32"))]
        {
            if self.has_credentials() {
                let mutation = QueuedMutation::CreateIssue(input.clone());
                self.spawn_mutation(
                    mutation,
                    move |client| client.create_issue(&input),
                    |res| ApiEvent::SubIssueCreated(res),
                );
            } else {
                let temp_id = format!("local-sub-{number}");
                self.issues.insert(
                    0,
                    Issue {
                        id: temp_id,
                        project_id,
                        number,
                        identifier: identifier.clone(),
                        title,
                        body_md: String::new(),
                        status: "todo".to_owned(),
                        priority: "medium".to_owned(),
                        labels: Vec::new(),
                        github_issue_number: None,
                        github_sync_enabled: false,
                        parent_id: Some(parent_id.clone()),
                        cycle_id: parent.cycle_id.clone(),
                        revision: 1,
                        created_at: "now".to_owned(),
                        updated_at: "now".to_owned(),
                    },
                );
                self.status_message = Some(format!("Created sub-issue {identifier}"));
            }
        }
        #[cfg(target_arch = "wasm32")]
        {
            let client = self.web_client();
            self.spawn_web(async move { ApiEvent::SubIssueCreated(client.create_issue(&input).await) });
        }
    }

    pub fn open_quick_jump(&mut self) {
        self.quick_jump_query = TextEdit::new("");
        self.quick_jump_query.focused = true;
        self.search_results.clear();
        self.searching = false;
        self.quick_jump_open = true;
    }

    pub fn close_quick_jump(&mut self) {
        self.quick_jump_open = false;
        self.quick_jump_query.focused = false;
        self.searching = false;
    }

    pub fn run_workspace_search(&mut self) {
        let query = self.quick_jump_query.text.trim().to_owned();
        if query.is_empty() || !self.has_credentials() {
            self.search_results.clear();
            self.searching = false;
            return;
        }
        self.searching = true;
        let project_id = self.active_project_id.clone();
        #[cfg(not(target_arch = "wasm32"))]
        self.spawn(move |client| {
            let res = client.search_workspace(&query, project_id.as_deref());
            ApiEvent::SearchLoaded(res)
        });
        #[cfg(target_arch = "wasm32")]
        {
            let client = self.web_client();
            self.spawn_web(async move {
                let res = client.search_workspace(&query, project_id.as_deref()).await;
                ApiEvent::SearchLoaded(res)
            });
        }
    }

    pub fn open_search_hit(&mut self, hit: &SearchHit) {
        let entity_type = hit.entity_type.to_ascii_lowercase();
        let entity_id = hit.entity_id.clone();
        self.close_quick_jump();
        match entity_type.as_str() {
            "issue" => {
                self.set_view(View::Issues);
                self.selected_issue_id = Some(entity_id.clone());
                self.open_issue(entity_id);
            }
            "document" | "doc" => {
                self.set_view(View::Documents);
                self.open_document(entity_id);
            }
            "pull_request" | "pullrequest" | "pr" => {
                self.set_view(View::Prs);
                self.open_pr(entity_id);
            }
            _ => {}
        }
    }

    pub fn apply_demo_scene(&mut self) {
        self.view = View::Issues;
        self.auth_state = AuthState::Authenticated("octocat".to_owned());
        self.error = None;
        self.syncing = false;
        self.ws_connected = true;
        self.quick_jump_open = false;
        self.quick_jump_query = TextEdit::new("");
        self.search_results.clear();
        self.searching = false;
        self.projects = vec![Project {
            id: "proj-1".into(),
            key: "TRI".into(),
            name: "Triathlon".into(),
            github_repo: Some("acme/triathlon".into()),
            github_installation_id: Some(12345),
            created_at: "2026-12-15T10:00:00Z".into(),
            updated_at: "2026-12-16T12:00:00Z".into(),
        }];
        self.cycles = vec![
            Cycle {
                id: "cyc-1".into(),
                project_id: "proj-1".into(),
                number: 1,
                name: "Sprint 24".into(),
                starts_at: "2026-12-08T09:00:00Z".into(),
                ends_at: "2026-12-22T09:00:00Z".into(),
                status: "active".into(),
                created_at: "2026-12-08T09:00:00Z".into(),
                updated_at: "2026-12-08T09:00:00Z".into(),
            },
            Cycle {
                id: "cyc-2".into(),
                project_id: "proj-1".into(),
                number: 2,
                name: "Sprint 25".into(),
                starts_at: "2026-12-22T09:00:00Z".into(),
                ends_at: "2027-01-05T09:00:00Z".into(),
                status: "upcoming".into(),
                created_at: "2026-12-15T09:00:00Z".into(),
                updated_at: "2026-12-15T09:00:00Z".into(),
            },
        ];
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
                parent_id: None,
                cycle_id: Some("cyc-1".into()),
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
                parent_id: None,
                cycle_id: Some("cyc-1".into()),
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
                parent_id: None,
                cycle_id: None,
                revision: 1,
                created_at: "2026-12-16T11:30:00Z".into(),
                updated_at: "2026-12-16T11:30:00Z".into(),
            },
            Issue {
                id: "iss-4".into(),
                project_id: "proj-1".into(),
                number: 4,
                identifier: "TRI-4".into(),
                title: "Persist offline write queue to outbox.json".into(),
                body_md: "Queue failed writes and replay them when the WebSocket reconnects.".into(),
                status: "done".into(),
                priority: "high".into(),
                labels: vec!["offline".into()],
                github_issue_number: None,
                github_sync_enabled: false,
                parent_id: Some("iss-1".into()),
                cycle_id: Some("cyc-1".into()),
                revision: 1,
                created_at: "2026-12-16T13:00:00Z".into(),
                updated_at: "2026-12-16T14:00:00Z".into(),
            },
            Issue {
                id: "iss-5".into(),
                project_id: "proj-1".into(),
                number: 5,
                identifier: "TRI-5".into(),
                title: "Group issues by status on iPhone".into(),
                body_md: "Use compact sticky-style headers with counts.".into(),
                status: "in_progress".into(),
                priority: "medium".into(),
                labels: vec!["ios".into()],
                github_issue_number: None,
                github_sync_enabled: false,
                parent_id: Some("iss-1".into()),
                cycle_id: Some("cyc-1".into()),
                revision: 1,
                created_at: "2026-12-16T15:00:00Z".into(),
                updated_at: "2026-12-16T16:00:00Z".into(),
            },
        ];
        self.relations = vec![
            IssueRelation {
                id: "rel-1".into(),
                source_issue_id: "iss-1".into(),
                target_issue_id: "iss-3".into(),
                kind: "blocks".into(),
                created_at: "2026-12-16T15:10:00Z".into(),
            },
            IssueRelation {
                id: "rel-2".into(),
                source_issue_id: "iss-2".into(),
                target_issue_id: "iss-5".into(),
                kind: "blocks".into(),
                created_at: "2026-12-16T15:20:00Z".into(),
            },
        ];
        self.inbox = vec![
            InboxItem {
                id: "inb-1".into(),
                project_id: "proj-1".into(),
                kind: "mention".into(),
                title: "TRI-1 · Unified Rune native workspace".into(),
                body: "octocat mentioned you in a comment".into(),
                entity_type: "issue".into(),
                entity_id: "iss-1".into(),
                read_at: None,
                created_at: "2026-12-16T16:30:00Z".into(),
            },
            InboxItem {
                id: "inb-2".into(),
                project_id: "proj-1".into(),
                kind: "review_requested".into(),
                title: "#18 feat(docs): R2 HTML/MHTML viewer".into(),
                body: "Review requested on pull request".into(),
                entity_type: "pr".into(),
                entity_id: "pr-1".into(),
                read_at: None,
                created_at: "2026-12-16T16:10:00Z".into(),
            },
            InboxItem {
                id: "inb-3".into(),
                project_id: "proj-1".into(),
                kind: "updated".into(),
                title: "Architecture updated".into(),
                body: "A linked document changed in R2".into(),
                entity_type: "document".into(),
                entity_id: "doc-1".into(),
                read_at: Some("2026-12-16T12:05:00Z".into()),
                created_at: "2026-12-16T12:00:00Z".into(),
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
        self.status_message = Some("5 issues · 2 docs · 1 PR".to_owned());
    }
}
