#![forbid(unsafe_code)]

use rune::{
    Color, Cx, Drag, El, Haptic, HapticOutcome, Icon, ImpactStrength, Phase, ScrollSpec,
    SwipeEdge, TextStyle, Tx, col, el, icon, row, text,
};
use rune_kit::diff::{DiffView, FoldRow};
use rune_kit::{
    Button, ButtonVariant, ControlSize, Kit, Markdown, SegmentedControl, SwipeAction,
    SwipeActionTone, SwipeRow, TextArea, TextInput,
};
use triathlon_core::models::{
    Document, InboxItem, Issue, IssueRelation, PRIORITIES, PullRequest, STATUSES,
    cycle_date_range, cycle_status_label, priority_label, status_label,
};
#[cfg(not(any(target_os = "ios", target_os = "macos")))]
use triathlon_core::models::format_bytes;
use triathlon_core::state::{AppState, DocMode, View};
use triathlon_core::theme::{
    self, ICON_BACK, ICON_CHECK, ICON_DOCS, ICON_EXTERNAL, ICON_GLOBE, ICON_INBOX, ICON_ISSUES,
    ICON_LINK, ICON_PLUS, ICON_PRS, ICON_REFRESH, ICON_SEARCH, ICON_SETTINGS,
};

pub fn view(s: &AppState, cx: &mut Cx<AppState>) -> El {
    let k = theme::kit(cx.system_dark());
    let [top, right, bottom, left] = cx.safe_area();
    let kb = cx.keyboard_inset();

    let header = top_bar(s, &k, top, left, right);
    let body = match s.view {
        View::Issues => issues_tab(s, &k),
        View::Inbox => inbox_tab(s, &k),
        View::Documents => documents_tab(s, &k),
        View::Prs => prs_tab(s, &k),
        View::Cycles => cycles_tab(s, &k),
        View::Settings => settings_tab(s, &k),
    };

    let mut page = col()
        .w_full()
        .h_full()
        .min_w(0.0)
        .min_h(0.0)
        .fill(k.c.bg_base)
        .on_edge_drag(SwipeEdge::Left, 28.0, |s: &mut AppState, d: &mut Drag, tx: &mut Tx| {
            if d.phase == Phase::Up && d.dx > 56.0 {
                if s.go_back() {
                    tx.haptic(Haptic::Impact(ImpactStrength::Light));
                } else if s.step_view(-1) {
                    tx.haptic(Haptic::Selection);
                }
            }
        })
        .on_edge_drag(SwipeEdge::Right, 28.0, |s: &mut AppState, d: &mut Drag, tx: &mut Tx| {
            if d.phase == Phase::Up && d.dx < -56.0 {
                let in_detail = (s.view == View::Issues && s.selected_issue_id.is_some())
                    || (s.view == View::Documents && s.selected_doc_id.is_some())
                    || (s.view == View::Prs && s.selected_pr_id.is_some())
                    || s.view == View::Cycles;
                if !in_detail && s.step_view(1) {
                    tx.haptic(Haptic::Selection);
                }
            }
        })
        .child(header);
    if let Some(banner) = error_banner(s, &k) {
        page = page.child(banner);
    }
    page = page.child(
        col()
            .w_full()
            .grow(1.0)
            .shrink()
            .min_h(0.0)
            .min_w(0.0)
            .child(body),
    );

    if let Some(msg) = s.status_message.as_deref()
        && matches!(msg, "Link copied" | "Image uploaded")
    {
        page = page.child(toast_banner(msg, &k));
    }

    if kb > 0.0 {
        page = page.child(el().w_full().h(kb));
    } else {
        page = page.child(bottom_tab_bar(s, &k, bottom, left, right));
    }

    let mut root = el().w_full().h_full().child(page);
    if s.quick_jump_open {
        root = root.child(quick_jump_modal(s, &k, top, bottom.max(kb)));
    }
    if s.new_issue_open {
        root = root.child(new_issue_sheet(s, &k, top, bottom.max(kb)));
    }
    root
}

fn toast_banner(message: &str, k: &Kit) -> El {
    row()
        .key("ios-toast")
        .w_full()
        .py(8.0)
        .px(14.0)
        .center()
        .fill(k.c.layer_02)
        .border_sides([1.0, 0.0, 1.0, 0.0], k.c.border_weak)
        .child(
            text(message.to_owned())
                .font(k.ty.small_medium)
                .color(k.c.text_base),
        )
}

