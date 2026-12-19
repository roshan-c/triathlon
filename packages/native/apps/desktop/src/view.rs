#![forbid(unsafe_code)]

use rune::{Color, Cx, El, ScrollSpec, Spring, TextStyle, Tx, col, el, icon, row, text};
use rune_kit::diff::{Annotation, DiffMode, DiffView, FoldRow};
use rune_kit::shell::{
    PaneMotion, Sidebar, SidebarRow, SidebarSection, SidebarToggle, SplitView, Toolbar,
};
use rune_kit::{
    Button, ButtonVariant, ControlSize, IconButton, IconButtonVariant, Kit, Markdown,
    SegmentedControl, TextArea, TextInput,
};
use triathlon_core::models::{
    Document, Issue, PRIORITIES, PullRequest, STATUSES, cycle_date_range, cycle_status_label,
    priority_label, status_label,
};
#[cfg(all(
    not(target_arch = "wasm32"),
    not(any(target_os = "ios", target_os = "macos"))
))]
use triathlon_core::models::format_bytes;
use triathlon_core::state::{AppState, DocMode, View};
#[cfg(target_arch = "wasm32")]
use triathlon_core::state::AuthState;
use triathlon_core::theme::{
    self, ICON_BACK, ICON_CHECK, ICON_DOCS, ICON_EXTERNAL, ICON_GLOBE, ICON_INBOX, ICON_ISSUES,
    ICON_PLUS, ICON_PRS, ICON_REFRESH, ICON_SETTINGS,
};

#[cfg(target_os = "macos")]
const MOD_KEY: &str = "⌘";
#[cfg(not(target_os = "macos"))]
const MOD_KEY: &str = "Ctrl+";

pub fn view(s: &AppState, cx: &mut Cx<AppState>) -> El {
    let k = theme::kit(s.dark_mode);
    #[cfg(target_arch = "wasm32")]
    match &s.auth_state {
        AuthState::Checking => return auth_checking_view(&k),
        AuthState::Unauthenticated => return auth_signin_view(s, &k),
        AuthState::Authenticated(_) => {}
    }

    let main_pane = match s.view {
        View::Issues => issues_view(s, &k),
        View::Inbox => inbox_view(s, &k),
        View::Documents => documents_view(s, &k),
        View::Prs => prs_view(s, &k),
        View::Cycles => cycles_view(s, &k),
        View::Settings => settings_view(s, &k),
    };

    let toolbar = build_toolbar(s, &k);
    let shell = SplitView::new(main_pane)
        .sidebar(&s.sidebar, |s: &mut AppState| &mut s.sidebar, sidebar_view(s, &k))
        .toolbar(toolbar)
        .titlebar_inset(cx.titlebar_inset())
        .frame_inset(8.0)
        .toolbar_in_panel()
        .sidebar_padding(14.0, 10.0)
        .sidebar_toggle(
            SidebarToggle::new()
                .size(ControlSize::Regular)
                .past_lights(14.0)
                .edge(14.0)
                .gap(4.0)
                .in_header(),
        )
        .pane_motion(
            PaneMotion::new()
                .spring(Spring::new(0.28, 0.0))
                .scale_with_width(480.0, 0.14, 0.28)
                .fade_tail(0.15),
        )
        .reduced_motion(cx.is_reduced_motion())
        .build(&k);

    let mut root = el()
        .w_full()
        .h_full()
        .on_drop_files(|s: &mut AppState, paths, _| s.upload_dropped_files(paths))
        .child(shell);

    if s.new_issue_open {
        root = root.child(new_issue_modal(s, &k));
    }
    if s.palette_open {
        root = root.child(command_palette_modal(s, &k));
    }
    if s.pr_inline_target.is_some() {
        root = root.child(pr_inline_comment_modal(s, &k));
    }

    root
}

fn sidebar_view(s: &AppState, k: &Kit) -> El {
    let issue_count = s.filtered_issues().len().to_string();
    let doc_count = s.filtered_documents().len().to_string();
    let pr_count = s.filtered_prs().len().to_string();
    let cycle_count = s.cycles_for_active_project().len().to_string();

    let mut sb = Sidebar::new()
        .label("Workspace")
        .inset(0.0)
        .header_gap(2.0)
        .header_padding(0.0, 12.0)
        .row_gap(2.0)
        .header(
            SidebarRow::new("New Issue")
                .icon(&ICON_PLUS)
                .detail(format!("{MOD_KEY}N"))
                .height(30.0)
                .on_select(|s: &mut AppState, _| s.open_new_issue())
                .build(k)
                .key("sb-new-issue"),
        )
        .header(
            SidebarRow::new("Issues")
                .icon(&ICON_ISSUES)
                .detail(issue_count)
                .height(30.0)
                .selected(s.view == View::Issues)
                .on_select(|s: &mut AppState, _| {
                    s.selected_issue_id = None;
                    s.set_view(View::Issues);
                })
                .build(k)
                .key("sb-issues"),
        )
        .header(
            SidebarRow::new("Inbox")
                .icon(&ICON_INBOX)
                .detail(s.unread_inbox_count().to_string())
                .height(30.0)
                .selected(s.view == View::Inbox)
                .on_select(|s: &mut AppState, _| s.set_view(View::Inbox))
                .build(k)
                .key("sb-inbox"),
        )
        .header(
            SidebarRow::new("Documents")
                .icon(&ICON_DOCS)
                .detail(doc_count)
                .height(30.0)
                .selected(s.view == View::Documents)
                .on_select(|s: &mut AppState, _| s.set_view(View::Documents))
                .build(k)
                .key("sb-docs"),
        )
        .header(
            SidebarRow::new("Pull Requests")
                .icon(&ICON_PRS)
                .detail(pr_count)
                .height(30.0)
                .selected(s.view == View::Prs)
                .on_select(|s: &mut AppState, _| {
                    s.selected_pr_id = None;
                    s.set_view(View::Prs);
                })
                .build(k)
                .key("sb-prs"),
        )
        .header(
            SidebarRow::new("Cycles")
                .icon(&ICON_REFRESH)
                .detail(cycle_count)
                .height(30.0)
                .selected(s.view == View::Cycles)
                .on_select(|s: &mut AppState, _| s.set_view(View::Cycles))
                .build(k)
                .key("sb-cycles"),
        )
        .footer(
            SidebarRow::new("Settings")
                .icon(&ICON_SETTINGS)
                .detail(format!("{MOD_KEY},"))
                .height(30.0)
                .selected(s.view == View::Settings)
                .on_select(|s: &mut AppState, _| s.set_view(View::Settings))
                .build(k)
                .key("sb-settings"),
        );

    let mut proj_section = SidebarSection::new("Projects").row(
        SidebarRow::new("All Projects")
            .height(28.0)
            .selected(s.active_project_id.is_none())
            .on_select(|s: &mut AppState, _| {
                s.active_project_id = None;
                s.selected_issue_id = None;
                s.selected_doc_id = None;
                s.selected_pr_id = None;
                s.focused_issue_idx = 0;
                s.sync_doc_overlay();
            })
            .build(k)
            .key("proj-all"),
    );

    for project in &s.projects {
        let pid = project.id.clone();
        let selected = s.active_project_id.as_deref() == Some(project.id.as_str());
        proj_section = proj_section.row(
            SidebarRow::new(project.name.clone())
                .detail(project.key.clone())
                .height(28.0)
                .selected(selected)
                .on_select(move |s: &mut AppState, _| {
                    s.active_project_id = Some(pid.clone());
                    s.selected_issue_id = None;
                    s.selected_doc_id = None;
                    s.selected_pr_id = None;
                    s.focused_issue_idx = 0;
                    s.sync_doc_overlay();
                })
                .build(k)
                .key(format!("proj-{}", project.id)),
        );
    }

    sb = sb.child(proj_section.build(k));
    sb.build(k)
}

