#![deny(unsafe_code)]

mod view;

use rune::{App, AppSpec, Tx};
use triathlon_core::state::AppState;

pub fn app() -> App<AppState> {
    let spec = AppSpec::<AppState> {
        setup: Some(|s: &mut AppState, waker| s.set_waker(waker)),
        poll: Some(|s: &mut AppState, _, tx: &mut Tx| {
            let mut changed = s.poll_events();
            if let Some(url) = s.pending_open_url.take() {
                let _ = tx.open_url(&url);
                changed = true;
            }
            #[cfg(any(target_os = "ios", target_os = "macos"))]
            if let Some(html) = s.take_pending_webview_html() {
                if !triathlon_core::apple_webview::load_html_into_native_view(&s.doc_webview, &html) {
                    s.mark_doc_webview_dirty();
                }
                changed = true;
            }
            changed
        }),
        scenes: &[("demo", |s: &mut AppState| s.apply_demo_scene())],
        ..AppSpec::new("Triathlon", (393.0, 852.0), AppState::new, view::view)
    };

    let app = App::new(spec);
    let handle = app.handle();

    app.on_ready(move |_| {
        handle.update(|s, tx| {
            tx.instant();
            if s.has_credentials() {
                s.start_sync();
                s.start_realtime();
            }
        });
    })
}

pub fn start() {
    app().run();
}

#[cfg(target_os = "ios")]
#[allow(unsafe_code)]
#[unsafe(no_mangle)]
pub extern "C" fn triathlon_ios_create_view() -> *mut std::ffi::c_void {
    rune::ios::view_app(app())
}

#[cfg(test)]
mod tests {
    use super::*;
    use rune::{Env, Runtime};
    use triathlon_core::state::View;

    #[test]
    fn ios_demo_scene_renders_with_safe_area_and_switches_tabs() {
        let mut state = AppState::new();
        state.apply_demo_scene();
        let mut rt = Runtime::new(state, view::view, (393.0, 852.0), Env::new(true, 3.0));
        rt.set_safe_area([59.0, 0.0, 34.0, 0.0]);
        rt.frame(0.0);

        assert!(rt.find("tab-issues").is_some());
        assert!(rt.find("tab-inbox").is_some());
        assert!(rt.find("tab-docs").is_some());
        assert!(rt.find("tab-prs").is_some());
        assert!(rt.find("iss-iss-1").is_some());

        let (x, y) = rt.find("tab-docs").expect("docs tab present");
        rt.pointer_down(x, y);
        rt.pointer_up(x, y);
        rt.frame(1.0 / 60.0);
        assert_eq!(rt.state.view, View::Documents);
        assert!(rt.find("doc-doc-1").is_some());
    }

    #[test]
    fn ios_document_detail_scales_to_viewport_and_scrolls() {
        let mut state = AppState::new();
        state.apply_demo_scene();
        if let Some(doc) = state.documents.iter_mut().find(|d| d.id == "doc-1") {
            doc.title =
                "Very Long Document Title That Should Truncate Cleanly On Narrow iPhone Screens"
                    .to_owned();
            let mut long_md = String::from(
                "# Long Architecture Specification\n\n| Column One | Column Two | Column Three | Column Four | Column Five | Column Six |\n|---|---|---|---|---|---|\n| alpha-value | beta-value | gamma-value | delta-value | epsilon-value | zeta-value |\n\n",
            );
            for idx in 1..=35 {
                long_md.push_str(&format!(
                    "## Section {idx}\n\nThis is paragraph {idx} of a long document with enough content to overflow an iPhone viewport vertically and wrap cleanly across the narrow 393pt width.\n\n"
                ));
            }
            doc.body_md = long_md;
        }
        state.view = View::Documents;
        state.open_document("doc-1".to_owned());

        let mut rt = Runtime::new(state, view::view, (393.0, 852.0), Env::new(true, 3.0));
        rt.set_safe_area([59.0, 0.0, 34.0, 0.0]);
        rt.frame(0.0);

        let scroll_key = "ios-doc-detail-scroll-doc-1";
        rt.update(move |_, tx| tx.scroll_to_instant(scroll_key, 0.0, 400.0));
        rt.frame(1.0 / 60.0);

        let node = rt
            .elements()
            .into_iter()
            .find(|e| e.key.as_deref() == Some(scroll_key))
            .expect("document scroll node present");
        let (_, offset_y) = rt
            .scroll_offset_f64(scroll_key)
            .expect("document scroll offset present");
        assert!(
            offset_y > 100.0,
            "expected document to scroll vertically, got offset.y = {offset_y}"
        );
        let width = node.rect[2];
        assert!(
            width <= 393.5,
            "expected document container width <= 393.5, got {width}"
        );
    }