fn top_bar(s: &AppState, k: &Kit, top: f32, left: f32, right: f32) -> El {
    let heading_style = TextStyle::new(17.0, 600.0).lh(22.0);
    let is_detail = (s.view == View::Issues && s.selected_issue_id.is_some())
        || (s.view == View::Documents && s.selected_doc_id.is_some())
        || (s.view == View::Prs && s.selected_pr_id.is_some())
        || s.view == View::Cycles;

    let title = match s.view {
        View::Issues => s
            .selected_issue_id
            .as_ref()
            .and_then(|id| s.issues.iter().find(|i| &i.id == id))
            .map(|i| i.identifier.clone())
            .unwrap_or_else(|| "Issues".to_owned()),
        View::Inbox => "Inbox".to_owned(),
        View::Documents => s
            .selected_doc_id
            .as_ref()
            .and_then(|id| s.documents.iter().find(|d| &d.id == id))
            .map(|d| d.title.clone())
            .unwrap_or_else(|| "Documents".to_owned()),
        View::Prs => s
            .selected_pr_id
            .as_ref()
            .and_then(|id| s.pull_requests.iter().find(|p| &p.id == id))
            .map(|p| format!("#{}", p.github_number))
            .unwrap_or_else(|| "PRs".to_owned()),
        View::Settings => "Settings".to_owned(),
        View::Cycles => "Cycles".to_owned(),
    };

    let mut bar = row()
        .key("ios-topbar")
        .w_full()
        .pt(top + 6.0)
        .pb(8.0)
        .pl(left + 14.0)
        .pr(right + 14.0)
        .gap(8.0)
        .items_center()
        .fill(k.c.bg_base)
        .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
        .on_long_press(|s: &mut AppState, _, tx: &mut Tx| {
            tx.haptic(Haptic::Selection);
            s.start_sync();
        })
        .on_drag(|s: &mut AppState, d: &mut Drag, tx: &mut Tx| {
            if d.phase == Phase::Up && d.dy > 56.0 {
                tx.haptic(Haptic::Impact(ImpactStrength::Light));
                s.start_sync();
            }
        });

    if is_detail {
        bar = bar.child(
            el().key("nav-back")
                .h(44.0)
                .px(4.0)
                .items_center()
                .on_press(|s: &mut AppState| match s.view {
                    View::Issues => s.selected_issue_id = None,
                    View::Documents => s.selected_doc_id = None,
                    View::Prs => s.selected_pr_id = None,
                    View::Cycles => s.set_view(View::Issues),
                    View::Inbox => {}
                    View::Settings => {}
                })
                .child(
                    row()
                        .gap(4.0)
                        .items_center()
                        .child(icon(&ICON_BACK, 16.0).color(k.c.text_base))
                        .child(text("Back").font(k.ty.ui).color(k.c.text_muted)),
                ),
        );
    }

    bar = bar
        .child(
            text(title)
                .font(heading_style)
                .color(k.c.text_base)
                .grow(1.0)
                .min_w(0.0)
                .truncate_fade(),
        )
        .child(el().size(6.0, 6.0).radius(3.0).fill(if s.ws_connected {
            theme::status_color("done")
        } else {
            k.c.border_strong
        }));

    let queued = s.outbox_len();
    if queued > 0 {
        bar = bar.child(
            el().key("nav-outbox-badge")
                .h(24.0)
                .px(7.0)
                .radius(999.0)
                .center()
                .fill(k.c.layer_01)
                .border(1.0, k.c.border_weak)
                .child(
                    text(format!("{queued} queued"))
                        .font(k.ty.small.mono())
                        .color(k.c.text_muted),
                ),
        );
    }

    if !is_detail && s.view != View::Settings && !s.projects.is_empty() {
        bar = bar.child(
            el().key("nav-project")
                .h(32.0)
                .px(10.0)
                .radius(999.0)
                .center()
                .fill(k.c.layer_01)
                .border(1.0, k.c.border_weak)
                .on_press(|s: &mut AppState| s.cycle_project())
                .child(
                    text(s.active_project_label())
                        .font(k.ty.small_medium.mono())
                        .color(k.c.text_muted),
                ),
        );
    }

    if s.view == View::Issues && s.selected_issue_id.is_none() {
        let cycle_count = s.cycles_for_active_project().len();
        let label = if cycle_count > 0 {
            format!("Cycles {cycle_count}")
        } else {
            "Cycles".to_owned()
        };
        bar = bar.child(
            el()
                .key("nav-cycles")
                .h(32.0)
                .px(10.0)
                .radius(999.0)
                .center()
                .fill(k.c.layer_01)
                .border(1.0, k.c.border_weak)
                .on_press(|s: &mut AppState, tx: &mut Tx| {
                    tx.haptic(Haptic::Selection);
                    s.set_view(View::Cycles);
                })
                .child(
                    text(label)
                        .font(k.ty.small_medium)
                        .color(k.c.text_muted),
                ),
        );
        bar = bar.child(
            el().key("nav-new-issue")
                .size(36.0, 36.0)
                .radius(8.0)
                .center()
                .fill(k.c.layer_01)
                .on_press(|s: &mut AppState| s.open_new_issue())
                .child(icon(&ICON_PLUS, 16.0).color(k.c.text_base)),
        );
    }

    if s.view == View::Documents && s.selected_doc_id.is_none() {
        bar = bar.child(
            el().key("nav-new-doc")
                .size(36.0, 36.0)
                .radius(8.0)
                .center()
                .fill(k.c.layer_01)
                .on_press(|s: &mut AppState| s.create_new_document())
                .child(icon(&ICON_PLUS, 16.0).color(k.c.text_base)),
        );
    }

    if s.view == View::Prs && s.selected_pr_id.is_some() {
        bar = bar
            .child(
                Button::new("Approve")
                    .variant(ButtonVariant::Contrast)
                    .control_size(ControlSize::Small)
                    .icon(&ICON_CHECK)
                    .on_press(|s: &mut AppState| s.submit_pr_verdict("APPROVE"))
                    .build(k)
                    .key("nav-pr-approve"),
            )
            .child(
                Button::new("Squash")
                    .variant(ButtonVariant::Neutral)
                    .control_size(ControlSize::Small)
                    .on_press(|s: &mut AppState| s.merge_selected_pr("squash"))
                    .build(k)
                    .key("nav-pr-merge"),
            );
    }

    if s.view == View::Issues
        && let Some(issue) = s
            .selected_issue_id
            .as_ref()
            .and_then(|id| s.issues.iter().find(|i| &i.id == id))
    {
        let url = share_url(s, &format!("?issue={}", issue.id));
        bar = bar.child(share_button(url, k));
    }

    if s.view == View::Documents
        && let Some(doc) = s
            .selected_doc_id
            .as_ref()
            .and_then(|id| s.documents.iter().find(|d| &d.id == id))
    {
        let url = share_url(s, &format!("?doc={}", doc.id));
        bar = bar.child(share_button(url, k));
    }

    #[cfg(any(target_os = "ios", target_os = "macos"))]
    if s.view == View::Documents
        && let Some(doc) = s
            .selected_doc_id
            .as_ref()
            .and_then(|id| s.documents.iter().find(|d| &d.id == id))
        && doc.format != "markdown"
    {
        let doc_id = doc.id.clone();
        bar = bar.child(
            el().key("nav-doc-browser")
                .size(36.0, 36.0)
                .radius(8.0)
                .center()
                .on_press(move |s: &mut AppState| {
                    s.queue_open_path(&format!("/?doc={doc_id}"));
                })
                .child(icon(&ICON_EXTERNAL, 16.0).color(k.c.text_muted)),
        );
    }

    if s.view == View::Documents
        && let Some(doc) = s
            .selected_doc_id
            .as_ref()
            .and_then(|id| s.documents.iter().find(|d| &d.id == id))
        && doc.format == "markdown"
    {
        let is_edit = s.doc_mode == DocMode::Edit;
        bar = bar.child(
            SegmentedControl::new(&["Read", "Edit"], Some(is_edit as usize))
                .width(Some(112.0))
                .on_pick(|s: &mut AppState, i, _| {
                    s.doc_mode = if i == 1 { DocMode::Edit } else { DocMode::Preview };
                })
                .build(k),
        );
        if is_edit {
            bar = bar.child(
                Button::new("Save")
                    .variant(ButtonVariant::Contrast)
                    .control_size(ControlSize::Small)
                    .on_press(|s: &mut AppState| s.save_document())
                    .build(k)
                    .key("nav-doc-save"),
            );
        }
    }

    if !is_detail && s.view != View::Settings {
        bar = bar.child(
            el().key("nav-quick-jump")
                .size(36.0, 36.0)
                .radius(8.0)
                .center()
                .on_press(|s: &mut AppState| s.open_quick_jump())
                .child(icon(&ICON_SEARCH, 16.0).color(k.c.text_muted)),
        );
        bar = bar.child(
            el().key("nav-refresh")
                .size(36.0, 36.0)
                .radius(8.0)
                .center()
                .on_press(|s: &mut AppState| s.start_sync())
                .child(icon(&ICON_REFRESH, 16.0).color(if s.syncing {
                    k.c.text_faint
                } else {
                    k.c.text_muted
                })),
        );
    }

    bar
}

fn share_url(s: &AppState, query: &str) -> String {
    let base = s.server_url.text.trim().trim_end_matches('/');
    if base.is_empty() {
        format!("/{query}")
    } else {
        format!("{base}/{query}")
    }
}

fn share_button(url: String, k: &Kit) -> El {
    el().key("nav-share")
        .size(36.0, 36.0)
        .radius(8.0)
        .center()
        .on_press(move |s: &mut AppState, tx: &mut Tx| {
            tx.copy(url.clone());
            tx.haptic(Haptic::Selection);
            s.status_message = Some("Link copied".to_owned());
        })
        .child(icon(&ICON_LINK, 16.0).color(k.c.text_muted))
}