fn build_toolbar(s: &AppState, k: &Kit) -> Toolbar {
    let title = match s.view {
        View::Issues => {
            if let Some(id) = &s.selected_issue_id {
                s.issues
                    .iter()
                    .find(|i| &i.id == id)
                    .map(|i| format!("{} · {}", i.identifier, i.title))
                    .unwrap_or_else(|| "Issue".to_owned())
            } else {
                "Issues".to_owned()
            }
        }
        View::Inbox => "Inbox".to_owned(),
        View::Documents => {
            if let Some(id) = &s.selected_doc_id {
                s.documents
                    .iter()
                    .find(|d| &d.id == id)
                    .map(|d| d.title.clone())
                    .unwrap_or_else(|| "Documents".to_owned())
            } else {
                "Documents".to_owned()
            }
        }
        View::Prs => {
            if let Some(id) = &s.selected_pr_id {
                s.pull_requests
                    .iter()
                    .find(|p| &p.id == id)
                    .map(|p| format!("#{} · {}", p.github_number, p.title))
                    .unwrap_or_else(|| "Pull Request".to_owned())
            } else {
                "Pull Requests".to_owned()
            }
        }
        View::Settings => "Settings".to_owned(),
        View::Cycles => "Cycles".to_owned(),
    };

    let live_dot = el()
        .size(7.0, 7.0)
        .radius(4.0)
        .fill(if s.ws_connected {
            theme::status_color("done")
        } else {
            k.c.border_strong
        });

    let cmd_k_btn = el()
        .key("tb-cmdk")
        .px(8.0)
        .py(4.0)
        .radius(6.0)
        .fill(k.c.layer_01)
        .border(1.0, k.c.border_weak)
        .on_press(|s: &mut AppState| s.open_palette())
        .child(text(format!("{MOD_KEY}K")).font(k.ty.small.mono()).color(k.c.text_faint));

    let refresh_btn = IconButton::new(&ICON_REFRESH)
        .variant(IconButtonVariant::GhostMuted)
        .help(if s.syncing { "Syncing…" } else { "Sync" })
        .on_press(|s: &mut AppState| s.start_sync())
        .build(k)
        .key("tb-refresh");

    let mut trailing = row().gap(6.0).items_center().child(live_dot);

    if s.view == View::Issues && s.selected_issue_id.is_some() {
        trailing = trailing
            .child(
                Button::new("Delete")
                    .variant(ButtonVariant::Ghost)
                    .control_size(ControlSize::Small)
                    .on_press(|s: &mut AppState| s.delete_selected_issue())
                    .build(k)
                    .key("tb-issue-delete"),
            )
            .child(
                Button::new("Back")
                    .variant(ButtonVariant::Ghost)
                    .control_size(ControlSize::Small)
                    .icon(&ICON_BACK)
                    .on_press(|s: &mut AppState| s.selected_issue_id = None)
                    .build(k)
                    .key("tb-issue-back"),
            );
    } else if s.view == View::Prs && s.selected_pr_id.is_some() {
        let split = s.pr_diff.mode() == DiffMode::Split;
        let diff_toggle = SegmentedControl::new(&["Unified", "Split"], Some(split as usize))
            .width(Some(132.0))
            .on_pick(|s: &mut AppState, i, tx: &mut Tx| {
                tx.motion(rune::tok::motion::SNAPPY);
                s.pr_diff
                    .set_mode(if i == 1 { DiffMode::Split } else { DiffMode::Unified });
            })
            .build(k);
        trailing = trailing
            .child(diff_toggle)
            .child(
                Button::new("Approve")
                    .variant(ButtonVariant::Contrast)
                    .control_size(ControlSize::Small)
                    .icon(&ICON_CHECK)
                    .on_press(|s: &mut AppState| s.submit_pr_verdict("APPROVE"))
                    .build(k)
                    .key("tb-pr-approve"),
            )
            .child(
                Button::new("Squash")
                    .variant(ButtonVariant::Neutral)
                    .control_size(ControlSize::Small)
                    .on_press(|s: &mut AppState| s.merge_selected_pr("squash"))
                    .build(k)
                    .key("tb-pr-merge"),
            )
            .child(
                Button::new("Back")
                    .variant(ButtonVariant::Ghost)
                    .control_size(ControlSize::Small)
                    .icon(&ICON_BACK)
                    .on_press(|s: &mut AppState| s.selected_pr_id = None)
                    .build(k)
                    .key("tb-pr-back"),
            );
    } else if s.view == View::Documents
        && let Some(doc) = s
            .selected_doc_id
            .as_ref()
            .and_then(|id| s.documents.iter().find(|d| &d.id == id))
    {
        if doc.format == "markdown" {
            let is_edit = s.doc_mode == DocMode::Edit;
            let mode_toggle = SegmentedControl::new(&["Preview", "Edit"], Some(is_edit as usize))
                .width(Some(132.0))
                .on_pick(|s: &mut AppState, i, _| {
                    s.doc_mode = if i == 1 { DocMode::Edit } else { DocMode::Preview };
                })
                .build(k);
            trailing = trailing.child(mode_toggle);
            if is_edit {
                trailing = trailing.child(
                    Button::new("Save")
                        .variant(ButtonVariant::Contrast)
                        .control_size(ControlSize::Small)
                        .on_press(|s: &mut AppState| s.save_document())
                        .build(k)
                        .key("tb-doc-save"),
                );
            }
            trailing = trailing.child(
                Button::new("Delete")
                    .variant(ButtonVariant::Ghost)
                    .control_size(ControlSize::Small)
                    .on_press(|s: &mut AppState| s.delete_selected_document())
                    .build(k)
                    .key("tb-doc-delete"),
            );
        } else {
            let doc_id = doc.id.clone();
            trailing = trailing
                .child(
                    Button::new(if s.doc_allow_scripts { "Scripts: Sandbox" } else { "Scripts: Off" })
                        .variant(ButtonVariant::Ghost)
                        .control_size(ControlSize::Small)
                        .on_press(|s: &mut AppState| s.toggle_doc_scripts())
                        .build(k)
                        .key("tb-doc-scripts"),
                )
                .child(
                    Button::new(if cfg!(any(target_os = "ios", target_os = "macos")) {
                        "Browser"
                    } else {
                        "Open"
                    })
                        .variant(ButtonVariant::Neutral)
                        .control_size(ControlSize::Small)
                        .icon(&ICON_EXTERNAL)
                        .on_press(move |s: &mut AppState| {
                            s.queue_open_path(&format!("/api/documents/{doc_id}/content"));
                        })
                        .build(k)
                        .key("tb-doc-open"),
                )
                .child(
                    Button::new("Delete")
                        .variant(ButtonVariant::Ghost)
                        .control_size(ControlSize::Small)
                        .on_press(|s: &mut AppState| s.delete_selected_document())
                        .build(k)
                        .key("tb-doc-delete-rich"),
                );
        }
    }

    trailing = trailing.child(cmd_k_btn).child(refresh_btn);
    Toolbar::new().title(title).trailing(trailing)
}

fn error_banner(s: &AppState, k: &Kit) -> Option<El> {
    let err = s.error.as_ref()?;
    Some(
        row()
            .w_full()
            .px(16.0)
            .py(8.0)
            .items_center()
            .justify_between()
            .fill(Color::srgba_u8(230, 64, 64, 36))
            .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
            .child(text(err.clone()).font(k.ty.small).color(k.c.text_base).wrap())
            .child(
                Button::new("Dismiss")
                    .variant(ButtonVariant::Ghost)
                    .control_size(ControlSize::Small)
                    .on_press(|s: &mut AppState| s.error = None)
                    .build(k),
            ),
    )
}

