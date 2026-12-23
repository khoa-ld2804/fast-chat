//! Data-display components: avatars, presence, navigation/room rows, user row,
//! label chips, priority badges, metadata text and search field trigger.

use rune::{Color, El, Icon, col, el, icon, row, text};

use super::controls::{count_badge, kbd};
use super::style::{BorderKind, Radius, Style, Tone};
use super::surfaces::{FieldSize, Presence, presence_dot};
use crate::icons;
use crate::theme::scale;

/* --------------------------------- avatar -------------------------------- */

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum AvatarSize {
    Xs,
    Sm,
    Md,
    Lg,
    Xl,
}

impl AvatarSize {
    pub const ALL: [AvatarSize; 5] = [
        AvatarSize::Xs,
        AvatarSize::Sm,
        AvatarSize::Md,
        AvatarSize::Lg,
        AvatarSize::Xl,
    ];

    pub const fn px(self) -> f32 {
        match self {
            AvatarSize::Xs => 20.0,
            AvatarSize::Sm => 24.0,
            AvatarSize::Md => 32.0,
            AvatarSize::Lg => 40.0,
            AvatarSize::Xl => 64.0,
        }
    }
}

/// Circular initial avatar with optional presence dot and paper ring.
pub fn avatar(
    s: &Style,
    initials: impl Into<String>,
    size: AvatarSize,
    presence: Option<Presence>,
    ring: bool,
) -> El {
    let t = s.tokens();
    let px = size.px();
    let initials: String = initials.into();
    let font = if px >= 56.0 {
        s.display(22.0, 700.0)
    } else if px >= 40.0 {
        s.display(15.0, 700.0)
    } else if px >= 32.0 {
        s.ui(12.0, 600.0)
    } else {
        s.ui(9.5, 600.0)
    };
    let mut disc = el()
        .size(px, px)
        .radius(px / 2.0)
        .center()
        .fill(t.accent_soft)
        .child(text(initials).font(font).color(t.accent_text));
    if ring {
        disc = disc.border(2.0, t.surface_1);
    } else {
        disc = disc.border(1.0, t.accent_border);
    }
    if let Some(p) = presence {
        let dot = if px >= 32.0 { 10.0 } else { 8.0 };
        let wrap = el()
            .size(px, px)
            .child(disc)
            .child(presence_dot(s, p, dot).absolute(px - dot - 1.0, px - dot - 1.0));
        return wrap;
    }
    disc
}

/// Group of up to three overlapping-style avatars plus a `+N` meta label.
pub fn avatar_stack(s: &Style, initials: &[&str], extra: u32) -> El {
    let mut r = row().items_center().gap(3.0);
    for initials in initials.iter().take(3) {
        r = r.child(avatar(
            s,
            (*initials).to_string(),
            AvatarSize::Sm,
            None,
            true,
        ));
    }
    if extra > 0 {
        r = r.child(
            el().size(32.0, 32.0)
                .radius(16.0)
                .center()
                .fill(s.surface_2)
                .border(2.0, s.surface_1)
                .child(
                    text(format!("+{extra}"))
                        .font(s.ui(10.5, 600.0))
                        .color(s.text_secondary),
                ),
        );
    }
    r
}

/* ------------------------------- room rows -------------------------------- */

/// One sidebar room/DM row.
#[derive(Debug, Clone)]
pub struct RoomRow {
    pub name: String,
    pub glyph: Option<&'static Icon>,
    pub unread: u32,
    pub active: bool,
    pub muted: bool,
}

impl RoomRow {
    pub fn new(name: impl Into<String>) -> Self {
        Self {
            name: name.into(),
            glyph: None,
            unread: 0,
            active: false,
            muted: false,
        }
    }

    pub fn glyph(mut self, glyph_icon: &'static Icon) -> Self {
        self.glyph = Some(glyph_icon);
        self
    }

    pub fn unread(mut self, unread: u32) -> Self {
        self.unread = unread;
        self
    }

    pub fn active(mut self, active: bool) -> Self {
        self.active = active;
        self
    }

    pub fn muted(mut self, muted: bool) -> Self {
        self.muted = muted;
        self
    }

