use rune::{Color, El, col, el, icon, row, text};

use super::super::controls::status_badge;
use super::super::style::{BorderKind, Radius, Style, Tone};
use crate::icons;

/* ------------------------------- attachment ------------------------------- */

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum AttachmentStatus {
    Ready,
    Pending,
    Failed,
}

/// File attachment card (icon well, truncated name, Geist Mono meta, download).
pub fn attachment_card(
    s: &Style,
    name: impl Into<String>,
    meta: impl Into<String>,
    status: AttachmentStatus,
) -> El {
    let t = s.tokens();
    let name = name.into();
    let meta = meta.into();
    let icon_well = el()
        .size(36.0, 36.0)
        .center()
        .fill(if status == AttachmentStatus::Failed {
            t.danger_soft
        } else {
            t.surface_2
        })
        .child(
            icon(
                if status == AttachmentStatus::Failed {
                    icons::X
                } else {
                    icons::FILE_TEXT
                },
                16.0,
            )
            .color(if status == AttachmentStatus::Failed {
                t.danger
            } else {
                t.text_secondary
            }),
        );
    let icon_well = s.radius(icon_well, Radius::Lg);
    let mut texts = col().gap(2.0).grow(1.0).min_w(0.0).child(
        text(name)
            .font(s.ui(12.5, 560.0))
            .color(t.text_primary)
            .truncate(),
    );
    texts = texts.child(
        text(meta)
            .font(s.mono_label())
            .color(if status == AttachmentStatus::Failed {
                t.danger
            } else {
                t.text_tertiary
            })
            .truncate(),
    );
    let mut meta_row = row()
        .w_full()
        .items_center()
        .gap(10.0)
        .padding(10.0)
        .fill(t.surface_1)
        .child(icon_well)
        .child(texts);
    if status == AttachmentStatus::Ready {
        meta_row = meta_row.child(
            el().role("button")
                .label("Download attachment")
                .size(28.0, 28.0)
                .radius(14.0)
                .center()
                .hover(t.surface_2)
                .child(icon(icons::ARROW_DOWN, 14.0).color(t.text_secondary)),
        );
    } else if status == AttachmentStatus::Pending {
        meta_row = meta_row.child(
            text("Uploading".to_string())
                .font(s.mono_label())
                .color(t.text_tertiary),
        );
    } else {
        meta_row = meta_row.child(status_badge(s, "Failed", Tone::Danger, false));
    }
    let card_el = s.radius(meta_row, Radius::Md);
    s.border(
        card_el,
        if status == AttachmentStatus::Failed {
            BorderKind::Danger
        } else {
            BorderKind::Subtle
        },
    )
}

/* --------------------------------- presence ------------------------------- */

/// Presence indicator displayed next to an avatar.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Presence {
    Online,
    Away,
    Busy,
    Offline,
}

impl Presence {
    pub const ALL: [Presence; 4] = [
        Presence::Online,
        Presence::Away,
        Presence::Busy,
        Presence::Offline,
    ];

    pub fn color(self, s: &Style) -> Color {
        match self {
            Presence::Online => s.success,
            Presence::Away => s.warning,
            Presence::Busy => s.danger,
            Presence::Offline => s.text_tertiary,
        }
    }

    pub const fn id(self) -> &'static str {
        match self {
            Presence::Online => "online",
            Presence::Away => "away",
            Presence::Busy => "busy",
            Presence::Offline => "offline",
        }
    }
}

/// Small status dot (8–10 px) with optional presence label.
pub fn presence_dot(s: &Style, presence: Presence, size: f32) -> El {
    el().size(size, size)
        .radius(size / 2.0)
        .fill(presence.color(s))
        .border(1.5, s.surface_1)
}