fn inbox_view(s: &AppState, k: &Kit) -> El {
    let mut root = col().w_full().h_full().fill(k.c.bg_base);
    if let Some(banner) = error_banner(s, k) {
        root = root.child(banner);
    }

    let unread = s.unread_inbox_count();
    let header = row()
        .w_full()
        .px(16.0)
        .py(8.0)
        .gap(8.0)
        .items_center()
        .justify_between()
        .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
        .child(
            col()
                .gap(2.0)
                .child(text("Notifications").font(k.ty.ui_medium).color(k.c.text_base))
                .child(
                    text(format!("{unread} unread"))
                        .font(k.ty.small)
                        .color(k.c.text_faint),
                ),
        )
        .child(
            Button::new("Mark all read")
                .variant(ButtonVariant::Neutral)
                .control_size(ControlSize::Small)
                .on_press(|s: &mut AppState| s.mark_all_inbox_read())
                .build(k)
                .key("inbox-mark-all"),
        );

    let mut list = col()
        .key("inbox-list")
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .min_w(0.0)
        .shrink()
        .scroll(ScrollSpec { stick_bottom: false });

    if s.inbox.is_empty() {
        list = list.child(
            col()
                .key("inbox-empty")
                .w_full()
                .py(64.0)
                .center()
                .gap(6.0)
                .child(text("Inbox zero").font(k.ty.ui_medium).color(k.c.text_muted))
                .child(
                    text("Mentions, review requests, and updates appear here.")
                        .font(k.ty.small)
                        .color(k.c.text_faint),
                ),
        );
    } else {
        for item in &s.inbox {
            let read = item.read_at.is_some();
            let item_open = item.clone();
            let id_read = item.id.clone();
            let id_dismiss = item.id.clone();
            let kind_label = match item.kind.as_str() {
                "review_requested" => "REVIEW".to_owned(),
                other => other.replace('_', " ").to_uppercase(),
            };
            let mut entry = row()
                .key(format!("inbox-{}", item.id))
                .w_full()
                .min_w(0.0)
                .min_h(58.0)
                .px(16.0)
                .py(8.0)
                .gap(10.0)
                .items_center()
                .fill(if read { k.c.bg_base } else { k.c.layer_01 })
                .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
                .on_press(move |s: &mut AppState| s.open_inbox_item(&item_open));
            if !read {
                entry = entry.child(
                    el().key(format!("inbox-dot-{}", item.id))
                        .size(7.0, 7.0)
                        .radius(4.0)
                        .fill(theme::status_color("in_review")),
                );
            }
            entry = entry
                .child(
                    col()
                        .grow(1.0)
                        .min_w(0.0)
                        .gap(2.0)
                        .child(
                            text(format!("{kind_label} · {}", item.entity_type.to_uppercase()))
                                .font(k.ty.small.mono())
                                .color(k.c.text_faint),
                        )
                        .child(
                            text(item.title.clone())
                                .font(if read { k.ty.ui } else { k.ty.ui_medium })
                                .color(k.c.text_base)
                                .wrap(),
                        )
                        .child(
                            text(item.body.clone())
                                .font(k.ty.small)
                                .color(k.c.text_muted)
                                .wrap(),
                        ),
                )
                .child(
                    Button::new("Read")
                        .variant(ButtonVariant::Ghost)
                        .control_size(ControlSize::Small)
                        .on_press(move |s: &mut AppState| s.mark_inbox_read(id_read.clone()))
                        .build(k)
                        .key(format!("inbox-read-{}", item.id)),
                )
                .child(
                    Button::new("Dismiss")
                        .variant(ButtonVariant::Ghost)
                        .control_size(ControlSize::Small)
                        .on_press(move |s: &mut AppState| s.dismiss_inbox_item(id_dismiss.clone()))
                        .build(k)
                        .key(format!("inbox-dismiss-{}", item.id)),
                );
            list = list.child(entry);
        }
    }

    root.child(header).child(list)
}

fn issues_view(s: &AppState, k: &Kit) -> El {
    let mut root = col().w_full().h_full().fill(k.c.bg_base);
    if let Some(banner) = error_banner(s, k) {
        root = root.child(banner);
    }

    if let Some(selected_id) = &s.selected_issue_id
        && let Some(issue) = s.issues.iter().find(|i| &i.id == selected_id)
    {
        return root.child(issue_detail_view(s, issue, k));
    }

    let filters = row()
        .w_full()
        .px(16.0)
        .py(8.0)
        .gap(6.0)
        .items_center()
        .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
        .child(filter_pill("All", None, s.status_filter.is_none(), k))
        .child(filter_pill(
            "In Progress",
            Some("in_progress"),
            s.status_filter.as_deref() == Some("in_progress"),
            k,
        ))
        .child(filter_pill(
            "Todo",
            Some("todo"),
            s.status_filter.as_deref() == Some("todo"),
            k,
        ))
        .child(filter_pill(
            "Backlog",
            Some("backlog"),
            s.status_filter.as_deref() == Some("backlog"),
            k,
        ))
        .child(filter_pill(
            "Review",
            Some("in_review"),
            s.status_filter.as_deref() == Some("in_review"),
            k,
        ))
        .child(filter_pill(
            "Done",
            Some("done"),
            s.status_filter.as_deref() == Some("done"),
            k,
        ))
        .child(row().grow(1.0))
        .child(
            TextInput::new(&s.search)
                .placeholder("Filter…")
                .width(Some(170.0))
                .on_edit(|s: &mut AppState| &mut s.search)
                .build(k)
                .key("issue-search"),
        );

    let issues = s.filtered_issues();
    let mut list = col()
        .key("issues-list")
        .w_full()
        .grow(1.0)
        .shrink()
        .scroll(ScrollSpec { stick_bottom: false });

    if issues.is_empty() {
        list = list.child(
            col()
                .w_full()
                .py(64.0)
                .items_center()
                .gap(8.0)
                .child(text("No issues").font(k.ty.ui_medium).color(k.c.text_muted))
                .child(
                    Button::new("New Issue")
                        .variant(ButtonVariant::Neutral)
                        .control_size(ControlSize::Small)
                        .icon(&ICON_PLUS)
                        .on_press(|s: &mut AppState| s.open_new_issue())
                        .build(k),
                ),
        );
    } else if s.status_filter.is_none() && s.search.text.trim().is_empty() {
        let focused_id = issues.get(s.focused_issue_idx).map(|i| i.id.as_str());
        let group_order = ["in_progress", "in_review", "todo", "backlog", "done", "canceled"];
        for st in group_order {
            let group: Vec<&Issue> = issues.iter().copied().filter(|i| i.status == st).collect();
            if group.is_empty() {
                continue;
            }
            list = list.child(
                row()
                    .key(format!("grp-{st}"))
                    .w_full()
                    .h(28.0)
                    .px(16.0)
                    .gap(8.0)
                    .items_center()
                    .fill(k.c.layer_01)
                    .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
                    .child(el().size(6.0, 6.0).radius(3.0).fill(theme::status_color(st)))
                    .child(text(status_label(st).to_owned()).font(k.ty.small_medium).color(k.c.text_muted))
                    .child(text(group.len().to_string()).font(k.ty.small.mono()).color(k.c.text_faint)),
            );
            for issue in group {
                let is_focused = focused_id == Some(issue.id.as_str());
                list = list.child(issue_row(issue, is_focused, k));
            }
        }
    } else {
        for (idx, issue) in issues.iter().enumerate() {
            list = list.child(issue_row(issue, idx == s.focused_issue_idx, k));
        }
    }

    root.child(filters).child(list)
}

fn filter_pill(label: &str, value: Option<&'static str>, active: bool, k: &Kit) -> El {
    let bg = if active { k.c.layer_02 } else { Color::TRANSPARENT };
    let fg = if active { k.c.text_base } else { k.c.text_muted };
    el().key(format!("flt-{label}"))
        .px(9.0)
        .py(4.0)
        .radius(6.0)
        .fill(bg)
        .border(1.0, if active { k.c.border_base } else { Color::TRANSPARENT })
        .on_press(move |s: &mut AppState| {
            s.status_filter = value.map(str::to_owned);
            s.focused_issue_idx = 0;
        })
        .child(text(label.to_owned()).font(k.ty.small_medium).color(fg))
}

fn issue_row(issue: &Issue, focused: bool, k: &Kit) -> El {
    let id = issue.id.clone();
    let mut r = row()
        .key(format!("iss-{}", issue.id))
        .w_full()
        .h(38.0)
        .px(16.0)
        .gap(10.0)
        .items_center()
        .fill(if focused { k.c.layer_01 } else { Color::TRANSPARENT })
        .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
        .on_press(move |s: &mut AppState| s.open_issue(id.clone()))
        .child(el().size(7.0, 7.0).radius(4.0).fill(theme::status_color(&issue.status)))
        .child(text(issue.identifier.clone()).font(k.ty.small.mono()).color(k.c.text_faint))
        .child(text(issue.title.clone()).font(k.ty.ui).color(k.c.text_base).grow(1.0));

    for label in issue.labels.iter().take(2) {
        r = r.child(
            el().px(6.0)
                .py(2.0)
                .radius(999.0)
                .fill(k.c.layer_01)
                .border(1.0, k.c.border_weak)
                .child(text(label.clone()).font(k.ty.small).color(k.c.text_muted)),
        );
    }

    if issue.priority != "none" {
        r = r.child(
            row()
                .gap(4.0)
                .items_center()
                .child(el().size(6.0, 6.0).radius(3.0).fill(theme::priority_color(&issue.priority)))
                .child(
                    text(priority_label(&issue.priority).to_owned())
                        .font(k.ty.small)
                        .color(k.c.text_faint),
                ),
        );
    }

    r
}