fn bottom_tab_bar(s: &AppState, k: &Kit, bottom: f32, left: f32, right: f32) -> El {
    row()
        .w_full()
        .pt(6.0)
        .pb(bottom.max(8.0))
        .pl(left + 8.0)
        .pr(right + 8.0)
        .fill(k.c.bg_base)
        .border_sides([1.0, 0.0, 0.0, 0.0], k.c.border_weak)
        .child(tab_item(
            "tab-issues",
            "Issues",
            &ICON_ISSUES,
            s.view == View::Issues || s.view == View::Cycles,
            View::Issues,
            k,
            false,
        ))
        .child(tab_item(
            "tab-inbox",
            "Inbox",
            &ICON_INBOX,
            s.view == View::Inbox,
            View::Inbox,
            k,
            s.unread_inbox_count() > 0,
        ))
        .child(tab_item("tab-docs", "Docs", &ICON_DOCS, s.view == View::Documents, View::Documents, k, false))
        .child(tab_item("tab-prs", "PRs", &ICON_PRS, s.view == View::Prs, View::Prs, k, false))
        .child(tab_item(
            "tab-settings",
            "Settings",
            &ICON_SETTINGS,
            s.view == View::Settings,
            View::Settings,
            k,
            false,
        ))
}

fn tab_item(
    key: &'static str,
    label: &'static str,
    sym: &'static Icon,
    active: bool,
    target: View,
    k: &Kit,
    dot: bool,
) -> El {
    let tint = if active { k.c.text_base } else { k.c.text_faint };
    let mut icon_row = row()
        .items_center()
        .gap(4.0)
        .child(icon(sym, 17.0).color(tint));
    if dot {
        icon_row = icon_row.child(
            el().key("tab-inbox-dot")
                .size(6.0, 6.0)
                .radius(3.0)
                .fill(theme::status_color("in_review")),
        );
    }
    col()
        .key(key)
        .grow(1.0)
        .h(48.0)
        .center()
        .gap(3.0)
        .on_press(move |s: &mut AppState, tx: &mut Tx| {
            if s.view != target {
                tx.haptic(Haptic::Selection);
                s.set_view(target);
            }
        })
        .child(icon_row)
        .child(text(label).font(k.ty.small).color(tint))
}

fn error_banner(s: &AppState, k: &Kit) -> Option<El> {
    let err = s.error.as_ref()?;
    Some(
        row()
            .w_full()
            .px(14.0)
            .py(8.0)
            .items_center()
            .justify_between()
            .fill(Color::srgba_u8(230, 64, 64, 36))
            .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
            .child(text(err.clone()).font(k.ty.small).color(k.c.text_base).wrap().grow(1.0))
            .child(
                Button::new("Dismiss")
                    .variant(ButtonVariant::Ghost)
                    .control_size(ControlSize::Small)
                    .on_press(|s: &mut AppState| s.error = None)
                    .build(k),
            ),
    )
}

fn issues_tab(s: &AppState, k: &Kit) -> El {
    if let Some(selected_id) = &s.selected_issue_id
        && let Some(issue) = s.issues.iter().find(|i| &i.id == selected_id)
    {
        return issue_detail_view(s, issue, k);
    }

    let filters = row()
        .w_full()
        .px(12.0)
        .py(8.0)
        .gap(6.0)
        .items_center()
        .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
        .child(filter_pill("All", None, s.status_filter.is_none(), k))
        .child(filter_pill(
            "Active",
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
            "Done",
            Some("done"),
            s.status_filter.as_deref() == Some("done"),
            k,
        ));

    let search_bar = row()
        .w_full()
        .px(12.0)
        .py(6.0)
        .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
        .child(
            TextInput::new(&s.search)
                .placeholder("Search issues…")
                .width(None)
                .on_edit(|s: &mut AppState| &mut s.search)
                .build(k)
                .w_full()
                .key("ios-issue-search"),
        );

    let issues = s.filtered_issues();
    let mut list = col()
        .key("ios-issues-list")
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .min_w(0.0)
        .shrink()
        .scroll(ScrollSpec { stick_bottom: false });

    if issues.is_empty() {
        list = list.child(
            col()
                .w_full()
                .min_w(0.0)
                .py(56.0)
                .items_center()
                .gap(10.0)
                .child(text("No issues").font(k.ty.ui_medium).color(k.c.text_muted))
                .child(
                    Button::new("New Issue")
                        .variant(ButtonVariant::Neutral)
                        .icon(&ICON_PLUS)
                        .on_press(|s: &mut AppState| s.open_new_issue())
                        .build(k),
                ),
        );
    } else if s.status_filter.is_none() && s.search.text.trim().is_empty() {
        let group_order = ["in_progress", "in_review", "todo", "backlog", "done", "canceled"];
        for st in group_order {
            let group: Vec<&Issue> = issues.iter().copied().filter(|i| i.status == st).collect();
            if group.is_empty() {
                continue;
            }
            list = list.child(status_group_header(st, group.len(), k));
            for issue in group {
                list = list.child(issue_row(s, issue, k));
            }
        }
    } else {
        for issue in issues {
            list = list.child(issue_row(s, issue, k));
        }
    }

    col().w_full().h_full().min_w(0.0).min_h(0.0).child(filters).child(search_bar).child(list)
}

fn status_group_header(status: &str, count: usize, k: &Kit) -> El {
    row()
        .key(format!("grp-{status}"))
        .w_full()
        .h(28.0)
        .px(14.0)
        .gap(8.0)
        .items_center()
        .fill(k.c.layer_01)
        .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
        .child(el().size(6.0, 6.0).radius(3.0).fill(theme::status_color(status)))
        .child(
            text(status_label(status).to_owned())
                .font(k.ty.small_medium)
                .color(k.c.text_muted),
        )
        .child(
            text(count.to_string())
                .font(k.ty.small.mono())
                .color(k.c.text_faint),
        )
}

fn filter_pill(label: &str, value: Option<&'static str>, active: bool, k: &Kit) -> El {
    el().key(format!("flt-{label}"))
        .h(32.0)
        .px(11.0)
        .radius(999.0)
        .center()
        .fill(if active { k.c.layer_02 } else { Color::TRANSPARENT })
        .border(1.0, if active { k.c.border_base } else { k.c.border_weak })
        .on_press(move |s: &mut AppState| s.status_filter = value.map(str::to_owned))
        .child(
            text(label.to_owned())
                .font(k.ty.small_medium)
                .color(if active { k.c.text_base } else { k.c.text_muted }),
        )
}

