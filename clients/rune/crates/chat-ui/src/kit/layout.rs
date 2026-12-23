//! Page and overlay chrome: page headers, modal dialog panels, overlay panels,
//! search-result rows, settings sections/rows and choice tiles.

use rune::{El, col, el, row, text};

use super::data::{AvatarSize, avatar};
use super::style::{BorderKind, Radius, Style};
use crate::theme::scale;

/* ------------------------------ page header ------------------------------- */

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum PageHeaderSize {
    Sm,
    Md,
}

impl PageHeaderSize {
    pub const ALL: [PageHeaderSize; 2] = [PageHeaderSize::Sm, PageHeaderSize::Md];

    pub const fn title_px(self, compact: bool) -> f32 {
        match self {
            PageHeaderSize::Sm => 19.0,
            PageHeaderSize::Md if compact => 24.0,
            PageHeaderSize::Md => 28.0,
        }
    }

    pub const fn gap(self) -> f32 {
        match self {
            PageHeaderSize::Sm => 4.0,
            PageHeaderSize::Md => 6.0,
        }
    }

    pub const fn id(self) -> &'static str {
        match self {
            PageHeaderSize::Sm => "sm",
            PageHeaderSize::Md => "md",
        }
    }
}

/// Screen header used by Projects, Documents/Forum, Settings and Auth (default Md).
pub fn page_header(
    s: &Style,
    title: impl Into<String>,
    subtitle: Option<&str>,
    actions: Vec<El>,
) -> El {
    page_header_sized(s, title, subtitle, actions, PageHeaderSize::Md)
}

/// Screen header with an explicit web-matched size (Sm 19 px dense panel header,
/// Md 24 px compact / 28 px desktop page header).
pub fn page_header_sized(
    s: &Style,
    title: impl Into<String>,
    subtitle: Option<&str>,
    actions: Vec<El>,
    size: PageHeaderSize,
) -> El {
    let t = s.tokens();
    let mut left = col().gap(size.gap()).grow(1.0).min_w(0.0).child(
        text(title.into())
            .font(s.display(size.title_px(s.is_compact()), 700.0).italic())
            .color(t.text_primary)
            .wrap(),
    );
    if let Some(sub) = subtitle {
        left = left.child(
            text(sub.to_string())
                .font(s.ui(13.0, 400.0))
                .color(t.text_secondary)
                .wrap(),
        );
    }
    let mut r = row()
        .w_full()
        .items_center()
        .gap(scale::SPACE_3)
        .child(left);
    if !actions.is_empty() {
        let mut group = row().items_center().gap(scale::SPACE_2);
        for action in actions {
            group = group.child(action);
        }
        r = r.child(group);
    }
    r
}

/* --------------------------------- dialog --------------------------------- */

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum DialogSize {
    /// 480 px (default dialogs, confirmations, task detail).
    Md,
    /// 640 px (settings, search overlay, large forms).
    Lg,
}

impl DialogSize {
    pub const fn width(self) -> f32 {
        match self {
            DialogSize::Md => 480.0,
            DialogSize::Lg => 640.0,
        }
    }

    pub const fn id(self) -> &'static str {
        match self {
            DialogSize::Md => "md",
            DialogSize::Lg => "lg",
        }
    }
}

/// Modal dialog panel (no backdrop; screens own the overlay layer): medium
/// radius, strong border, surface_1 body, surface_0 footer, sketch lift.
pub fn dialog_panel(
    s: &Style,
    size: DialogSize,
    title: impl Into<String>,
    description: Option<&str>,
    body: Vec<El>,
    footer: Vec<El>,
) -> El {
    let t = s.tokens();
    let title: String = title.into();
    let mut head = col().w_full().gap(3.0).px(20.0).pt(18.0).pb(14.0).child(
        text(title.clone())
            .font(s.display(17.0, 680.0))
            .color(t.text_primary)
            .wrap(),
    );
    if let Some(desc) = description {
        head = head.child(
            text(desc.to_string())
                .font(s.ui(12.5, 400.0))
                .color(t.text_secondary)
                .wrap(),
        );
    }
    let mut panel = col()
        .w_full()
        .max_w(size.width())
        .gap(0.0)
        .fill(t.surface_1)
        .child(head)
        .child(el().w_full().h(1.0).fill(t.border_subtle));
    if !body.is_empty() {
        let mut content = col().w_full().gap(10.0).px(20.0).py(16.0);
        for child in body {
            content = content.child(child);
        }
        panel = panel.child(content);
    }
    if !footer.is_empty() {
        let mut foot = row()
            .w_full()
            .items_center()
            .justify_end()
            .gap(scale::SPACE_2)
            .px(20.0)
            .py(12.0)
            .fill(t.surface_0);
        for child in footer {
            foot = foot.child(child);
        }
        panel = panel
            .child(el().w_full().h(1.0).fill(t.border_subtle))
            .child(foot);
    }
    let panel = s.radius(panel, Radius::Md);
    let panel = s.border(panel, BorderKind::Strong);
    if s.is_handdrawn() {
        s.lift(panel, 3.0)
    } else {
        panel.shadow(
            8.0,
            24.0,
            t.text_primary.alpha(if t.dark { 0.45 } else { 0.16 }),
        )
    }
}