fn issue_detail_view(s: &AppState, issue: &Issue, k: &Kit) -> El {
    let mut status_bar = row().gap(4.0).items_center();
    for st in STATUSES {
        let id = issue.id.clone();
        let active = issue.status == st;
        status_bar = status_bar.child(
            el().key(format!("st-{st}"))
                .px(8.0)
                .py(4.0)
                .radius(6.0)
                .fill(if active { k.c.layer_02 } else { Color::TRANSPARENT })
                .border(1.0, if active { k.c.border_base } else { k.c.border_weak })
                .on_press(move |s: &mut AppState| s.update_issue_status(id.clone(), st.to_owned()))
                .child(
                    row()
                        .gap(5.0)
                        .items_center()
                        .child(el().size(6.0, 6.0).radius(3.0).fill(theme::status_color(st)))
                        .child(
                            text(status_label(st).to_owned())
                                .font(k.ty.small)
                                .color(if active { k.c.text_base } else { k.c.text_muted }),
                        ),
                ),
        );
    }

    let mut prio_bar = row().gap(4.0).items_center();
    for pr in PRIORITIES {
        let id = issue.id.clone();
        let active = issue.priority == pr;
        prio_bar = prio_bar.child(
            el().key(format!("pr-{pr}"))
                .px(7.0)
                .py(3.0)
                .radius(6.0)
                .fill(if active { k.c.layer_02 } else { Color::TRANSPARENT })
                .border(1.0, if active { k.c.border_base } else { k.c.border_weak })
                .on_press(move |s: &mut AppState| s.update_issue_priority(id.clone(), pr.to_owned()))
                .child(
                    text(priority_label(pr).to_owned())
                        .font(k.ty.small)
                        .color(if active { k.c.text_base } else { k.c.text_faint }),
                ),
        );
    }

    let body_el = if issue.body_md.trim().is_empty() {
        text("No description").font(k.ty.body).color(k.c.text_faint)
    } else {
        Markdown::new(&issue.body_md).scroll_wide(true).build(k)
    };

    let mut comments_col = col().w_full().gap(8.0);
    if s.loading_detail {
        comments_col = comments_col.child(text("Loading…").font(k.ty.small).color(k.c.text_faint));
    } else {
        for c in &s.selected_issue_comments {
            comments_col = comments_col.child(
                col()
                    .w_full()
                    .padding(12.0)
                    .gap(4.0)
                    .radius(8.0)
                    .fill(k.c.layer_01)
                    .border(1.0, k.c.border_weak)
                    .child(text(c.author.clone()).font(k.ty.small_medium).color(k.c.text_muted))
                    .child(Markdown::new(&c.body_md).scroll_wide(true).build(k)),
            );
        }
    }

    let composer = row()
        .w_full()
        .gap(8.0)
        .items_center()
        .child(
            TextInput::new(&s.comment_draft)
                .placeholder("Add a comment…")
                .width(None)
                .on_edit(|s: &mut AppState| &mut s.comment_draft)
                .on_submit(|s: &mut AppState, _| s.submit_comment())
                .build(k)
                .grow(1.0)
                .key("comment-input"),
        )
        .child(
            Button::new("Comment")
                .variant(ButtonVariant::Neutral)
                .control_size(ControlSize::Regular)
                .on_press(|s: &mut AppState| s.submit_comment())
                .build(k)
                .key("comment-submit"),
        );

    col()
        .key("issue-detail-scroll")
        .w_full()
        .grow(1.0)
        .shrink()
        .scroll(ScrollSpec { stick_bottom: false })
        .padding(24.0)
        .gap(16.0)
        .child(
            col()
                .w_full()
                .max_w(780.0)
                .gap(14.0)
                .child(
                    row()
                        .gap(8.0)
                        .items_center()
                        .child(
                            text(issue.identifier.clone())
                                .font(k.ty.small.mono())
                                .color(k.c.text_faint),
                        )
                        .child(
                            text(issue.title.clone())
                                .font(TextStyle::new(18.0, 600.0).lh(24.0))
                                .color(k.c.text_base),
                        ),
                )
                .child(status_bar)
                .child(prio_bar)
                .child(el().w_full().h(1.0).fill(k.c.border_weak))
                .child(body_el)
                .child(el().w_full().h(1.0).fill(k.c.border_weak))
                .child(text("Comments").font(k.ty.ui_medium).color(k.c.text_muted))
                .child(comments_col)
                .child(composer),
        )
}

fn documents_view(s: &AppState, k: &Kit) -> El {
    let mut root = col().w_full().h_full().fill(k.c.bg_base);
    if let Some(banner) = error_banner(s, k) {
        root = root.child(banner);
    }

    let docs = s.filtered_documents();
    let doc_actions = row()
        .w_full()
        .px(4.0)
        .pb(6.0)
        .gap(6.0)
        .items_center()
        .child(
            Button::new("New")
                .variant(ButtonVariant::Neutral)
                .control_size(ControlSize::Small)
                .icon(&ICON_PLUS)
                .on_press(|s: &mut AppState| s.create_new_document())
                .build(k)
                .key("doc-new-btn"),
        )
        .child(
            Button::new("Upload")
                .variant(ButtonVariant::Ghost)
                .control_size(ControlSize::Small)
                .on_press(|s: &mut AppState| s.trigger_web_upload())
                .build(k)
                .key("doc-upload-btn"),
        );

    let mut list_pane = col()
        .key("docs-list")
        .w(230.0)
        .h_full()
        .min_h(0.0)
        .shrink()
        .border_sides([0.0, 1.0, 0.0, 0.0], k.c.border_weak)
        .fill(k.c.bg_base)
        .padding(8.0)
        .gap(2.0)
        .scroll(ScrollSpec { stick_bottom: false })
        .child(doc_actions);

    for doc in &docs {
        let id = doc.id.clone();
        let active = s.selected_doc_id.as_deref() == Some(doc.id.as_str());
        let doc_icon = if doc.format == "markdown" { &ICON_DOCS } else { &ICON_GLOBE };
        let mut item = row()
            .key(format!("doc-{}", doc.id))
            .w_full()
            .h(30.0)
            .px(8.0)
            .gap(7.0)
            .radius(6.0)
            .items_center()
            .fill(if active { k.c.layer_02 } else { Color::TRANSPARENT })
            .on_press(move |s: &mut AppState| s.open_document(id.clone()))
            .child(icon(doc_icon, 13.0).color(if active { k.c.text_base } else { k.c.text_faint }))
            .child(
                text(doc.title.clone())
                    .font(k.ty.small)
                    .color(if active { k.c.text_base } else { k.c.text_muted })
                    .grow(1.0),
            );
        if doc.format != "markdown" {
            item = item.child(
                text(doc.format.to_uppercase())
                    .font(k.ty.small.mono())
                    .color(k.c.text_faint),
            );
        }
        list_pane = list_pane.child(item);
    }

    let detail_pane = match s
        .selected_doc_id
        .as_ref()
        .and_then(|id| s.documents.iter().find(|d| &d.id == id))
    {
        Some(doc) => document_detail_pane(s, doc, k),
        None => col()
            .grow(1.0)
            .h_full()
            .center()
            .gap(6.0)
            .child(text("Select a document").font(k.ty.ui).color(k.c.text_muted))
            .child(
                text("Drop .html, .mhtml, or .md files anywhere to upload to R2")
                    .font(k.ty.small)
                    .color(k.c.text_faint),
            ),
    };

    root.child(
        row()
            .w_full()
            .grow(1.0)
            .shrink()
            .min_h(0.0)
            .child(list_pane)
            .child(detail_pane),
    )
}

