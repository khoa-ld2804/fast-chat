use rune::{Color, El, col, el, row, text};

use super::super::style::{BorderKind, Radius, Style, Tone};

/* --------------------------------- badges -------------------------------- */

/// Soft status badge (20 px, tone colors from [`Style::tone`]).
pub fn badge(s: &Style, label: impl Into<String>, tone: Tone) -> El {
    badge_inner(s, label.into(), tone, false)
}

/// Badge with a leading status dot in the current text color.
pub fn status_badge(s: &Style, label: impl Into<String>, tone: Tone, dot: bool) -> El {
    badge_inner(s, label.into(), tone, dot)
}

fn badge_inner(s: &Style, label: String, tone: Tone, dot: bool) -> El {
    let p = s.tone(tone);
    let mut b = row().h(20.0).px(8.0).gap(6.0).center().fill(p.bg);
    if dot {
        b = b.child(el().size(6.0, 6.0).radius(3.0).fill(p.fg));
    }
    b = b.child(text(label).font(s.ui(11.0, 500.0)).color(p.fg).truncate());
    b.radius(10.0)
}

/// Tabular count pill used for unread counters and list metadata.
pub fn count_badge(s: &Style, count: u32, muted: bool) -> El {
    let t = s.tokens();
    let (bg, fg) = if muted {
        (t.surface_2, t.text_tertiary)
    } else {
        (t.accent, t.text_on_accent)
    };
    row()
        .h(20.0)
        .min_w(20.0)
        .px(6.0)
        .center()
        .fill(bg)
        .child(text(count.to_string()).font(s.ui(11.0, 600.0)).color(fg))
        .radius(10.0)
}

/* ---------------------------------- tabs --------------------------------- */

/// One tab descriptor for [`tabs`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Tab<'a> {
    pub label: &'a str,
    pub count: Option<&'a str>,
    pub active: bool,
}

impl<'a> Tab<'a> {
    pub const fn new(label: &'a str, active: bool) -> Self {
        Self {
            label,
            count: None,
            active,
        }
    }

    pub const fn count(mut self, count: &'a str) -> Self {
        self.count = Some(count);
        self
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum TabsSize {
    Sm,
    Md,
}

impl TabsSize {
    pub const ALL: [TabsSize; 2] = [TabsSize::Sm, TabsSize::Md];

    pub const fn height(self) -> f32 {
        match self {
            TabsSize::Sm => 36.0,
            TabsSize::Md => 40.0,
        }
    }

    pub const fn px(self) -> f32 {
        match self {
            TabsSize::Sm => 12.0,
            TabsSize::Md => 14.0,
        }
    }

    pub const fn id(self) -> &'static str {
        match self {
            TabsSize::Sm => "sm",
            TabsSize::Md => "md",
        }
    }
}

/// A single tab (label + optional Geist Mono count + accent underline).
/// Attach `.key(...)` / `.on_press(...)` at the call site for interactive bars.
pub fn tab_item(s: &Style, tab: Tab<'_>) -> El {
    tab_item_sized(s, tab, TabsSize::Md)
}

/// A single tab in an explicit web-matched size (Sm 36 px / 12 px inset, Md 40 px / 14 px).
pub fn tab_item_sized(s: &Style, tab: Tab<'_>, size: TabsSize) -> El {
    let t = s.tokens();
    let fg = if tab.active {
        t.text_primary
    } else {
        t.text_secondary
    };
    let mut label_row = row()
        .h(size.height())
        .px(size.px())
        .gap(5.0)
        .items_center()
        .child(
            text(tab.label.to_string())
                .font(s.ui(13.0, if tab.active { 600.0 } else { 450.0 }))
                .color(fg)
                .truncate(),
        );
    if let Some(count) = tab.count {
        label_row = label_row.child(
            text(count.to_string())
                .font(s.ui(11.0, 600.0))
                .color(if tab.active {
                    t.accent_text
                } else {
                    t.text_secondary
                })
                .px(5.0)
                .h(18.0)
                .fill(if tab.active {
                    t.accent_soft
                } else {
                    t.surface_2
                })
                .radius(9.0)
                .center(),
        );
    }
    col()
        .gap(0.0)
        .child(label_row)
        .child(el().w_full().h(2.0).radius(1.0).fill(if tab.active {
            t.accent
        } else {
            Color::TRANSPARENT
        }))
}

/// Horizontal tab bar with a subtle baseline; default Md.
pub fn tabs(s: &Style, items: &[Tab<'_>]) -> El {
    tabs_sized(s, items, TabsSize::Md)
}

/// Horizontal tab bar in an explicit web-matched size.
pub fn tabs_sized(s: &Style, items: &[Tab<'_>], size: TabsSize) -> El {
    let bar = row().gap(4.0).items_center().children(
        items
            .iter()
            .copied()
            .map(|tab| tab_item_sized(s, tab, size)),
    );
    col()
        .gap(0.0)
        .child(bar)
        .child(el().w_full().h(1.0).fill(s.border_subtle))
}

/* --------------------------- segmented control --------------------------- */

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum SegmentedSize {
    Sm,
    Md,
}

impl SegmentedSize {
    pub const ALL: [SegmentedSize; 2] = [SegmentedSize::Sm, SegmentedSize::Md];

    pub const fn height(self) -> f32 {
        match self {
            SegmentedSize::Sm => 28.0,
            SegmentedSize::Md => 32.0,
        }
    }

    pub const fn px(self) -> f32 {
        match self {
            SegmentedSize::Sm => 12.0,
            SegmentedSize::Md => 14.0,
        }
    }

    pub const fn font_px(self) -> f32 {
        match self {
            SegmentedSize::Sm => 12.5,
            SegmentedSize::Md => 13.0,
        }
    }

    pub const fn id(self) -> &'static str {
        match self {
            SegmentedSize::Sm => "sm",
            SegmentedSize::Md => "md",
        }
    }
}

/// A single segment button. Attach `.key(...)` / `.on_press(...)` and place in
/// [`segmented_track`] for interactive screens.
pub fn segment_item(s: &Style, label: impl Into<String>, active: bool) -> El {
    segment_item_sized(s, label, active, SegmentedSize::Md)
}

/// A single segment button in an explicit web-matched size (Sm 28 px, Md 32 px).
pub fn segment_item_sized(
    s: &Style,
    label: impl Into<String>,
    active: bool,
    size: SegmentedSize,
) -> El {
    let t = s.tokens();
    let label = label.into();
    let item = row()
        .role("button")
        .label(label.clone())
        .h(size.height())
        .px(size.px())
        .center()
        .child(
            text(label)
                .font(s.ui(size.font_px(), if active { 600.0 } else { 450.0 }))
                .color(if active {
                    t.text_on_accent
                } else {
                    t.text_secondary
                })
                .truncate(),
        );
    let item = s.radius(item, Radius::Md);
    if active {
        item.fill(t.accent)
    } else {
        item.fill(Color::TRANSPARENT).hover(t.surface_1.alpha(0.6))
    }
}

/// Inset track for a custom row of [`segment_item`]s.
pub fn segmented_track(s: &Style, children: Vec<El>) -> El {
    let t = s.tokens();
    let track = row()
        .padding(2.0)
        .gap(2.0)
        .items_center()
        .fill(t.surface_inset)
        .children(children);
    s.border(s.radius(track, Radius::Lg), BorderKind::Subtle)
}