    #[test]
    fn ios_gestures_navigation_and_swipe_rows_render() {
        let mut state = AppState::new();
        state.apply_demo_scene();
        let mut rt = Runtime::new(state, view::view, (393.0, 852.0), Env::new(true, 3.0));
        rt.set_safe_area([59.0, 0.0, 34.0, 0.0]);
        rt.frame(0.0);

        assert!(rt.find("sw-iss-iss-1").is_some());

        // Step across tabs and open/pop a detail view via gesture helpers
        assert!(rt.state.step_view(1));
        assert_eq!(rt.state.view, View::Inbox);
        rt.invalidate();
        rt.frame(1.0 / 60.0);
        assert!(rt.find("sw-inbox-inb-1").is_some());

        assert!(rt.state.step_view(1));
        assert_eq!(rt.state.view, View::Documents);
        rt.invalidate();
        rt.frame(1.0 / 60.0);
        assert!(rt.find("sw-doc-doc-1").is_some());

        rt.state.open_document("doc-1".to_owned());
        assert!(rt.state.go_back());
        assert!(rt.state.selected_doc_id.is_none());

        assert!(rt.state.step_view(1));
        assert_eq!(rt.state.view, View::Prs);
        rt.invalidate();
        rt.frame(1.0 / 60.0);
        assert!(rt.find("sw-pr-pr-1").is_some());
    }

    #[test]
    fn ios_inbox_tab_renders_unread_dot_and_opens_linked_issue() {
        let mut state = AppState::new();
        state.apply_demo_scene();
        assert_eq!(state.unread_inbox_count(), 2);
        state.set_view(View::Inbox);

        let mut rt = Runtime::new(state, view::view, (393.0, 852.0), Env::new(true, 3.0));
        rt.set_safe_area([59.0, 0.0, 34.0, 0.0]);
        rt.frame(0.0);

        assert!(rt.find("tab-inbox").is_some());
        assert!(rt.find("tab-inbox-dot").is_some());
        assert!(rt.find("inbox-inb-1").is_some());
        assert!(rt.find("inbox-mark-all").is_some());

        let (x, y) = rt.find("inbox-inb-1").expect("inbox row present");
        rt.pointer_down(x, y);
        rt.pointer_up(x, y);
        rt.frame(1.0 / 60.0);

        assert_eq!(rt.state.view, View::Issues);
        assert_eq!(rt.state.selected_issue_id.as_deref(), Some("iss-1"));
        assert!(
            rt.state
                .inbox
                .iter()
                .find(|item| item.id == "inb-1")
                .and_then(|item| item.read_at.as_ref())
                .is_some()
        );
    }

    #[test]
    fn ios_quick_jump_modal_filters_local_items_and_navigates() {
        let mut state = AppState::new();
        state.apply_demo_scene();
        state.open_quick_jump();

        let mut rt = Runtime::new(state, view::view, (393.0, 852.0), Env::new(true, 3.0));
        rt.set_safe_area([59.0, 0.0, 34.0, 0.0]);
        rt.frame(0.0);

        assert!(rt.find("quick-jump-modal").is_some());
        assert!(rt.find("quick-jump-input").is_some());

        rt.state.quick_jump_query = rune::TextEdit::new("Unified");
        rt.invalidate();
        rt.frame(1.0 / 60.0);
        assert!(rt.find("qj-issue-iss-1").is_some());

        let (x, y) = rt.find("qj-issue-iss-1").expect("quick jump issue result");
        rt.pointer_down(x, y);
        rt.pointer_up(x, y);
        rt.frame(1.0 / 60.0);

        assert!(!rt.state.quick_jump_open);
        assert_eq!(rt.state.view, View::Issues);
        assert_eq!(rt.state.selected_issue_id.as_deref(), Some("iss-1"));
    }

    #[test]
    fn ios_issues_list_groups_by_status_when_unfiltered() {
        let mut state = AppState::new();
        state.apply_demo_scene();

        let mut rt = Runtime::new(state, view::view, (393.0, 852.0), Env::new(true, 3.0));
        rt.set_safe_area([59.0, 0.0, 34.0, 0.0]);
        rt.frame(0.0);

        assert!(rt.find("grp-in_progress").is_some());
        assert!(rt.find("grp-todo").is_some());
        assert!(rt.find("grp-done").is_some());

        rt.state.status_filter = Some("done".to_owned());
        rt.invalidate();
        rt.frame(1.0 / 60.0);
        assert!(rt.find("grp-done").is_none());
        assert!(rt.find("iss-iss-2").is_some());
    }