fn document_detail_pane(s: &AppState, doc: &Document, k: &Kit) -> El {
    if doc.format != "markdown" {
        #[cfg(target_arch = "wasm32")]
        {
            return col()
                .grow(1.0)
                .h_full()
                .center()
                .gap(8.0)
                .fill(k.c.bg_base)
                .child(text(format!("Rendering {} preview…", doc.format.to_uppercase())).font(k.ty.small).color(k.c.text_faint));
        }
        #[cfg(any(target_os = "ios", target_os = "macos"))]
        {
            let mut root = col()
                .key(format!("doc-webview-{}", doc.id))
                .w(0.0)
                .grow(1.0)
                .min_w(0.0)
                .h_full()
                .min_h(0.0)
                .shrink();
            if s.doc_html_loading {
                root = root.child(
                    row()
                        .key("doc-html-loading")
                        .w_full()
                        .px(16.0)
                        .py(6.0)
                        .fill(k.c.layer_01)
                        .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
                        .child(
                            text("Loading preview…")
                                .font(k.ty.small)
                                .color(k.c.text_faint),
                        ),
                );
            }
            return root.child(
                el().key(format!("doc-wv-{}", doc.id))
                    .native_view(&s.doc_webview)
                    .w_full()
                    .grow(1.0)
                    .min_h(0.0)
                    .min_w(0.0)
                    .shrink(),
            );
        }
        #[cfg(all(
            not(target_arch = "wasm32"),
            not(any(target_os = "ios", target_os = "macos"))
        ))]
        {
            let doc_id = doc.id.clone();
            let size = format_bytes(doc.byte_size);
            let meta = if size.is_empty() {
                format!("/{} · {}", doc.slug, doc.format.to_uppercase())
            } else {
                format!("/{} · {} · {}", doc.slug, doc.format.to_uppercase(), size)
            };
            return col()
                .grow(1.0)
                .h_full()
                .center()
                .gap(12.0)
                .padding(32.0)
                .child(icon(&ICON_GLOBE, 28.0).color(k.c.text_muted))
                .child(
                    text(doc.title.clone())
                        .font(TextStyle::new(18.0, 600.0).lh(24.0))
                        .color(k.c.text_base),
                )
                .child(text(meta).font(k.ty.small.mono()).color(k.c.text_faint))
                .child(
                    Button::new("Open in Browser")
                        .variant(ButtonVariant::Contrast)
                        .icon(&ICON_EXTERNAL)
                        .on_press(move |s: &mut AppState| {
                            s.queue_open_path(&format!("/api/documents/{doc_id}/content"));
                        })
                        .build(k),
                );
        }
    }

    if s.doc_mode == DocMode::Edit {
        return col()
            .w(0.0)
            .grow(1.0)
            .min_w(0.0)
            .h_full()
            .min_h(0.0)
            .shrink()
            .padding(20.0)
            .gap(12.0)
            .child(
                TextInput::new(&s.doc_title_edit)
                    .placeholder("Title")
                    .width(None)
                    .on_edit(|s: &mut AppState| &mut s.doc_title_edit)
                    .build(k)
                    .w_full()
                    .key("doc-title-edit"),
            )
            .child(
                TextArea::new(&s.doc_body_edit)
                    .placeholder("Write Markdown…")
                    .return_inserts_newline(true)
                    .on_edit(|s: &mut AppState| &mut s.doc_body_edit)
                    .build(k)
                    .w_full()
                    .grow(1.0)
                    .key("doc-body-edit"),
            );
    }

    col()
        .key(format!("doc-detail-scroll-{}", doc.id))
        .w(0.0)
        .grow(1.0)
        .min_w(0.0)
        .h_full()
        .min_h(0.0)
        .shrink()
        .scroll(ScrollSpec { stick_bottom: false })
        .padding(28.0)
        .gap(12.0)
        .child(
            col()
                .w_full()
                .max_w(760.0)
                .gap(12.0)
                .child(
                    text(doc.title.clone())
                        .font(TextStyle::new(18.0, 600.0).lh(24.0))
                        .color(k.c.text_base),
                )
                .child(Markdown::new(&doc.body_md).scroll_wide(true).build(k)),
        )
}

fn prs_view(s: &AppState, k: &Kit) -> El {
    let mut root = col().w_full().h_full().fill(k.c.bg_base);
    if let Some(banner) = error_banner(s, k) {
        root = root.child(banner);
    }

    if s.selected_pr_id.is_some() {
        if s.loading_pr {
            return root.child(
                col()
                    .w_full()
                    .grow(1.0)
                    .center()
                    .child(text("Loading diff…").font(k.ty.ui).color(k.c.text_faint)),
            );
        }

        if let Some(detail) = &s.pr_detail {
            let mut checks_bar = row()
                .w_full()
                .px(16.0)
                .py(7.0)
                .gap(8.0)
                .items_center()
                .fill(k.c.layer_01)
                .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
                .child(
                    text(format!("{} → {}", detail.pr.head_ref, detail.pr.base_ref))
                        .font(k.ty.small.mono())
                        .color(k.c.text_muted),
                )
                .child(
                    text(format!("{} checks", detail.checks.len()))
                        .font(k.ty.small)
                        .color(k.c.text_faint),
                )
                .child(row().grow(1.0))
                .child(
                    Button::new("Re-run CI")
                        .variant(ButtonVariant::Ghost)
                        .control_size(ControlSize::Small)
                        .on_press(|s: &mut AppState| s.rerun_selected_pr_checks())
                        .build(k),
                );
            if detail.pr.review_state != "approved" {
                checks_bar = checks_bar.child(
                    Button::new("Request Changes")
                        .variant(ButtonVariant::Ghost)
                        .control_size(ControlSize::Small)
                        .on_press(|s: &mut AppState| s.submit_pr_verdict("REQUEST_CHANGES"))
                        .build(k),
                );
            }
            root = root.child(checks_bar);
        }

        let kc = k.clone();
        let diff = DiffView::new(|s: &AppState| &s.pr_diff, |s: &mut AppState| &mut s.pr_diff)
            .annotation(move |_: &AppState, a: &Annotation| {
                col()
                    .w_full()
                    .px(12.0)
                    .py(6.0)
                    .child(
                        col()
                            .w_full()
                            .padding(10.0)
                            .radius(8.0)
                            .fill(kc.c.layer_01)
                            .border(1.0, kc.c.border_weak)
                            .child(text(a.id.clone()).font(kc.ty.small).color(kc.c.text_base).wrap()),
                    )
            })
            .on_comment(|s: &mut AppState, lines, _| s.start_pr_inline_comment(lines))
            .fold_row(FoldRow::Summary)
            .build(s, k);
        return root.child(diff);
    }

    let prs = s.filtered_prs();
    let mut list = col()
        .key("prs-list")
        .w_full()
        .grow(1.0)
        .shrink()
        .scroll(ScrollSpec { stick_bottom: false });

    if prs.is_empty() {
        list = list.child(
            col()
                .w_full()
                .py(64.0)
                .center()
                .child(text("No pull requests").font(k.ty.ui).color(k.c.text_faint)),
        );
    } else {
        for pr in prs {
            list = list.child(pr_row(pr, k));
        }
    }

    root.child(list)
}

fn pr_row(pr: &PullRequest, k: &Kit) -> El {
    let id = pr.id.clone();
    row()
        .key(format!("pr-{}", pr.id))
        .w_full()
        .h(42.0)
        .px(16.0)
        .gap(10.0)
        .items_center()
        .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
        .on_press(move |s: &mut AppState| s.open_pr(id.clone()))
        .child(el().size(7.0, 7.0).radius(4.0).fill(theme::ci_color(&pr.ci_status)))
        .child(text(format!("#{}", pr.github_number)).font(k.ty.small.mono()).color(k.c.text_faint))
        .child(text(pr.title.clone()).font(k.ty.ui).color(k.c.text_base).grow(1.0))
        .child(
            text(format!("{} → {}", pr.head_ref, pr.base_ref))
                .font(k.ty.small.mono())
                .color(k.c.text_faint),
        )
        .child(
            el().px(6.0)
                .py(2.0)
                .radius(6.0)
                .fill(k.c.layer_01)
                .child(text(pr.state.clone()).font(k.ty.small).color(k.c.text_muted)),
        )
}

