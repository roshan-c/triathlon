#![forbid(unsafe_code)]

use rune::{Color, Icon, color::hex};
use rune_kit::{Kit, PaletteFocus, PaletteSeed};

pub fn kit(dark: bool) -> Kit {
    if dark {
        let seed = PaletteSeed {
            bg: hex("#08080a").unwrap_or(Color::BLACK),
            fg: hex("#ededf0").unwrap_or(Color::WHITE),
            accent: hex("#5e6ad2").unwrap_or(Color::WHITE),
        };
        Kit::from_palette_focus(seed, PaletteFocus::Accent)
    } else {
        let seed = PaletteSeed {
            bg: hex("#ffffff").unwrap_or(Color::WHITE),
            fg: hex("#14151a").unwrap_or(Color::BLACK),
            accent: hex("#5b66d6").unwrap_or(Color::BLACK),
        };
        Kit::from_palette_focus(seed, PaletteFocus::Accent)
    }
}

pub fn status_color(status: &str) -> Color {
    match status {
        "in_progress" => hex("#e5a44a").unwrap_or(Color::WHITE),
        "in_review" => hex("#818cf8").unwrap_or(Color::WHITE),
        "done" => hex("#4cb782").unwrap_or(Color::WHITE),
        "todo" => hex("#a1a1aa").unwrap_or(Color::WHITE),
        "canceled" => hex("#52525b").unwrap_or(Color::WHITE),
        _ => hex("#71717a").unwrap_or(Color::WHITE),
    }
}

pub fn priority_color(priority: &str) -> Color {
    match priority {
        "urgent" => hex("#ef4444").unwrap_or(Color::WHITE),
        "high" => hex("#f97316").unwrap_or(Color::WHITE),
        "medium" => hex("#eab308").unwrap_or(Color::WHITE),
        "low" => hex("#71717a").unwrap_or(Color::WHITE),
        _ => hex("#3f3f46").unwrap_or(Color::WHITE),
    }
}

pub fn ci_color(ci_status: &str) -> Color {
    match ci_status {
        "success" => hex("#4cb782").unwrap_or(Color::WHITE),
        "failure" => hex("#ef4444").unwrap_or(Color::WHITE),
        "pending" => hex("#e5a44a").unwrap_or(Color::WHITE),
        _ => hex("#71717a").unwrap_or(Color::WHITE),
    }
}

pub static ICON_ISSUES: Icon = Icon {
    name: "tri-issues",
    view: 16.0,
    body: r#"<circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.3" fill="none"/><circle cx="8" cy="8" r="2" fill="currentColor"/>"#,
};

pub static ICON_DOCS: Icon = Icon {
    name: "tri-docs",
    view: 16.0,
    body: r#"<path d="M4 2.5H9.5L12.5 5.5V13.5H4V2.5Z" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round" fill="none"/><path d="M6.2 8H10.3M6.2 10.5H9.2" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>"#,
};

pub static ICON_PRS: Icon = Icon {
    name: "tri-prs",
    view: 16.0,
    body: r#"<circle cx="4.5" cy="4" r="1.6" stroke="currentColor" stroke-width="1.25" fill="none"/><circle cx="4.5" cy="12" r="1.6" stroke="currentColor" stroke-width="1.25" fill="none"/><circle cx="11.5" cy="12" r="1.6" stroke="currentColor" stroke-width="1.25" fill="none"/><path d="M4.5 5.6V10.4M11.5 10.4V6.5C11.5 5 10.5 4 9 4H7.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" fill="none"/>"#,
};

pub static ICON_SETTINGS: Icon = Icon {
    name: "tri-settings",
    view: 16.0,
    body: r#"<path d="M3 5H13M3 11H13" stroke="currentColor" stroke-width="1.25" stroke-linecap="round"/><circle cx="6" cy="5" r="1.6" fill="currentColor"/><circle cx="10.5" cy="11" r="1.6" fill="currentColor"/>"#,
};

pub static ICON_PLUS: Icon = Icon {
    name: "tri-plus",
    view: 16.0,
    body: r#"<path d="M8 3.2V12.8M3.2 8H12.8" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/>"#,
};

pub static ICON_REFRESH: Icon = Icon {
    name: "tri-refresh",
    view: 16.0,
    body: r#"<path d="M12.5 8A4.5 4.5 0 1 1 11.2 4.8M12.5 3V5.5H10" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" fill="none"/>"#,
};

pub static ICON_BACK: Icon = Icon {
    name: "tri-back",
    view: 16.0,
    body: r#"<path d="M9.8 3.5L5.3 8L9.8 12.5" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" fill="none"/>"#,
};

pub static ICON_EXTERNAL: Icon = Icon {
    name: "tri-external",
    view: 16.0,
    body: r#"<path d="M6.5 3.5H3.5V12.5H12.5V9.5M9.5 3.5H12.5V6.5M12.3 3.7L7.2 8.8" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" fill="none"/>"#,
};

pub static ICON_CHECK: Icon = Icon {
    name: "tri-check",
    view: 16.0,
    body: r#"<path d="M3.5 8.5L6.5 11.5L12.5 4.8" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" fill="none"/>"#,
};

pub static ICON_GLOBE: Icon = Icon {
    name: "tri-globe",
    view: 16.0,
    body: r#"<circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.2" fill="none"/><ellipse cx="8" cy="8" rx="2.5" ry="5.5" stroke="currentColor" stroke-width="1.1" fill="none"/><path d="M2.7 8H13.3" stroke="currentColor" stroke-width="1.1"/>"#,
};

pub static ICON_SEARCH: Icon = Icon {
    name: "tri-search",
    view: 16.0,
    body: r#"<circle cx="7" cy="7" r="4.2" stroke="currentColor" stroke-width="1.3" fill="none"/><path d="M10.2 10.2L13.5 13.5" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/>"#,
};

pub static ICON_INBOX: Icon = Icon {
    name: "tri-inbox",
    view: 16.0,
    body: r#"<path d="M2.8 9.2L4.2 3.8H11.8L13.2 9.2V12.2H2.8V9.2Z" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round" fill="none"/><path d="M2.8 9.2H6.2L6.8 10.7H9.2L9.8 9.2H13.2" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" fill="none"/>"#,
};

pub static ICON_LINK: Icon = Icon {
    name: "tri-link",
    view: 16.0,
    body: r#"<path d="M6.6 9.4L9.4 6.6M7.3 4.7L8.7 3.3C9.6 2.4 11.1 2.4 12 3.3C12.9 4.2 12.9 5.7 12 6.6L10.6 8M8.7 11.3L7.3 12.7C6.4 13.6 4.9 13.6 4 12.7C3.1 11.8 3.1 10.3 4 9.4L5.4 8" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" fill="none"/>"#,
};
