#![forbid(unsafe_code)]

#[path = "../../desktop/src/view.rs"]
mod view;

use rune::{App, AppSpec, Key, KeyEvent, Tx};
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
            s.close_palette();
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
            s.close_new_issue();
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

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen(start))]
pub fn start() {
    let spec = AppSpec::<AppState> {
        #[cfg(not(target_arch = "wasm32"))]
        setup: Some(|s: &mut AppState, waker| s.set_waker(waker)),
        #[cfg(not(target_arch = "wasm32"))]
        poll: Some(|s: &mut AppState, _, tx: &mut Tx| {
            let mut changed = s.poll_events();
            if let Some(url) = s.pending_open_url.take() {
                let _ = tx.open_url(&url);
                changed = true;
            }
            changed
        }),
        on_key: Some(on_key),
        scenes: &[("demo", |s: &mut AppState| s.apply_demo_scene())],
        ..AppSpec::new("Triathlon", (1200.0, 780.0), AppState::new, view::view)
    };

    let app = App::new(spec);
    let handle = app.handle();
    #[cfg(target_arch = "wasm32")]
    let init_handle = handle.clone();

    app.on_ready(move |_| {
        #[cfg(target_arch = "wasm32")]
        let ready_handle = init_handle.clone();
        handle.update(move |s, tx| {
            tx.instant();
            #[cfg(target_arch = "wasm32")]
            {
                s.set_web_handle(ready_handle.clone());
                s.check_auth();
            }
            #[cfg(not(target_arch = "wasm32"))]
            if s.has_credentials() {
                s.start_sync();
                s.start_realtime();
            }
        });
    })
    .run();
}