    #[test]
    fn ios_issue_detail_shows_cycle_sub_issues_relations_and_share() {
        let mut state = AppState::new();
        state.apply_demo_scene();
        state.selected_issue_id = Some("iss-1".to_owned());
        let mut rt = Runtime::new(state, view::view, (393.0, 852.0), Env::new(true, 3.0));
        rt.set_safe_area([59.0, 0.0, 34.0, 0.0]);
        rt.frame(0.0);

        assert!(rt.find("cycle-chip").is_some());
        assert!(rt.find("sub-issues").is_some());
        assert!(rt.find("sub-issue-iss-4").is_some());
        assert!(rt.find("relations").is_some());
        assert!(rt.find("rel-rel-1").is_some());
        assert!(rt.find("nav-share").is_some());
    }

    #[test]
    fn ios_cycles_view_renders_with_progress_rollover_form_and_back() {
        let mut state = AppState::new();
        state.apply_demo_scene();
        state.set_view(View::Cycles);
        let mut rt = Runtime::new(state, view::view, (393.0, 852.0), Env::new(true, 3.0));
        rt.set_safe_area([59.0, 0.0, 34.0, 0.0]);
        rt.frame(0.0);

        assert!(rt.find("ios-cycles-scroll").is_some());
        assert!(rt.find("cycle-cyc-1").is_some());
        assert!(rt.find("cycle-status-cyc-1").is_some());
        assert!(rt.find("cycle-progress-cyc-1").is_some());
        assert!(rt.find("cycle-rollover-cyc-1").is_some());
        assert!(rt.find("cycle-new-form").is_some());
        assert!(rt.find("cycle-new-name").is_some());
        assert!(rt.find("cycle-new-start").is_some());
        assert!(rt.find("cycle-new-end").is_some());
        assert!(rt.find("cycle-new-create").is_some());
        assert!(rt.find("nav-back").is_some());

        assert!(rt.state.go_back());
        assert_eq!(rt.state.view, View::Issues);
    }

    #[test]
    fn ios_settings_outbox_inspector_renders_queued_mutations() {
        use triathlon_core::offline::QueuedMutation;

        let mut state = AppState::new();
        state.apply_demo_scene();
        state.set_view(View::Settings);
        let mut rt = Runtime::new(state, view::view, (393.0, 852.0), Env::new(true, 3.0));
        rt.set_safe_area([59.0, 0.0, 34.0, 0.0]);
        rt.frame(0.0);

        assert!(rt.find("ios-outbox-card").is_some());
        assert!(rt.find("ios-outbox-retry").is_some());
        assert!(rt.find("ios-outbox-clear").is_some());

        rt.state.outbox.push(QueuedMutation::DeleteIssue("iss-9".to_owned()));
        rt.invalidate();
        rt.frame(1.0 / 60.0);
        assert!(rt.find("ios-outbox-item-0").is_some());
    }

    #[test]
    fn ios_attachment_upload_inserts_markdown_and_shows_toast() {
        use triathlon_core::models::AttachmentUploadResponse;
        use triathlon_core::state::{ApiEvent, DocMode};

        let mut state = AppState::new();
        state.apply_demo_scene();
        state.set_view(View::Documents);
        state.open_document("doc-1".to_owned());
        state.doc_mode = DocMode::Edit;
        state.apply_event(ApiEvent::AttachmentUploaded(Ok(AttachmentUploadResponse {
            id: "att-1".to_owned(),
            url: "/api/attachments/att-1".to_owned(),
            filename: "shot.png".to_owned(),
            content_type: "image/png".to_owned(),
            byte_size: 1234,
        })));

        assert!(state.doc_body_edit.text.contains("![shot.png](/api/attachments/att-1)"));
        assert_eq!(state.status_message.as_deref(), Some("Image uploaded"));

        let mut rt = Runtime::new(state, view::view, (393.0, 852.0), Env::new(true, 3.0));
        rt.set_safe_area([59.0, 0.0, 34.0, 0.0]);
        rt.frame(0.0);
        assert!(rt.find("ios-toast").is_some());
    }
}