fn cycles_view(s: &AppState, k: &Kit) -> El {
    let mut root = col().w_full().h_full().fill(k.c.bg_base);
    if let Some(banner) = error_banner(s, k) {
        root = root.child(banner);
    }

    let cycles = s.cycles_for_active_project();
    let mut list = col().key("cycles-list").w_full().gap(12.0);
    if cycles.is_empty() {
        list = list.child(
            col()
                .w_full()
                .py(40.0)
                .items_center()
                .gap(6.0)
                .child(text("No cycles yet").font(k.ty.ui_medium).color(k.c.text_muted))
                .child(
                    text("Create a cycle below to group issues into a sprint.")
                        .font(k.ty.small)
                        .color(k.c.text_faint),
                ),
        );
    }
    for cycle in &cycles {
        let cycle = *cycle;
        let (done, total) = s.cycle_issue_counts(&cycle.id);
        let badge_color = cycle_status_color(&cycle.status, k);
        let show_rollover = !matches!(cycle.status.as_str(), "completed" | "done");
        let mut card = col()
            .key(format!("cycle-{}", cycle.id))
            .w_full()
            .padding(16.0)
            .gap(10.0)
            .radius(10.0)
            .fill(k.c.layer_01)
            .border(1.0, k.c.border_weak)
            .child(
                row()
                    .w_full()
                    .gap(10.0)
                    .items_center()
                    .justify_between()
                    .child(
                        row()
                            .gap(8.0)
                            .items_center()
                            .child(
                                text(cycle.name.clone())
                                    .font(k.ty.ui_medium)
                                    .color(k.c.text_base),
                            )
                            .child(
                                el()
                                    .key(format!("cycle-status-{}", cycle.id))
                                    .px(8.0)
                                    .py(2.0)
                                    .radius(999.0)
                                    .fill(k.c.layer_02)
                                    .border(1.0, badge_color)
                                    .child(
                                        text(cycle_status_label(&cycle.status))
                                            .font(k.ty.small)
                                            .color(badge_color),
                                    ),
                            ),
                    )
                    .child(
                        text(cycle_date_range(&cycle.starts_at, &cycle.ends_at))
                            .font(k.ty.small.mono())
                            .color(k.c.text_muted),
                    ),
            )
            .child(
                row()
                    .key(format!("cycle-progress-{}", cycle.id))
                    .w_full()
                    .gap(10.0)
                    .items_center()
                    .child(cycle_progress_bar(done, total, k).grow(1.0))
                    .child(
                        text(format!("{} / {} issues", done, total))
                            .font(k.ty.small.mono())
                            .color(k.c.text_muted),
                    ),
            );
        if show_rollover {
            let rollover_id = cycle.id.clone();
            card = card.child(
                row()
                    .w_full()
                    .justify_end()
                    .child(
                        Button::new("Rollover Unfinished")
                            .variant(ButtonVariant::Neutral)
                            .control_size(ControlSize::Small)
                            .on_press(move |s: &mut AppState| {
                                s.rollover_cycle_by_id(rollover_id.clone())
                            })
                            .build(k)
                            .key(format!("cycle-rollover-{}", cycle.id)),
                    ),
            );
        }
        list = list.child(card);
    }

    let form = col()
        .key("cycle-new-form")
        .w_full()
        .padding(16.0)
        .gap(10.0)
        .radius(10.0)
        .fill(k.c.layer_01)
        .border(1.0, k.c.border_weak)
        .child(text("New Cycle").font(k.ty.ui_medium).color(k.c.text_base))
        .child(
            TextInput::new(&s.new_cycle_name)
                .placeholder("Cycle name (e.g. Sprint 26)")
                .width(None)
                .on_edit(|s: &mut AppState| &mut s.new_cycle_name)
                .build(k)
                .w_full()
                .key("cycle-new-name"),
        )
        .child(
            row()
                .w_full()
                .gap(8.0)
                .items_center()
                .child(
                    TextInput::new(&s.new_cycle_start)
                        .placeholder("Starts (2026-12-22T09:00:00Z)")
                        .width(None)
                        .on_edit(|s: &mut AppState| &mut s.new_cycle_start)
                        .build(k)
                        .grow(1.0)
                        .key("cycle-new-start"),
                )
                .child(
                    TextInput::new(&s.new_cycle_end)
                        .placeholder("Ends (2027-01-05T09:00:00Z)")
                        .width(None)
                        .on_edit(|s: &mut AppState| &mut s.new_cycle_end)
                        .on_submit(|s: &mut AppState, _| s.create_cycle_from_form())
                        .build(k)
                        .grow(1.0)
                        .key("cycle-new-end"),
                ),
        )
        .child(
            row()
                .w_full()
                .justify_end()
                .child(
                    Button::new("Create Cycle")
                        .variant(ButtonVariant::Contrast)
                        .control_size(ControlSize::Small)
                        .on_press(|s: &mut AppState| s.create_cycle_from_form())
                        .build(k)
                        .key("cycle-new-create"),
                ),
        );

    let inner = col()
        .w_full()
        .max_w(780.0)
        .gap(14.0)
        .child(list)
        .child(form);
    root.child(
        col()
            .key("cycles-scroll")
            .w_full()
            .grow(1.0)
            .shrink()
            .min_h(0.0)
            .scroll(ScrollSpec { stick_bottom: false })
            .child(col().w_full().padding(24.0).items_center().child(inner)),
    )
}

fn cycle_status_color(status: &str, k: &Kit) -> Color {
    match status {
        "active" => theme::status_color("done"),
        "upcoming" => theme::status_color("in_review"),
        "completed" | "done" => k.c.text_muted,
        _ => k.c.text_faint,
    }
}

fn cycle_progress_bar(done: usize, total: usize, k: &Kit) -> El {
    let mut track = row().h(6.0).radius(3.0).fill(k.c.layer_02);
    if total > 0 {
        if done > 0 {
            track = track.child(
                el()
                    .h(6.0)
                    .grow(done as f32)
                    .radius(3.0)
                    .fill(theme::status_color("done")),
            );
        }
        if done < total {
            track = track.child(el().h(6.0).grow((total - done) as f32));
        }
    }
    track
}