    pub fn build(self, s: &Style) -> El {
        let t = s.tokens();
        let fg = if self.active {
            t.text_primary
        } else if self.muted {
            t.text_tertiary
        } else {
            t.text_secondary
        };
        let icon_fg = if self.active {
            t.accent_text
        } else {
            t.text_tertiary
        };
        let mut r = row()
            .role("button")
            .label(self.name.clone())
            .w_full()
            .h(if s.is_compact() { 42.0 } else { 30.0 })
            .px(8.0)
            .gap(7.0)
            .items_center()
            .fill(if self.active {
                t.accent_soft
            } else {
                Color::TRANSPARENT
            })
            .hover(if self.active {
                t.accent_soft
            } else {
                t.surface_2
            });
        r = s.radius(r, Radius::Sm);
        if let Some(g) = self.glyph {
            r = r.child(icon(g, 14.0).color(icon_fg));
        }
        let font = if self.unread > 0 && !self.active {
            s.ui(13.0, 600.0)
        } else {
            s.ui(13.0, 400.0)
        };
        r = r.child(
            text(self.name)
                .font(font)
                .color(fg)
                .grow(1.0)
                .min_w(0.0)
                .truncate(),
        );
        if self.muted {
            r = r.child(icon(icons::BELL, 12.0).color(t.text_tertiary));
        }
        if self.unread > 0 && !self.active {
            r = r.child(count_badge(s, self.unread, false));
        }
        r
    }
}

/// Sidebar room/DM row shorthand; attach `.key(...)` / `.on_press(...)` outside.
pub fn room_row(s: &Style, room: RoomRow) -> El {
    room.build(s)
}

/// Sidebar / bottom-nav navigation row with leading glyph.
pub fn nav_item(
    s: &Style,
    glyph_icon: &'static Icon,
    label: impl Into<String>,
    active: bool,
) -> El {
    let t = s.tokens();
    let label = label.into();
    let r = row()
        .role("button")
        .label(label.clone())
        .h(if s.is_compact() { 44.0 } else { 30.0 })
        .px(8.0)
        .gap(8.0)
        .items_center()
        .fill(if active {
            t.surface_2
        } else {
            Color::TRANSPARENT
        })
        .hover(t.surface_2)
        .child(icon(glyph_icon, 15.0).color(if active {
            t.accent_text
        } else {
            t.text_tertiary
        }))
        .child(
            text(label)
                .font(s.ui(12.5, if active { 600.0 } else { 400.0 }))
                .color(if active {
                    t.text_primary
                } else {
                    t.text_secondary
                })
                .truncate(),
        );
    s.radius(r, Radius::Sm)
}

/// Far-left workspace rail button (40 px well inside the 52 px rail).
pub fn rail_item(
    s: &Style,
    glyph_icon: &'static Icon,
    label: impl Into<String>,
    active: bool,
) -> El {
    let t = s.tokens();
    let label = label.into();
    let well = el()
        .size(36.0, 36.0)
        .center()
        .fill(if active { t.accent } else { t.surface_2 })
        .hover(if active { t.accent_hover } else { t.surface_3 })
        .child(icon(glyph_icon, 17.0).color(if active {
            t.text_on_accent
        } else {
            t.text_secondary
        }));
    let well = s.border(s.radius(well, Radius::Lg), BorderKind::Subtle);
    row()
        .role("button")
        .label(label)
        .size(44.0, 44.0)
        .center()
        .child(well)
}

/// Sidebar footer user row (avatar + name + presence label).
pub fn user_row(
    s: &Style,
    initials: impl Into<String>,
    name: impl Into<String>,
    status: impl Into<String>,
    presence: Presence,
) -> El {
    let t = s.tokens();
    let name = name.into();
    let status = status.into();
    row()
        .role("button")
        .label(name.clone())
        .w_full()
        .items_center()
        .gap(scale::SPACE_2)
        .padding(6.0)
        .hover(t.surface_2)
        .child(avatar(s, initials, AvatarSize::Md, Some(presence), false))
        .child(
            col()
                .gap(0.0)
                .grow(1.0)
                .min_w(0.0)
                .child(
                    text(name)
                        .font(s.ui(12.5, 560.0))
                        .color(t.text_primary)
                        .truncate(),
                )
                .child(
                    text(status)
                        .font(s.ui(11.0, 400.0))
                        .color(t.text_tertiary)
                        .truncate(),
                ),
        )
}

/// Sidebar search trigger (magnifier + placeholder + shortcut keycap, default Md).
pub fn search_field(s: &Style, placeholder: impl Into<String>, shortcut: Option<&str>) -> El {
    search_field_sized(s, placeholder, shortcut, FieldSize::Md)
}

