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
}