fn settings_view(s: &AppState, k: &Kit) -> El {
    let mut stack = col().w_full().max_w(640.0).gap(16.0);

    // 1. Account / Connection card
    #[cfg(target_arch = "wasm32")]
    {
        let login = match &s.auth_state {
            AuthState::Authenticated(u) => format!("@{u}"),
            _ => "Signed in".to_owned(),
        };
        let account_card = col()
            .w_full()
            .padding(18.0)
            .gap(12.0)
            .radius(10.0)
            .fill(k.c.layer_01)
            .border(1.0, k.c.border_weak)
            .child(
                row()
                    .w_full()
                    .items_center()
                    .justify_between()
                    .child(
                        col()
                            .gap(2.0)
                            .child(text("Account").font(k.ty.ui_medium).color(k.c.text_base))
                            .child(text(format!("Signed in via GitHub as {login}")).font(k.ty.small).color(k.c.text_muted)),
                    )
                    .child(
                        row()
                            .gap(8.0)
                            .items_center()
                            .child(
                                Button::new(if s.dark_mode { "Light Theme" } else { "Dark Theme" })
                                    .variant(ButtonVariant::Ghost)
                                    .control_size(ControlSize::Small)
                                    .on_press(|s: &mut AppState| s.dark_mode = !s.dark_mode)
                                    .build(k)
                                    .key("cfg-theme"),
                            )
                            .child(
                                Button::new("Sign Out")
                                    .variant(ButtonVariant::Neutral)
                                    .control_size(ControlSize::Small)
                                    .on_press(|s: &mut AppState| s.sign_out())
                                    .build(k)
                                    .key("cfg-signout"),
                            ),
                    ),
            );
        stack = stack.child(account_card);
    }

    #[cfg(not(target_arch = "wasm32"))]
    {
        let mut conn_card = col()
            .w_full()
            .padding(18.0)
            .gap(12.0)
            .radius(10.0)
            .fill(k.c.layer_01)
            .border(1.0, k.c.border_weak)
            .child(text("Connection").font(k.ty.ui_medium).color(k.c.text_base))
            .child(
                col()
                    .w_full()
                    .gap(5.0)
                    .child(text("Server URL").font(k.ty.small).color(k.c.text_muted))
                    .child(
                        TextInput::new(&s.server_url)
                            .placeholder("https://triathlon.example.com")
                            .width(None)
                            .on_edit(|s: &mut AppState| &mut s.server_url)
                            .build(k)
                            .w_full()
                            .key("cfg-url"),
                    ),
            )
            .child(
                col()
                    .w_full()
                    .gap(5.0)
                    .child(text("API Token").font(k.ty.small).color(k.c.text_muted))
                    .child(
                        TextInput::new(&s.token)
                            .placeholder("tri_…")
                            .secure()
                            .width(None)
                            .on_edit(|s: &mut AppState| &mut s.token)
                            .on_submit(|s: &mut AppState, _| s.save_settings_and_sync())
                            .build(k)
                            .w_full()
                            .key("cfg-token"),
                    ),
            )
            .child(
                row()
                    .gap(8.0)
                    .items_center()
                    .child(
                        Button::new("Save & Sync")
                            .variant(ButtonVariant::Contrast)
                            .on_press(|s: &mut AppState| s.save_settings_and_sync())
                            .build(k)
                            .key("cfg-save"),
                    )
                    .child(
                        Button::new(if s.dark_mode { "Light Theme" } else { "Dark Theme" })
                            .variant(ButtonVariant::Ghost)
                            .on_press(|s: &mut AppState| s.dark_mode = !s.dark_mode)
                            .build(k)
                            .key("cfg-theme"),
                    ),
            );
        if let Some(msg) = &s.status_message {
            conn_card = conn_card.child(text(msg.clone()).font(k.ty.small).color(k.c.text_faint));
        }
        stack = stack.child(conn_card);
    }

    // Offline Outbox inspector card
    #[cfg(not(target_arch = "wasm32"))]
    {
        let mut outbox_card = col()
            .key("outbox-card")
            .w_full()
            .padding(18.0)
            .gap(10.0)
            .radius(10.0)
            .fill(k.c.layer_01)
            .border(1.0, k.c.border_weak)
            .child(text("Offline Outbox").font(k.ty.ui_medium).color(k.c.text_base));
        let items = s.outbox_items();
        if items.is_empty() {
            outbox_card = outbox_card
                .child(text("All synced — 0 queued").font(k.ty.small).color(k.c.text_muted));
        } else {
            outbox_card = outbox_card.child(
                text(format!("{} queued change(s)", items.len()))
                    .font(k.ty.small_medium)
                    .color(k.c.text_muted),
            );
            for (idx, item) in items.iter().enumerate() {
                outbox_card = outbox_card.child(
                    row()
                        .key(format!("outbox-item-{idx}"))
                        .w_full()
                        .py(4.0)
                        .px(8.0)
                        .radius(6.0)
                        .fill(k.c.layer_02)
                        .child(
                            text(item.summary())
                                .font(k.ty.small.mono())
                                .color(k.c.text_muted),
                        ),
                );
            }
        }
        outbox_card = outbox_card.child(
            row()
                .w_full()
                .gap(8.0)
                .items_center()
                .child(
                    Button::new("Retry Sync Now")
                        .variant(ButtonVariant::Neutral)
                        .control_size(ControlSize::Small)
                        .on_press(|s: &mut AppState| s.retry_outbox_now())
                        .build(k)
                        .key("outbox-retry"),
                )
                .child(
                    Button::new("Clear Queue")
                        .variant(ButtonVariant::Ghost)
                        .control_size(ControlSize::Small)
                        .on_press(|s: &mut AppState| s.clear_outbox())
                        .build(k)
                        .key("outbox-clear"),
                ),
        );
        stack = stack.child(outbox_card);
    }

    // 2. Projects & GitHub Sync card
    let mut proj_header = row()
        .w_full()
        .items_center()
        .justify_between()
        .child(text("Projects").font(k.ty.ui_medium).color(k.c.text_base));
    if let Some(app) = &s.github_app
        && let Some(install_url) = &app.install_url
    {
        let url = install_url.clone();
        proj_header = proj_header.child(
            Button::new("Install / Manage GitHub App")
                .variant(ButtonVariant::Ghost)
                .control_size(ControlSize::Small)
                .icon(&ICON_EXTERNAL)
                .on_press(move |s: &mut AppState| s.queue_open_path(&url))
                .build(k)
                .key("cfg-gh-install"),
        );
    }

    let mut proj_card = col()
        .w_full()
        .padding(18.0)
        .gap(10.0)
        .radius(10.0)
        .fill(k.c.layer_01)
        .border(1.0, k.c.border_weak)
        .child(proj_header);

    for p in &s.projects {
        let pid_sync = p.id.clone();
        let pid_del = p.id.clone();
        let mut prow = row()
            .key(format!("set-proj-{}", p.id))
            .w_full()
            .py(6.0)
            .gap(8.0)
            .items_center()
            .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
            .child(text(p.key.clone()).font(k.ty.small.mono()).color(k.c.text_faint))
            .child(text(p.name.clone()).font(k.ty.ui).color(k.c.text_base).grow(1.0));
        if let Some(repo) = &p.github_repo {
            prow = prow
                .child(text(repo.clone()).font(k.ty.small.mono()).color(k.c.text_muted))
                .child(
                    Button::new("Sync GitHub")
                        .variant(ButtonVariant::Neutral)
                        .control_size(ControlSize::Small)
                        .on_press(move |s: &mut AppState| s.sync_project_github(pid_sync.clone()))
                        .build(k),
                );
        }
        prow = prow.child(
            Button::new("Delete")
                .variant(ButtonVariant::Ghost)
                .control_size(ControlSize::Small)
                .on_press(move |s: &mut AppState| s.delete_project(pid_del.clone()))
                .build(k),
        );
        proj_card = proj_card.child(prow);
    }

    proj_card = proj_card.child(
        row()
            .w_full()
            .gap(8.0)
            .items_center()
            .pt(4.0)
            .child(
                TextInput::new(&s.new_project_key)
                    .placeholder("KEY")
                    .width(Some(84.0))
                    .on_edit(|s: &mut AppState| &mut s.new_project_key)
                    .build(k)
                    .key("cfg-proj-key"),
            )
            .child(
                TextInput::new(&s.new_project_name)
                    .placeholder("Project name")
                    .width(None)
                    .on_edit(|s: &mut AppState| &mut s.new_project_name)
                    .on_submit(|s: &mut AppState, _| s.create_project())
                    .build(k)
                    .grow(1.0)
                    .key("cfg-proj-name"),
            )
            .child(
                Button::new("Create")
                    .variant(ButtonVariant::Contrast)
                    .control_size(ControlSize::Small)
                    .on_press(|s: &mut AppState| s.create_project())
                    .build(k)
                    .key("cfg-proj-create"),
            ),
    );
    stack = stack.child(proj_card);

    // 3. API Tokens card
    let mut tok_card = col()
        .w_full()
        .padding(18.0)
        .gap(10.0)
        .radius(10.0)
        .fill(k.c.layer_01)
        .border(1.0, k.c.border_weak)
        .child(text("API Tokens").font(k.ty.ui_medium).color(k.c.text_base));

    if let Some(secret) = &s.created_token_secret {
        tok_card = tok_card.child(
            row()
                .w_full()
                .padding(10.0)
                .gap(8.0)
                .radius(6.0)
                .items_center()
                .justify_between()
                .fill(k.c.layer_02)
                .border(1.0, k.c.border_base)
                .child(text(secret.clone()).font(k.ty.small.mono()).color(k.c.text_base).wrap())
                .child(
                    Button::new("Dismiss")
                        .variant(ButtonVariant::Ghost)
                        .control_size(ControlSize::Small)
                        .on_press(|s: &mut AppState| s.created_token_secret = None)
                        .build(k),
                ),
        );
    }

    tok_card = tok_card.child(
        row()
            .w_full()
            .gap(8.0)
            .items_center()
            .child(
                TextInput::new(&s.new_token_name)
                    .placeholder("Token label (e.g. MacBook CLI)")
                    .width(None)
                    .on_edit(|s: &mut AppState| &mut s.new_token_name)
                    .on_submit(|s: &mut AppState, _| s.create_token())
                    .build(k)
                    .grow(1.0)
                    .key("cfg-tok-name"),
            )
            .child(
                Button::new("Create Token")
                    .variant(ButtonVariant::Neutral)
                    .control_size(ControlSize::Small)
                    .on_press(|s: &mut AppState| s.create_token())
                    .build(k)
                    .key("cfg-tok-create"),
            ),
    );

    for tok in &s.tokens {
        let tid = tok.id.clone();
        tok_card = tok_card.child(
            row()
                .key(format!("set-tok-{}", tok.id))
                .w_full()
                .py(5.0)
                .gap(8.0)
                .items_center()
                .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
                .child(text(tok.name.clone()).font(k.ty.ui).color(k.c.text_base).grow(1.0))
                .child(
                    Button::new("Revoke")
                        .variant(ButtonVariant::Ghost)
                        .control_size(ControlSize::Small)
                        .on_press(move |s: &mut AppState| s.revoke_token(tid.clone()))
                        .build(k),
                ),
        );
    }
    stack = stack.child(tok_card);

    let mut root = col()
        .key("settings-scroll")
        .w_full()
        .h_full()
        .fill(k.c.bg_base)
        .scroll(ScrollSpec { stick_bottom: false });
    if let Some(banner) = error_banner(s, k) {
        root = root.child(banner);
    }
    root.child(col().w_full().padding(28.0).items_center().child(stack))
}