/// Sidebar search trigger in an explicit web `Input` size (Sm 32, Md 36, Lg 40 px).
pub fn search_field_sized(
    s: &Style,
    placeholder: impl Into<String>,
    shortcut: Option<&str>,
    size: FieldSize,
) -> El {
    let t = s.tokens();
    let placeholder: String = placeholder.into();
    let mut f = row()
        .role("button")
        .label(placeholder.clone())
        .w_full()
        .h(size.height())
        .px(12.0)
        .gap(8.0)
        .items_center()
        .fill(t.surface_inset)
        .hover(t.surface_2)
        .child(icon(icons::SEARCH, 14.0).color(t.text_tertiary))
        .child(
            text(placeholder)
                .font(s.ui(size.font_px(), 400.0))
                .color(t.text_tertiary)
                .grow(1.0)
                .min_w(0.0)
                .truncate(),
        );
    if let Some(key) = shortcut {
        f = f.child(kbd(s, key.to_string()));
    }
    s.border(s.radius(f, Radius::Md), BorderKind::Subtle)
}

/// Editable search field shell for a caller-provided Rune input control
/// (search overlay/palette); shares the magnifier + radius/border chrome with
/// [`search_field`].
pub fn search_field_input(s: &Style, control: El, shortcut: Option<&str>) -> El {
    let t = s.tokens();
    let mut f = row()
        .w_full()
        .grow(1.0)
        .min_w(0.0)
        .items_center()
        .px(10.0)
        .gap(7.0)
        .fill(t.surface_2)
        .child(icon(icons::SEARCH, 14.0).color(t.text_tertiary))
        .child(control.grow(1.0).min_w(0.0));
    if let Some(key) = shortcut {
        f = f.child(kbd(s, key.to_string()));
    }
    s.border(s.radius(f, Radius::Md), BorderKind::Subtle)
}

/* ------------------------------ chips / tags ------------------------------ */

/// Project/forum label chip; selected chips use the solid tone.
pub fn label_chip(s: &Style, label: impl Into<String>, tone: Tone, selected: bool) -> El {
    let label: String = label.into();
    let p = s.tone(tone);
    let (bg, fg, border) = if selected {
        (p.bg, p.fg, Some(p.border))
    } else {
        (s.tokens().surface_2, s.tokens().text_secondary, None)
    };
    let mut chip = row().h(24.0).px(10.0).center().fill(bg).child(
        text(label)
            .font(s.ui(11.5, if selected { 600.0 } else { 500.0 }))
            .color(fg)
            .truncate(),
    );
    if let Some(border) = border {
        chip = chip.border(1.0, border);
    }
    chip.radius(12.0)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Priority {
    Low,
    Medium,
    High,
    Urgent,
}

impl Priority {
    pub const ALL: [Priority; 4] = [
        Priority::Low,
        Priority::Medium,
        Priority::High,
        Priority::Urgent,
    ];

    pub const fn label(self) -> &'static str {
        match self {
            Priority::Low => "Low",
            Priority::Medium => "Medium",
            Priority::High => "High",
            Priority::Urgent => "Urgent",
        }
    }

    pub const fn tone(self) -> Tone {
        match self {
            Priority::Low => Tone::Neutral,
            Priority::Medium => Tone::Accent,
            Priority::High => Tone::Warning,
            Priority::Urgent => Tone::Danger,
        }
    }

    /// Whether the priority uses the solid danger/accent treatment.
    pub const fn solid(self) -> bool {
        matches!(self, Priority::High | Priority::Urgent)
    }
}

/// Task priority pill using semantic tones and the web leading icon.
pub fn priority_badge(s: &Style, priority: Priority) -> El {
    let t = s.tokens();
    let warning = s.tone(Tone::Warning);
    let danger = s.tone(Tone::Danger);
    let (bg, fg, glyph) = match priority {
        Priority::Low => (t.surface_2, t.text_secondary, icons::ARROW_DOWN),
        Priority::Medium => (t.surface_2, t.text_secondary, icons::MINUS),
        Priority::High => (warning.bg, warning.fg, icons::ARROW_UP),
        Priority::Urgent => (danger.bg, danger.fg, icons::ALERT_CIRCLE),
    };
    row()
        .h(22.0)
        .px(9.0)
        .gap(5.0)
        .center()
        .fill(bg)
        .radius(11.0)
        .child(icon(glyph, 13.0).color(if priority == Priority::Low {
            t.text_tertiary
        } else {
            fg
        }))
        .child(
            text(priority.label().to_string())
                .font(s.ui(11.0, 600.0))
                .color(fg),
        )
}

/// Geist Mono metadata (timestamps, counts, file sizes).
pub fn meta_text(s: &Style, value: impl Into<String>) -> El {
    text(value.into())
        .font(s.mono_label())
        .color(s.text_tertiary)
}

/// Timestamp label (mono, tertiary).
pub fn timestamp(s: &Style, value: impl Into<String>) -> El {
    meta_text(s, value)
}