fn issue_row(s: &AppState, issue: &Issue, k: &Kit) -> El {
    let id = issue.id.clone();
    let id_lp = issue.id.clone();
    let id_done = issue.id.clone();
    let id_status = issue.id.clone();
    let id_del = issue.id.clone();
    let is_done = issue.status == "done";

    let mut meta = row()
        .gap(8.0)
        .items_center()
        .child(el().size(7.0, 7.0).radius(4.0).fill(theme::status_color(&issue.status)))
        .child(text(issue.identifier.clone()).font(k.ty.small.mono()).color(k.c.text_faint));

    if issue.priority != "none" {
        meta = meta.child(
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

    let content = col()
        .key(format!("iss-{}", issue.id))
        .w_full()
        .min_h(56.0)
        .px(14.0)
        .py(10.0)
        .gap(4.0)
        .fill(k.c.bg_base)
        .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
        .on_press(move |s: &mut AppState| s.open_issue(id.clone()))
        .on_long_press(move |s: &mut AppState, _, tx: &mut Tx| {
            tx.haptic(Haptic::Impact(ImpactStrength::Medium));
            s.cycle_issue_priority_by_id(id_lp.clone());
        })
        .child(meta)
        .child(text(issue.title.clone()).font(k.ty.ui).color(k.c.text_base).wrap());

    SwipeRow::new(
        format!("sw-iss-{}", issue.id),
        format!("iss:{}", issue.id),
        &s.swipe_rows,
        content,
    )
    .surface_fill(k.c.bg_base)
    .leading_full_swipe(true)
    .leading(
        SwipeAction::new("done", if is_done { "Reopen" } else { "Done" })
            .icon(&ICON_CHECK)
            .tone(SwipeActionTone::Success)
            .on_trigger_tx(move |s: &mut AppState, tx: &mut Tx| {
                tx.haptic(Haptic::Notify(HapticOutcome::Success));
                s.toggle_issue_done(id_done.clone());
            }),
    )
    .trailing(
        SwipeAction::new("status", "Status")
            .tone(SwipeActionTone::Info)
            .on_trigger_tx(move |s: &mut AppState, tx: &mut Tx| {
                tx.haptic(Haptic::Selection);
                s.cycle_issue_status_by_id(id_status.clone());
            }),
    )
    .trailing(
        SwipeAction::new("delete", "Delete")
            .danger()
            .on_trigger_tx(move |s: &mut AppState, tx: &mut Tx| {
                tx.haptic(Haptic::Impact(ImpactStrength::Medium));
                s.delete_issue_by_id(id_del.clone());
            }),
    )
    .bind(|s: &mut AppState| &mut s.swipe_rows)
    .build(k)
}

fn issue_detail_view(s: &AppState, issue: &Issue, k: &Kit) -> El {
    let title_style = TextStyle::new(18.0, 600.0).lh(24.0);

    let cycle_label = issue
        .cycle_id
        .as_deref()
        .and_then(|cid| s.cycle_name(cid))
        .unwrap_or_else(|| "No cycle".to_owned());
    let cycle_issue_id = issue.id.clone();
    let cycle_chip = row()
        .key("cycle-chip")
        .h(32.0)
        .px(10.0)
        .radius(999.0)
        .gap(6.0)
        .items_center()
        .fill(k.c.layer_01)
        .border(1.0, k.c.border_weak)
        .on_press(move |s: &mut AppState| s.cycle_issue_cycle_by_id(cycle_issue_id.clone()))
        .child(el().size(6.0, 6.0).radius(3.0).fill(theme::status_color("in_review")))
        .child(
            text(format!("Cycle: {cycle_label}"))
                .font(k.ty.small_medium)
                .color(k.c.text_muted),
        );

    let mut statuses_row1 = row().gap(6.0).items_center();
    let mut statuses_row2 = row().gap(6.0).items_center();
    for (idx, st) in STATUSES.iter().enumerate() {
        let id = issue.id.clone();
        let active = issue.status == *st;
        let pill = el()
            .key(format!("st-{st}"))
            .h(34.0)
            .px(10.0)
            .radius(8.0)
            .center()
            .fill(if active { k.c.layer_02 } else { k.c.layer_01 })
            .border(1.0, if active { k.c.border_base } else { k.c.border_weak })
            .on_press(move |s: &mut AppState| s.update_issue_status(id.clone(), (*st).to_owned()))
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
            );
        if idx < 3 {
            statuses_row1 = statuses_row1.child(pill);
        } else {
            statuses_row2 = statuses_row2.child(pill);
        }
    }

    let mut prios = row().gap(6.0).items_center();
    for pr in PRIORITIES {
        let id = issue.id.clone();
        let active = issue.priority == pr;
        prios = prios.child(
            el().key(format!("pr-{pr}"))
                .h(32.0)
                .px(8.0)
                .radius(8.0)
                .center()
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

    let subs = s.sub_issues(&issue.id);
    let mut sub_section: Option<El> = None;
    if !subs.is_empty() {
        let done = subs.iter().filter(|sub| sub.status == "done").count();
        let total = subs.len();
        let mut sub_col = col()
            .key("sub-issues")
            .w_full()
            .min_w(0.0)
            .gap(6.0)
            .child(
                row()
                    .w_full()
                    .items_center()
                    .justify_between()
                    .child(
                        text("Sub-issues")
                            .font(k.ty.ui_medium)
                            .color(k.c.text_muted),
                    )
                    .child(
                        text(format!("{done}/{total}"))
                            .font(k.ty.small.mono())
                            .color(k.c.text_faint),
                    ),
            );
        for sub in subs {
            let sub_id = sub.id.clone();
            let status = sub.status.clone();
            let identifier = sub.identifier.clone();
            let title = sub.title.clone();
            sub_col = sub_col.child(
                row()
                    .key(format!("sub-issue-{}", sub.id))
                    .w_full()
                    .min_w(0.0)
                    .min_h(38.0)
                    .px(10.0)
                    .py(7.0)
                    .gap(8.0)
                    .items_center()
                    .radius(8.0)
                    .fill(k.c.layer_01)
                    .border(1.0, k.c.border_weak)
                    .on_press(move |s: &mut AppState| s.open_issue(sub_id.clone()))
                    .child(el().size(7.0, 7.0).radius(4.0).fill(theme::status_color(&status)))
                    .child(
                        text(identifier)
                            .font(k.ty.small.mono())
                            .color(k.c.text_faint),
                    )
                    .child(
                        text(title)
                            .font(k.ty.small)
                            .color(k.c.text_base)
                            .grow(1.0)
                            .min_w(0.0)
                            .wrap(),
                    ),
            );
        }
        sub_section = Some(sub_col);
    }

    let rels: Vec<&IssueRelation> = s
        .relations
        .iter()
        .filter(|rel| rel.source_issue_id == issue.id || rel.target_issue_id == issue.id)
        .collect();
    let mut rel_section: Option<El> = None;
    if !rels.is_empty() {
        let mut rel_col = col()
            .key("relations")
            .w_full()
            .min_w(0.0)
            .gap(6.0)
            .child(
                text("Relations")
                    .font(k.ty.ui_medium)
                    .color(k.c.text_muted),
            );
        for rel in rels {
            let blocked_by_kind = rel.kind == "blocked_by";
            let (label, target_id) = if blocked_by_kind {
                if rel.source_issue_id == issue.id {
                    ("Blocked by", rel.target_issue_id.clone())
                } else {
                    ("Blocks", rel.source_issue_id.clone())
                }
            } else if rel.source_issue_id == issue.id {
                ("Blocks", rel.target_issue_id.clone())
            } else {
                ("Blocked by", rel.source_issue_id.clone())
            };
            let target_label = s
                .issues
                .iter()
                .find(|candidate| candidate.id == target_id)
                .map(|candidate| format!("{} {}", candidate.identifier, candidate.title))
                .unwrap_or_else(|| target_id.clone());
            let open_id = target_id.clone();
            rel_col = rel_col.child(
                row()
                    .key(format!("rel-{}", rel.id))
                    .w_full()
                    .min_w(0.0)
                    .px(10.0)
                    .py(7.0)
                    .gap(8.0)
                    .items_center()
                    .radius(8.0)
                    .fill(k.c.layer_01)
                    .border(1.0, k.c.border_weak)
                    .on_press(move |s: &mut AppState| s.open_issue(open_id.clone()))
                    .child(
                        text(label.to_owned())
                            .font(k.ty.small_medium)
                            .color(k.c.text_muted),
                    )
                    .child(
                        text(target_label)
                            .font(k.ty.small)
                            .color(k.c.text_base)
                            .grow(1.0)
                            .min_w(0.0)
                            .wrap(),
                    ),
            );
        }
        rel_section = Some(rel_col);
    }

    let mut comments = col().w_full().min_w(0.0).gap(8.0);
    if s.loading_detail {
        comments = comments.child(text("Loading…").font(k.ty.small).color(k.c.text_faint));
    } else {
        for c in &s.selected_issue_comments {
            comments = comments.child(
                col()
                    .w_full()
                    .min_w(0.0)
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
                .key("ios-comment-input"),
        )
        .child(
            Button::new("Send")
                .variant(ButtonVariant::Neutral)
                .on_press(|s: &mut AppState| s.submit_comment())
                .build(k)
                .key("ios-comment-send"),
        );

    let mut detail = col()
        .w_full()
        .min_w(0.0)
        .padding(16.0)
        .gap(14.0)
        .child(text(issue.title.clone()).font(title_style).color(k.c.text_base).wrap())
        .child(cycle_chip)
        .child(col().gap(6.0).child(statuses_row1).child(statuses_row2))
        .child(prios)
        .child(el().w_full().h(1.0).fill(k.c.border_weak))
        .child(body_el);

    if let Some(subs_el) = sub_section {
        detail = detail.child(el().w_full().h(1.0).fill(k.c.border_weak)).child(subs_el);
    }
    if let Some(rels_el) = rel_section {
        detail = detail.child(el().w_full().h(1.0).fill(k.c.border_weak)).child(rels_el);
    }

    detail = detail
        .child(el().w_full().h(1.0).fill(k.c.border_weak))
        .child(text("Comments").font(k.ty.ui_medium).color(k.c.text_muted))
        .child(comments)
        .child(composer);

    col()
        .key("ios-issue-detail")
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .min_w(0.0)
        .shrink()
        .scroll(ScrollSpec { stick_bottom: false })
        .child(detail)
}

fn documents_tab(s: &AppState, k: &Kit) -> El {
    if let Some(doc_id) = &s.selected_doc_id
        && let Some(doc) = s.documents.iter().find(|d| &d.id == doc_id)
    {
        return document_detail_view(s, doc, k);
    }

    let docs = s.filtered_documents();
    let mut list = col()
        .key("ios-docs-list")
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .min_w(0.0)
        .shrink()
        .scroll(ScrollSpec { stick_bottom: false });

    if docs.is_empty() {
        list = list.child(
            col()
                .w_full()
                .py(56.0)
                .center()
                .child(text("No documents").font(k.ty.ui).color(k.c.text_faint)),
        );
    } else {
        for doc in docs {
            let id = doc.id.clone();
            let sym = if doc.format == "markdown" { &ICON_DOCS } else { &ICON_GLOBE };
            let mut r = row()
                .key(format!("doc-{}", doc.id))
                .w_full()
                .min_h(52.0)
                .px(14.0)
                .py(10.0)
                .gap(10.0)
                .items_center()
                .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
                .on_press(move |s: &mut AppState| s.open_document(id.clone()))
                .child(icon(sym, 16.0).color(k.c.text_muted))
                .child(
                    col()
                        .grow(1.0)
                        .min_w(0.0)
                        .shrink()
                        .gap(2.0)
                        .child(text(doc.title.clone()).font(k.ty.ui).color(k.c.text_base).wrap())
                        .child(text(format!("/{}", doc.slug)).font(k.ty.small.mono()).color(k.c.text_faint)),
                );
            if doc.format != "markdown" {
                r = r.child(
                    el().px(6.0)
                        .py(2.0)
                        .radius(6.0)
                        .fill(k.c.layer_01)
                        .child(
                            text(doc.format.to_uppercase())
                                .font(k.ty.small.mono())
                                .color(k.c.text_muted),
                        ),
                );
            }
            let id_del = doc.id.clone();
            let sw = SwipeRow::new(
                format!("sw-doc-{}", doc.id),
                format!("doc:{}", doc.id),
                &s.swipe_rows,
                r.fill(k.c.bg_base),
            )
            .surface_fill(k.c.bg_base)
            .trailing(
                SwipeAction::new("delete", "Delete")
                    .danger()
                    .on_trigger_tx(move |s: &mut AppState, tx: &mut Tx| {
                        tx.haptic(Haptic::Impact(ImpactStrength::Medium));
                        s.delete_document_by_id(id_del.clone());
                    }),
            )
            .bind(|s: &mut AppState| &mut s.swipe_rows)
            .build(k);
            list = list.child(sw);
        }
    }

    list
}

fn document_detail_view(s: &AppState, doc: &Document, k: &Kit) -> El {
    let title_style = TextStyle::new(18.0, 600.0).lh(24.0);

    if doc.format != "markdown" {
        #[cfg(any(target_os = "ios", target_os = "macos"))]
        {
            let mut root = col()
                .key(format!("ios-doc-webview-{}", doc.id))
                .w_full()
                .grow(1.0)
                .min_h(0.0)
                .min_w(0.0)
                .shrink();
            if s.doc_html_loading {
                root = root.child(
                    row()
                        .key("ios-doc-html-loading")
                        .w_full()
                        .px(14.0)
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
        #[cfg(not(any(target_os = "ios", target_os = "macos")))]
        {
            let doc_id = doc.id.clone();
            let size = format_bytes(doc.byte_size);
            let meta = if size.is_empty() {
                format!("/{} · {}", doc.slug, doc.format.to_uppercase())
            } else {
                format!("/{} · {} · {}", doc.slug, doc.format.to_uppercase(), size)
            };
            return col()
                .w_full()
                .h_full()
                .center()
                .gap(12.0)
                .padding(24.0)
                .child(icon(&ICON_GLOBE, 28.0).color(k.c.text_muted))
                .child(text(doc.title.clone()).font(title_style).color(k.c.text_base).wrap())
                .child(text(meta).font(k.ty.small.mono()).color(k.c.text_faint))
                .child(
                    Button::new("Open in Safari")
                        .variant(ButtonVariant::Contrast)
                        .icon(&ICON_EXTERNAL)
                        .on_press(move |s: &mut AppState| {
                            s.queue_open_path(&format!("/?doc={doc_id}"));
                        })
                        .build(k),
                );
        }
    }

    if s.doc_mode == DocMode::Edit {
        return col()
            .w_full()
            .h_full()
            .padding(14.0)
            .gap(10.0)
            .child(
                TextInput::new(&s.doc_title_edit)
                    .placeholder("Title")
                    .width(None)
                    .on_edit(|s: &mut AppState| &mut s.doc_title_edit)
                    .build(k)
                    .w_full()
                    .key("ios-doc-title"),
            )
            .child(
                TextArea::new(&s.doc_body_edit)
                    .placeholder("Write Markdown…")
                    .return_inserts_newline(true)
                    .on_edit(|s: &mut AppState| &mut s.doc_body_edit)
                    .build(k)
                    .w_full()
                    .grow(1.0)
                    .key("ios-doc-body"),
            );
    }

    let content = col()
        .w_full()
        .min_w(0.0)
        .px(16.0)
        .py(16.0)
        .gap(12.0)
        .child(text(doc.title.clone()).font(title_style).color(k.c.text_base).wrap())
        .child(
            col()
                .w_full()
                .min_w(0.0)
                .child(Markdown::new(&doc.body_md).scroll_wide(true).build(k)),
        );

    col()
        .key(format!("ios-doc-detail-scroll-{}", doc.id))
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .min_w(0.0)
        .shrink()
        .scroll(ScrollSpec { stick_bottom: false })
        .child(content)
}

fn prs_tab(s: &AppState, k: &Kit) -> El {
    if s.selected_pr_id.is_some() {
        if s.loading_pr {
            return col()
                .w_full()
                .h_full()
                .center()
                .child(text("Loading diff…").font(k.ty.ui).color(k.c.text_faint));
        }
        return DiffView::new(|s: &AppState| &s.pr_diff, |s: &mut AppState| &mut s.pr_diff)
            .fold_row(FoldRow::Summary)
            .build(s, k);
    }

    let prs = s.filtered_prs();
    let mut list = col()
        .key("ios-prs-list")
        .w_full()
        .h_full()
        .min_h(0.0)
        .min_w(0.0)
        .shrink()
        .scroll(ScrollSpec { stick_bottom: false });

    if prs.is_empty() {
        list = list.child(
            col()
                .w_full()
                .py(56.0)
                .center()
                .child(text("No pull requests").font(k.ty.ui).color(k.c.text_faint)),
        );
    } else {
        for pr in prs {
            list = list.child(pr_row(s, pr, k));
        }
    }

    list
}

fn pr_row(s: &AppState, pr: &PullRequest, k: &Kit) -> El {
    let id = pr.id.clone();
    let id_approve = pr.id.clone();
    let content = col()
        .key(format!("pr-{}", pr.id))
        .w_full()
        .min_h(58.0)
        .px(14.0)
        .py(10.0)
        .gap(4.0)
        .fill(k.c.bg_base)
        .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
        .on_press(move |s: &mut AppState| s.open_pr(id.clone()))
        .child(
            row()
                .gap(8.0)
                .items_center()
                .child(el().size(7.0, 7.0).radius(4.0).fill(theme::ci_color(&pr.ci_status)))
                .child(
                    text(format!("#{}", pr.github_number))
                        .font(k.ty.small.mono())
                        .color(k.c.text_faint),
                )
                .child(
                    text(format!("{} → {}", pr.head_ref, pr.base_ref))
                        .font(k.ty.small.mono())
                        .color(k.c.text_faint)
                        .grow(1.0)
                        .min_w(0.0)
                        .truncate_fade(),
                )
                .child(text(pr.state.clone()).font(k.ty.small).color(k.c.text_muted)),
        )
        .child(text(pr.title.clone()).font(k.ty.ui).color(k.c.text_base).wrap());

    SwipeRow::new(
        format!("sw-pr-{}", pr.id),
        format!("pr:{}", pr.id),
        &s.swipe_rows,
        content,
    )
    .surface_fill(k.c.bg_base)
    .leading(
        SwipeAction::new("approve", "Approve")
            .icon(&ICON_CHECK)
            .tone(SwipeActionTone::Success)
            .on_trigger_tx(move |s: &mut AppState, tx: &mut Tx| {
                tx.haptic(Haptic::Notify(HapticOutcome::Success));
                s.approve_pr_by_id(id_approve.clone());
            }),
    )
    .bind(|s: &mut AppState| &mut s.swipe_rows)
    .build(k)
}

fn inbox_tab(s: &AppState, k: &Kit) -> El {
    let unread = s.unread_inbox_count();
    let header = row()
        .key("inbox-header")
        .w_full()
        .px(14.0)
        .py(10.0)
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
        .key("ios-inbox-list")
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
                .min_w(0.0)
                .py(56.0)
                .items_center()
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
            list = list.child(inbox_row(s, item, k));
        }
    }

    col()
        .w_full()
        .h_full()
        .min_h(0.0)
        .min_w(0.0)
        .child(header)
        .child(list)
}

fn inbox_kind_label(kind: &str) -> String {
    match kind {
        "review_requested" => "REVIEW".to_owned(),
        other => other.replace('_', " ").to_uppercase(),
    }
}

fn inbox_row(s: &AppState, item: &InboxItem, k: &Kit) -> El {
    let read = item.read_at.is_some();
    let item_open = item.clone();
    let id_read = item.id.clone();
    let id_dismiss = item.id.clone();

    let mut meta = row().gap(6.0).items_center();
    if !read {
        meta = meta.child(
            el().key(format!("inbox-dot-{}", item.id))
                .size(7.0, 7.0)
                .radius(4.0)
                .fill(theme::status_color("in_review")),
        );
    }
    meta = meta
        .child(
            text(inbox_kind_label(&item.kind))
                .font(k.ty.small.mono())
                .color(k.c.text_faint),
        )
        .child(
            text(item.entity_type.to_uppercase())
                .font(k.ty.small.mono())
                .color(k.c.text_faint),
        );

    let title_style = if read { k.ty.ui } else { k.ty.ui_medium };
    let content = col()
        .key(format!("inbox-{}", item.id))
        .w_full()
        .min_w(0.0)
        .min_h(64.0)
        .px(14.0)
        .py(10.0)
        .gap(4.0)
        .fill(if read { k.c.bg_base } else { k.c.layer_01 })
        .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
        .on_press(move |s: &mut AppState| s.open_inbox_item(&item_open))
        .child(meta)
        .child(
            text(item.title.clone())
                .font(title_style)
                .color(k.c.text_base)
                .wrap(),
        )
        .child(
            text(item.body.clone())
                .font(k.ty.small)
                .color(k.c.text_muted)
                .wrap(),
        );

    SwipeRow::new(
        format!("sw-inbox-{}", item.id),
        format!("inbox:{}", item.id),
        &s.swipe_rows,
        content,
    )
    .surface_fill(k.c.bg_base)
    .trailing(
        SwipeAction::new("read", "Read")
            .icon(&ICON_CHECK)
            .tone(SwipeActionTone::Info)
            .on_trigger_tx(move |s: &mut AppState, tx: &mut Tx| {
                tx.haptic(Haptic::Selection);
                s.mark_inbox_read(id_read.clone());
            }),
    )
    .trailing(
        SwipeAction::new("dismiss", "Dismiss")
            .danger()
            .on_trigger_tx(move |s: &mut AppState, tx: &mut Tx| {
                tx.haptic(Haptic::Impact(ImpactStrength::Light));
                s.dismiss_inbox_item(id_dismiss.clone());
            }),
    )
    .bind(|s: &mut AppState| &mut s.swipe_rows)
    .build(k)
}

fn quick_jump_modal(s: &AppState, k: &Kit, top: f32, bottom: f32) -> El {
    let q = s.quick_jump_query.text.trim().to_lowercase();
    let matches = |value: &str| q.is_empty() || value.to_lowercase().contains(&q);
    let mut rows = col().w_full().min_w(0.0).gap(2.0);
    let mut shown = 0usize;

    if s.searching {
        rows = rows.child(
            row()
                .key("qj-searching")
                .w_full()
                .py(6.0)
                .center()
                .child(
                    text("Searching…")
                        .font(k.ty.small)
                        .color(k.c.text_faint),
                ),
        );
    }

    for issue in s
        .issues
        .iter()
        .filter(|issue| matches(&format!("{} {}", issue.identifier, issue.title)))
        .take(6)
    {
        shown += 1;
        let id = issue.id.clone();
        rows = rows.child(
            row()
                .key(format!("qj-issue-{}", issue.id))
                .w_full()
                .min_w(0.0)
                .h(36.0)
                .px(8.0)
                .radius(6.0)
                .gap(8.0)
                .items_center()
                .on_press(move |s: &mut AppState| {
                    s.close_quick_jump();
                    s.set_view(View::Issues);
                    s.open_issue(id.clone());
                })
                .child(
                    text(issue.identifier.clone())
                        .font(k.ty.small.mono())
                        .color(k.c.text_faint),
                )
                .child(
                    text(issue.title.clone())
                        .font(k.ty.ui)
                        .color(k.c.text_base)
                        .grow(1.0)
                        .min_w(0.0)
                        .truncate_fade(),
                ),
        );
    }

    for doc in s
        .documents
        .iter()
        .filter(|doc| matches(&format!("{} {}", doc.slug, doc.title)))
        .take(4)
    {
        shown += 1;
        let id = doc.id.clone();
        rows = rows.child(
            row()
                .key(format!("qj-doc-{}", doc.id))
                .w_full()
                .min_w(0.0)
                .h(36.0)
                .px(8.0)
                .radius(6.0)
                .gap(8.0)
                .items_center()
                .on_press(move |s: &mut AppState| {
                    s.close_quick_jump();
                    s.set_view(View::Documents);
                    s.open_document(id.clone());
                })
                .child(icon(&ICON_DOCS, 14.0).color(k.c.text_faint))
                .child(
                    text(doc.title.clone())
                        .font(k.ty.ui)
                        .color(k.c.text_base)
                        .grow(1.0)
                        .min_w(0.0)
                        .truncate_fade(),
                ),
        );
    }

    for pr in s
        .pull_requests
        .iter()
        .filter(|pr| matches(&format!("#{} {}", pr.github_number, pr.title)))
        .take(4)
    {
        shown += 1;
        let id = pr.id.clone();
        rows = rows.child(
            row()
                .key(format!("qj-pr-{}", pr.id))
                .w_full()
                .min_w(0.0)
                .h(36.0)
                .px(8.0)
                .radius(6.0)
                .gap(8.0)
                .items_center()
                .on_press(move |s: &mut AppState| {
                    s.close_quick_jump();
                    s.set_view(View::Prs);
                    s.open_pr(id.clone());
                })
                .child(icon(&ICON_PRS, 14.0).color(k.c.text_faint))
                .child(
                    text(pr.title.clone())
                        .font(k.ty.ui)
                        .color(k.c.text_base)
                        .grow(1.0)
                        .min_w(0.0)
                        .truncate_fade(),
                ),
        );
    }

    if !s.search_results.is_empty() {
        rows = rows.child(
            row()
                .w_full()
                .pt(6.0)
                .pb(2.0)
                .child(
                    text("Workspace search")
                        .font(k.ty.small_medium)
                        .color(k.c.text_muted),
                ),
        );
    }
    for (idx, hit) in s.search_results.iter().enumerate() {
        shown += 1;
        let hit_clone = hit.clone();
        let snippet = if hit.snippet.trim().is_empty() {
            hit.identifier.clone()
        } else {
            hit.snippet.clone()
        };
        rows = rows.child(
            row()
                .key(format!("qj-hit-{idx}"))
                .w_full()
                .min_w(0.0)
                .min_h(40.0)
                .px(8.0)
                .py(6.0)
                .radius(6.0)
                .gap(8.0)
                .items_center()
                .fill(k.c.layer_01)
                .on_press(move |s: &mut AppState| s.open_search_hit(&hit_clone))
                .child(icon(&ICON_SEARCH, 13.0).color(k.c.text_faint))
                .child(
                    col()
                        .grow(1.0)
                        .min_w(0.0)
                        .gap(2.0)
                        .child(
                            text(hit.title.clone())
                                .font(k.ty.ui)
                                .color(k.c.text_base)
                                .wrap(),
                        )
                        .child(
                            text(snippet)
                                .font(k.ty.small)
                                .color(k.c.text_muted)
                                .wrap(),
                        ),
                ),
        );
    }

    if shown == 0 && !s.searching {
        let msg = if q.is_empty() {
            "Type to search issues, docs, and PRs"
        } else {
            "No matching issues, docs, or PRs"
        };
        rows = rows.child(
            row()
                .w_full()
                .py(20.0)
                .center()
                .child(text(msg).font(k.ty.small).color(k.c.text_faint)),
        );
    }

    let results = col()
        .key("quick-jump-results")
        .w_full()
        .min_w(0.0)
        .min_h(0.0)
        .shrink()
        .max_h(330.0)
        .scroll(ScrollSpec { stick_bottom: false })
        .child(rows);

    let sheet = col()
        .key("quick-jump-modal")
        .w_full()
        .padding(12.0)
        .gap(10.0)
        .radius(14.0)
        .fill(k.c.layer_01)
        .border(1.0, k.c.border_base)
        .child(
            row()
                .w_full()
                .items_center()
                .justify_between()
                .child(
                    text("Quick Jump")
                        .font(k.ty.ui_medium)
                        .color(k.c.text_base),
                )
                .child(
                    Button::new("Close")
                        .variant(ButtonVariant::Ghost)
                        .control_size(ControlSize::Small)
                        .on_press(|s: &mut AppState| s.close_quick_jump())
                        .build(k)
                        .key("quick-jump-close"),
                ),
        )
        .child(
            TextInput::new(&s.quick_jump_query)
                .placeholder("Search issues, docs, PRs…")
                .width(None)
                .on_edit(|s: &mut AppState| {
                    s.run_workspace_search();
                    &mut s.quick_jump_query
                })
                .build(k)
                .w_full()
                .key("quick-jump-input"),
        )
        .child(results);

    el().key("quick-jump-scrim")
        .absolute(0.0, 0.0)
        .w_full()
        .h_full()
        .pt(top + 40.0)
        .pb(bottom + 16.0)
        .px(14.0)
        .center()
        .fill(Color::srgba_u8(0, 0, 0, 180))
        .on_press(|s: &mut AppState| s.close_quick_jump())
        .child(sheet)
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

fn cycles_tab(s: &AppState, k: &Kit) -> El {
    let cycles = s.cycles_for_active_project();
    let mut list = col().key("ios-cycles-list").w_full().min_w(0.0).gap(10.0);
    if cycles.is_empty() {
        list = list.child(
            col()
                .w_full()
                .py(24.0)
                .items_center()
                .gap(4.0)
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
            .min_w(0.0)
            .padding(14.0)
            .gap(10.0)
            .radius(12.0)
            .fill(k.c.layer_01)
            .border(1.0, k.c.border_weak)
            .child(
                row()
                    .w_full()
                    .min_w(0.0)
                    .gap(8.0)
                    .items_center()
                    .justify_between()
                    .child(
                        text(cycle.name.clone())
                            .font(k.ty.ui_medium)
                            .color(k.c.text_base)
                            .grow(1.0)
                            .min_w(0.0),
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
            )
            .child(
                row()
                    .key(format!("cycle-progress-{}", cycle.id))
                    .w_full()
                    .min_w(0.0)
                    .gap(8.0)
                    .items_center()
                    .child(cycle_progress_bar(done, total, k).grow(1.0))
                    .child(
                        text(format!("{done}/{total} issues"))
                            .font(k.ty.small.mono())
                            .color(k.c.text_muted),
                    ),
            );
        if show_rollover {
            let rollover_id = cycle.id.clone();
            card = card.child(
                Button::new("Rollover")
                    .variant(ButtonVariant::Neutral)
                    .control_size(ControlSize::Small)
                    .on_press(move |s: &mut AppState, tx: &mut Tx| {
                        tx.haptic(Haptic::Impact(ImpactStrength::Light));
                        s.rollover_cycle_by_id(rollover_id.clone());
                    })
                    .build(k)
                    .key(format!("cycle-rollover-{}", cycle.id)),
            );
        }
        list = list.child(card);
    }

    let form = col()
        .key("cycle-new-form")
        .w_full()
        .min_w(0.0)
        .padding(14.0)
        .gap(10.0)
        .radius(12.0)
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
            TextInput::new(&s.new_cycle_start)
                .placeholder("Starts (2026-12-22T09:00:00Z)")
                .width(None)
                .on_edit(|s: &mut AppState| &mut s.new_cycle_start)
                .build(k)
                .w_full()
                .key("cycle-new-start"),
        )
        .child(
            TextInput::new(&s.new_cycle_end)
                .placeholder("Ends (2027-01-05T09:00:00Z)")
                .width(None)
                .on_edit(|s: &mut AppState| &mut s.new_cycle_end)
                .on_submit(|s: &mut AppState, _| s.create_cycle_from_form())
                .build(k)
                .w_full()
                .key("cycle-new-end"),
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

    col()
        .key("ios-cycles-scroll")
        .w_full()
        .h_full()
        .min_h(0.0)
        .min_w(0.0)
        .shrink()
        .scroll(ScrollSpec { stick_bottom: false })
        .child(
            col()
                .w_full()
                .min_w(0.0)
                .padding(14.0)
                .gap(12.0)
                .child(list)
                .child(form),
        )
}

fn settings_tab(s: &AppState, k: &Kit) -> El {
    let mut card = col()
        .w_full()
        .padding(16.0)
        .gap(14.0)
        .radius(12.0)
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
                        .key("ios-cfg-url"),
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
                        .key("ios-cfg-token"),
                ),
        )
        .child(
            Button::new("Save & Sync")
                .variant(ButtonVariant::Contrast)
                .on_press(|s: &mut AppState| s.save_settings_and_sync())
                .build(k)
                .w_full()
                .key("ios-cfg-save"),
        );

    if let Some(msg) = &s.status_message {
        card = card.child(text(msg.clone()).font(k.ty.small).color(k.c.text_faint));
    }

    let mut content = col()
        .w_full()
        .min_w(0.0)
        .padding(16.0)
        .gap(12.0)
        .child(card);

    #[cfg(not(target_arch = "wasm32"))]
    {
        let mut outbox_card = col()
            .key("ios-outbox-card")
            .w_full()
            .min_w(0.0)
            .padding(16.0)
            .gap(10.0)
            .radius(12.0)
            .fill(k.c.layer_01)
            .border(1.0, k.c.border_weak)
            .child(
                text("Offline Outbox")
                    .font(k.ty.ui_medium)
                    .color(k.c.text_base),
            );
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
                        .key(format!("ios-outbox-item-{idx}"))
                        .w_full()
                        .min_w(0.0)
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
                        .key("ios-outbox-retry"),
                )
                .child(
                    Button::new("Clear Queue")
                        .variant(ButtonVariant::Ghost)
                        .control_size(ControlSize::Small)
                        .on_press(|s: &mut AppState| s.clear_outbox())
                        .build(k)
                        .key("ios-outbox-clear"),
                ),
        );
        content = content.child(outbox_card);
    }

    col()
        .key("ios-settings-scroll")
        .w_full()
        .h_full()
        .min_h(0.0)
        .min_w(0.0)
        .shrink()
        .scroll(ScrollSpec { stick_bottom: false })
        .child(content)
}

fn new_issue_sheet(s: &AppState, k: &Kit, top: f32, bottom: f32) -> El {
    let mut prios = row().gap(6.0).items_center();
    for pr in PRIORITIES {
        let active = s.new_issue_priority == pr;
        prios = prios.child(
            el().key(format!("ni-pr-{pr}"))
                .h(32.0)
                .px(8.0)
                .radius(8.0)
                .center()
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

    let grabber = row()
        .key("ios-sheet-grabber")
        .w_full()
        .py(4.0)
        .center()
        .on_drag(|s: &mut AppState, d: &mut Drag, tx: &mut Tx| {
            if d.phase == Phase::Up && d.dy > 52.0 {
                tx.haptic(Haptic::Impact(ImpactStrength::Light));
                s.close_new_issue();
            }
        })
        .child(el().size(36.0, 4.0).radius(2.0).fill(k.c.border_strong));

    let card = col()
        .w_full()
        .padding(16.0)
        .gap(12.0)
        .radius(14.0)
        .fill(k.c.layer_01)
        .border(1.0, k.c.border_base)
        .child(grabber)
        .child(text("New Issue").font(k.ty.ui_medium).color(k.c.text_base))
        .child(
            TextInput::new(&s.new_issue_title)
                .placeholder("Issue title")
                .width(None)
                .on_edit(|s: &mut AppState| &mut s.new_issue_title)
                .on_submit(|s: &mut AppState, _| s.submit_new_issue())
                .build(k)
                .w_full()
                .key("ios-ni-title"),
        )
        .child(
            TextArea::new(&s.new_issue_body)
                .placeholder("Description…")
                .return_inserts_newline(true)
                .on_edit(|s: &mut AppState| &mut s.new_issue_body)
                .build(k)
                .w_full()
                .h(110.0)
                .key("ios-ni-body"),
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
                        .on_press(|s: &mut AppState| s.new_issue_open = false)
                        .build(k),
                )
                .child(
                    Button::new("Create")
                        .variant(ButtonVariant::Contrast)
                        .on_press(|s: &mut AppState| s.submit_new_issue())
                        .build(k),
                ),
        );

    col()
        .key("ios-new-issue-sheet")
        .absolute(0.0, 0.0)
        .w_full()
        .h_full()
        .pt(top + 24.0)
        .pb(bottom + 16.0)
        .px(14.0)
        .center()
        .fill(Color::srgba_u8(0, 0, 0, 180))
        .child(card)
}