#[cfg(target_arch = "wasm32")]
fn auth_checking_view(k: &Kit) -> El {
    col()
        .w_full()
        .h_full()
        .fill(k.c.bg_base)
        .center()
        .gap(8.0)
        .child(text("Triathlon").font(TextStyle::new(20.0, 600.0).lh(26.0)).color(k.c.text_base))
        .child(text("Checking session…").font(k.ty.small).color(k.c.text_faint))
}

#[cfg(target_arch = "wasm32")]
fn auth_signin_view(s: &AppState, k: &Kit) -> El {
    let mut card = col()
        .w(360.0)
        .padding(28.0)
        .gap(14.0)
        .radius(12.0)
        .fill(k.c.layer_01)
        .border(1.0, k.c.border_weak)
        .items_center()
        .child(text("Triathlon").font(TextStyle::new(22.0, 600.0).lh(28.0)).color(k.c.text_base))
        .child(
            text("Issues, Documents & GitHub PR Reviews")
                .font(k.ty.small)
                .color(k.c.text_muted),
        );
    if let Some(err) = &s.error {
        card = card.child(text(err.clone()).font(k.ty.small).color(k.c.text_faint).wrap());
    }
    card = card.child(
        Button::new("Sign in with GitHub")
            .variant(ButtonVariant::Contrast)
            .on_press(|s: &mut AppState| s.sign_in_with_github())
            .build(k)
            .key("auth-github-btn"),
    );

    col()
        .w_full()
        .h_full()
        .fill(k.c.bg_base)
        .center()
        .child(card)
}

fn command_palette_modal(s: &AppState, k: &Kit) -> El {
    let entries = s.palette_entries();
    let mut rows = col().w_full().gap(2.0);
    for entry in entries {
        let action = entry.action.clone();
        rows = rows.child(
            row()
                .key(entry.key)
                .w_full()
                .h(34.0)
                .px(10.0)
                .radius(6.0)
                .items_center()
                .justify_between()
                .on_press(move |s: &mut AppState| s.run_palette_action(action.clone()))
                .child(text(entry.label).font(k.ty.ui).color(k.c.text_base))
                .child(text(entry.detail).font(k.ty.small.mono()).color(k.c.text_faint)),
        );
    }

    let box_el = col()
        .key("palette-modal")
        .w(520.0)
        .padding(14.0)
        .gap(10.0)
        .radius(12.0)
        .fill(k.c.layer_01)
        .border(1.0, k.c.border_base)
        .child(
            TextInput::new(&s.palette_query)
                .placeholder("Type a command, issue, doc, or PR…")
                .width(None)
                .on_edit(|s: &mut AppState| &mut s.palette_query)
                .on_submit(|s: &mut AppState, _| {
                    if let Some(first) = s.palette_entries().into_iter().next() {
                        s.run_palette_action(first.action);
                    }
                })
                .build(k)
                .w_full()
                .key("palette-input"),
        )
        .child(rows);

    el().key("palette-scrim")
        .absolute(0.0, 0.0)
        .w_full()
        .h_full()
        .pt(88.0)
        .items_center()
        .fill(Color::srgba_u8(0, 0, 0, 166))
        .on_press(|s: &mut AppState| s.close_palette())
        .child(box_el)
}

fn pr_inline_comment_modal(s: &AppState, k: &Kit) -> El {
    let dialog = col()
        .w(460.0)
        .padding(18.0)
        .gap(10.0)
        .radius(12.0)
        .fill(k.c.layer_01)
        .border(1.0, k.c.border_base)
        .child(text("Inline Review Comment").font(k.ty.ui_medium).color(k.c.text_base))
        .child(
            TextArea::new(&s.pr_inline_draft)
                .placeholder("Write a review comment…")
                .return_inserts_newline(true)
                .on_edit(|s: &mut AppState| &mut s.pr_inline_draft)
                .build(k)
                .w_full()
                .h(96.0)
                .key("pr-inline-input"),
        )
        .child(
            row()
                .w_full()
                .justify_end()
                .gap(8.0)
                .child(
                    Button::new("Cancel")
                        .variant(ButtonVariant::Ghost)
                        .on_press(|s: &mut AppState| s.pr_inline_target = None)
                        .build(k),
                )
                .child(
                    Button::new("Post Comment")
                        .variant(ButtonVariant::Contrast)
                        .on_press(|s: &mut AppState| s.submit_pr_inline_comment())
                        .build(k),
                ),
        );

    el().key("pr-inline-scrim")
        .absolute(0.0, 0.0)
        .w_full()
        .h_full()
        .center()
        .fill(Color::srgba_u8(0, 0, 0, 166))
        .child(dialog)
}

fn new_issue_modal(s: &AppState, k: &Kit) -> El {
    let mut prios = row().gap(4.0).items_center();
    for pr in PRIORITIES {
        let active = s.new_issue_priority == pr;
        prios = prios.child(
            el().key(format!("ni-pr-{pr}"))
                .px(7.0)
                .py(3.0)
                .radius(6.0)
                .fill(if active { k.c.layer_02 } else { Color::TRANSPARENT })
                .border(1.0, if active { k.c.border_base } else { k.c.border_weak })
                .on_press(move |s: &mut AppState| s.new_issue_priority = pr.to_owned())
                .child(
                    text(priority_label(pr).to_owned())
                        .font(k.ty.small)
                        .color(if active { k.c.text_base } else { k.c.text_muted }),
                ),
        );
    }

    let dialog = col()
        .w(500.0)
        .padding(20.0)
        .gap(12.0)
        .radius(12.0)
        .fill(k.c.layer_01)
        .border(1.0, k.c.border_base)
        .child(text("New Issue").font(k.ty.ui_medium).color(k.c.text_base))
        .child(
            TextInput::new(&s.new_issue_title)
                .placeholder("Issue title")
                .width(None)
                .on_edit(|s: &mut AppState| &mut s.new_issue_title)
                .on_submit(|s: &mut AppState, _| s.submit_new_issue())
                .build(k)
                .w_full()
                .key("ni-title"),
        )
        .child(
            TextArea::new(&s.new_issue_body)
                .placeholder("Description (Markdown)…")
                .return_inserts_newline(true)
                .on_edit(|s: &mut AppState| &mut s.new_issue_body)
                .build(k)
                .w_full()
                .h(120.0)
                .key("ni-body"),
        )
        .child(prios)
        .child(
            row()
                .w_full()
                .justify_end()
                .gap(8.0)
                .child(
                    Button::new("Cancel")
                        .variant(ButtonVariant::Ghost)
                        .on_press(|s: &mut AppState| s.close_new_issue())
                        .build(k)
                        .key("ni-cancel"),
                )
                .child(
                    Button::new("Create Issue")
                        .variant(ButtonVariant::Contrast)
                        .on_press(|s: &mut AppState| s.submit_new_issue())
                        .build(k)
                        .key("ni-create"),
                ),
        );

    el().key("new-issue-scrim")
        .absolute(0.0, 0.0)
        .w_full()
        .h_full()
        .center()
        .fill(Color::srgba_u8(0, 0, 0, 166))
        .child(dialog)
}
