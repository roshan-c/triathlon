#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
#![forbid(unsafe_code)]

mod view;

use rune::{App, AppSpec, Key, KeyEvent, Tx};
#[cfg(target_os = "macos")]
use rune::Chrome;
use rune_kit::shell;
use triathlon_core::state::{AppState, View};

fn is_editing_text(s: &AppState) -> bool {
    s.search.focused
        || s.comment_draft.focused
        || s.new_issue_title.focused
        || s.new_issue_body.focused
        || s.new_cycle_name.focused
        || s.new_cycle_start.focused
        || s.new_cycle_end.focused
        || s.doc_title_edit.focused
        || s.doc_body_edit.focused
        || s.server_url.focused
        || s.token.focused
        || s.new_project_key.focused
        || s.new_project_name.focused
        || s.new_token_name.focused
        || s.palette_query.focused
        || s.quick_jump_query.focused
        || s.pr_inline_draft.focused
}

fn on_key(s: &mut AppState, ev: &KeyEvent, _: &mut Tx) -> bool {
    if shell::is_sidebar_toggle(ev) {
        s.sidebar.toggle();
        return true;
    }
    if ev.is_command('k') {
        if s.palette_open {
            s.palette_open = false;
        } else {
            s.open_palette();
        }
        return true;
    }
    if ev.key == Key::Escape {
        if s.quick_jump_open {
            s.close_quick_jump();
            return true;
        }
        if s.palette_open {
            s.close_palette();
            return true;
        }
        if s.pr_inline_target.is_some() {
            s.pr_inline_target = None;
            return true;
        }
        if s.new_issue_open {
            s.new_issue_open = false;
            return true;
        }
        if s.view == View::Cycles {
            s.set_view(View::Issues);
            return true;
        }
        if s.view == View::Issues && s.selected_issue_id.is_some() {
            s.selected_issue_id = None;
            return true;
        }
        if s.view == View::Prs && s.selected_pr_id.is_some() {
            s.selected_pr_id = None;
            return true;
        }
    }
    if ev.is_command('n') {
        s.open_new_issue();
        return true;
    }
    if ev.is_command('r') {
        s.start_sync();
        return true;
    }
    if ev.is_command(',') {
        s.set_view(View::Settings);
        return true;
    }

    if is_editing_text(s) || s.palette_open || s.new_issue_open || s.quick_jump_open {
        return false;
    }

    if s.view == View::Issues && s.selected_issue_id.is_none() {
        if matches!(&ev.key, Key::Text(t) if t == "j") || ev.key == Key::Down {
            s.move_issue_focus(1);
            return true;
        }
        if matches!(&ev.key, Key::Text(t) if t == "k") || ev.key == Key::Up {
            s.move_issue_focus(-1);
            return true;
        }
        if ev.key == Key::Enter {
            s.open_focused_issue();
            return true;
        }
    }

    if s.view == View::Issues {
        if matches!(&ev.key, Key::Text(t) if t == "s") {
            s.cycle_focused_status();
            return true;
        }
        if matches!(&ev.key, Key::Text(t) if t == "p") {
            s.cycle_focused_priority();
            return true;
        }
    }

    false
}

fn main() {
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
        on_key: Some(on_key),
        scenes: &[("demo", |s: &mut AppState| s.apply_demo_scene())],
        ..AppSpec::new("Triathlon", (1200.0, 780.0), AppState::new, view::view)
    };

    #[cfg(target_os = "macos")]
    let app = App::new(spec).chrome(Chrome {
        full_size_content: true,
        traffic_lights: Some((16.0, 25.0)),
        drag_regions: true,
    });
    #[cfg(not(target_os = "macos"))]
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
    .run();
}

#[cfg(test)]
mod tests {
    use super::*;
    use rune::{Env, Runtime};

    #[test]
    fn desktop_demo_scene_palette_and_triage() {
        let mut state = AppState::new();
        state.apply_demo_scene();
        let env = Env {
            system_dark: true,
            scale: 2.0,
        };
        let mut rt = Runtime::new(state, view::view, (1200.0, 780.0), env);
        rt.frame(0.0);
        assert!(rt.find("sb-issues").is_some());
        assert!(rt.find("sb-docs").is_some());
        assert!(rt.find("sb-prs").is_some());
        assert!(rt.find("iss-iss-1").is_some());

        rt.state.move_issue_focus(1);
        assert_eq!(rt.state.focused_issue_idx, 1);

        rt.state.open_palette();
        rt.invalidate();
        rt.frame(1.0 / 60.0);
        assert!(rt.find("palette-modal").is_some());
    }

    #[test]
    fn desktop_cycles_view_and_outbox_inspector_render() {
        use triathlon_core::offline::QueuedMutation;

        let mut state = AppState::new();
        state.apply_demo_scene();
        let env = Env {
            system_dark: true,
            scale: 2.0,
        };
        let mut rt = Runtime::new(state, view::view, (1200.0, 780.0), env);
        rt.frame(0.0);

        rt.state.set_view(View::Cycles);
        rt.invalidate();
        rt.frame(1.0 / 60.0);
        assert!(rt.find("sb-cycles").is_some());
        assert!(rt.find("cycles-scroll").is_some());
        assert!(rt.find("cycle-cyc-1").is_some());
        assert!(rt.find("cycle-status-cyc-1").is_some());
        assert!(rt.find("cycle-progress-cyc-1").is_some());
        assert!(rt.find("cycle-rollover-cyc-1").is_some());
        assert!(rt.find("cycle-new-form").is_some());
        assert!(rt.find("cycle-new-name").is_some());
        assert!(rt.find("cycle-new-start").is_some());
        assert!(rt.find("cycle-new-end").is_some());
        assert!(rt.find("cycle-new-create").is_some());

        rt.state.set_view(View::Settings);
        rt.invalidate();
        rt.frame(1.0 / 60.0);
        assert!(rt.find("outbox-card").is_some());
        assert!(rt.find("outbox-retry").is_some());
        assert!(rt.find("outbox-clear").is_some());

        rt.state.outbox.push(QueuedMutation::DeleteIssue("iss-9".to_owned()));
        rt.invalidate();
        rt.frame(1.0 / 60.0);
        assert!(rt.find("outbox-item-0").is_some());
    }

    #[test]
    fn desktop_attachment_upload_inserts_comment_markdown() {
        use triathlon_core::models::AttachmentUploadResponse;
        use triathlon_core::state::ApiEvent;

        let mut state = AppState::new();
        state.apply_demo_scene();
        state.selected_issue_id = Some("iss-1".to_owned());
        state.comment_draft = rune::TextEdit::new("Before");
        state.apply_event(ApiEvent::AttachmentUploaded(Ok(AttachmentUploadResponse {
            id: "att-2".to_owned(),
            url: "/api/attachments/att-2".to_owned(),
            filename: "diagram.jpg".to_owned(),
            content_type: "image/jpeg".to_owned(),
            byte_size: 2048,
        })));
        assert!(state.comment_draft.text.contains("![diagram.jpg](/api/attachments/att-2)"));
        assert_eq!(state.status_message.as_deref(), Some("Image uploaded"));
    }
}