/// Overlay surface used by the search palette and full-screen panels
/// (surface_0, strong border, generous radius, sketch lift on Notebook).
pub fn overlay_panel(s: &Style, width: f32, children: Vec<El>) -> El {
    let t = s.tokens();
    let panel = col()
        .w_full()
        .max_w(width)
        .gap(0.0)
        .fill(t.surface_0)
        .children(children);
    let panel = s.radius(panel, Radius::Xl2);
    let panel = s.border(panel, BorderKind::Strong);
    if s.is_handdrawn() {
        s.lift(panel, 3.0)
    } else {
        panel.shadow(
            10.0,
            28.0,
            t.text_primary.alpha(if t.dark { 0.5 } else { 0.18 }),
        )
    }
}

/* ------------------------------ search result ----------------------------- */

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SearchResult {
    pub initials: String,
    pub author: String,
    pub room: String,
    pub time: String,
    pub snippet: String,
    pub active: bool,
}

impl SearchResult {
    pub fn new(
        initials: impl Into<String>,
        author: impl Into<String>,
        room: impl Into<String>,
        time: impl Into<String>,
        snippet: impl Into<String>,
    ) -> Self {
        Self {
            initials: initials.into(),
            author: author.into(),
            room: room.into(),
            time: time.into(),
            snippet: snippet.into(),
            active: false,
        }
    }

    pub fn active(mut self, active: bool) -> Self {
        self.active = active;
        self
    }
}

/// Search overlay result row: avatar, author, accent room, mono timestamp and
/// wrapped snippet. Attach `.key(...)` / `.on_press(...)` at the call site.
pub fn search_result_row(s: &Style, result: &SearchResult) -> El {
    let t = s.tokens();
    let meta = row()
        .w_full()
        .items_center()
        .gap(6.0)
        .child(
            text(result.author.clone())
                .font(s.ui(12.5, 560.0))
                .color(t.text_primary)
                .truncate(),
        )
        .child(
            text(result.room.clone())
                .font(s.ui(11.5, 400.0))
                .color(t.accent_text)
                .truncate(),
        )
        .child(el().grow(1.0))
        .child(
            text(result.time.clone())
                .font(s.mono(9.5, 400.0))
                .color(t.text_tertiary),
        );
    let body = col().gap(3.0).grow(1.0).min_w(0.0).child(meta).child(
        text(result.snippet.clone())
            .font(s.ui(12.5, 400.0))
            .color(t.text_secondary)
            .wrap(),
    );
    let r = row()
        .role("button")
        .label(format!(
            "{} in {}: {}",
            result.author, result.room, result.snippet
        ))
        .w_full()
        .items_start()
        .gap(10.0)
        .padding(8.0)
        .fill(if result.active {
            t.accent_soft
        } else {
            t.surface_0
        })
        .hover(t.surface_2)
        .border(
            1.0,
            if result.active {
                t.accent_border
            } else {
                rune::Color::TRANSPARENT
            },
        )
        .child(avatar(
            s,
            result.initials.clone(),
            AvatarSize::Md,
            None,
            false,
        ))
        .child(body);
    s.radius(r, Radius::Md)
}

/* -------------------------------- settings -------------------------------- */

/// Settings group: mono section eyebrow + optional hint + bordered group of
/// rows. Mirrors the settings sections/rows radius-md chrome.
pub fn settings_section(
    s: &Style,
    title: impl Into<String>,
    description: Option<&str>,
    children: Vec<El>,
) -> El {
    let t = s.tokens();
    let mut head = col().w_full().gap(2.0).child(
        text(title.into().to_uppercase())
            .font(s.mono(10.0, 600.0))
            .color(t.text_secondary),
    );
    if let Some(desc) = description {
        head = head.child(
            text(desc.to_string())
                .font(s.ui(12.0, 400.0))
                .color(t.text_tertiary)
                .wrap(),
        );
    }
    let mut group = col().w_full().gap(10.0).padding(12.0).fill(t.surface_1);
    for (i, child) in children.into_iter().enumerate() {
        if i > 0 {
            group = group.child(el().w_full().h(1.0).fill(t.border_subtle));
        }
        group = group.child(child);
    }
    let group = s.border(s.radius(group, Radius::Md), BorderKind::Subtle);
    col().w_full().gap(6.0).child(head).child(group)
}

/// Settings row: title, supporting description, optional trailing control.
pub fn settings_row(
    s: &Style,
    title: impl Into<String>,
    description: Option<&str>,
    control: Option<El>,
    danger: bool,
) -> El {
    let t = s.tokens();
    let title: String = title.into();
    let mut left = col().gap(1.0).grow(1.0).min_w(0.0).child(
        text(title.clone())
            .font(s.ui(13.0, 500.0))
            .color(if danger { t.danger } else { t.text_primary })
            .wrap(),
    );
    if let Some(desc) = description {
        left = left.child(
            text(desc.to_string())
                .font(s.ui(11.5, 400.0))
                .color(t.text_secondary)
                .wrap(),
        );
    }
    let mut r = row().w_full().items_center().gap(scale::SPACE_3);
    if control.is_none() {
        r = r.role("button").label(title).hover(t.surface_2);
    }
    r = r.child(left);
    if let Some(control) = control {
        r = r.child(control);
    }
    r
}
