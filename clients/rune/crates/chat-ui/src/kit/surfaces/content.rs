use rune::{El, Icon, col, el, icon, row, text};

use super::super::style::{BorderKind, Radius, Style, Tone};
use crate::icons;
use crate::theme::scale;

static ALERT: Icon = Icon {
    name: "kit-alert",
    view: 24.0,
    body: r#"<circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/>"#,
};

/* -------------------------------- divider -------------------------------- */

/// Horizontal hairline divider.
pub fn divider(s: &Style) -> El {
    el().w_full().h(1.0).fill(s.border_subtle)
}

/// Horizontal divider with a centered Geist Mono caption.
pub fn divider_label(s: &Style, label: impl Into<String>) -> El {
    row()
        .w_full()
        .items_center()
        .gap(scale::SPACE_3)
        .child(el().h(1.0).grow(1.0).fill(s.border_subtle))
        .child(
            text(label.into())
                .font(s.mono_label())
                .color(s.text_tertiary),
        )
        .child(el().h(1.0).grow(1.0).fill(s.border_subtle))
}

/// Vertical hairline for toolbars (36 px tall by default).
pub fn divider_vertical(s: &Style, height: f32) -> El {
    el().w(1.0).h(height).fill(s.border_subtle)
}

/* ------------------------------- empty state ------------------------------ */

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum EmptySize {
    Sm,
    Md,
}

/// Empty/placeholder state with icon tile, display title, description and
/// optional action cluster.
pub fn empty_state(
    s: &Style,
    glyph_icon: Option<&'static Icon>,
    title: impl Into<String>,
    description: Option<&str>,
    action: Option<El>,
    size: EmptySize,
) -> El {
    let t = s.tokens();
    let compact = size == EmptySize::Sm;
    let mut c = col()
        .w_full()
        .items_center()
        .px(if compact { 16.0 } else { 24.0 })
        .py(if compact { 28.0 } else { 44.0 })
        .gap(0.0);
    if let Some(g) = glyph_icon {
        let tile = el()
            .size(
                if compact { 36.0 } else { 44.0 },
                if compact { 36.0 } else { 44.0 },
            )
            .center()
            .fill(t.surface_2)
            .child(icon(g, if compact { 17.0 } else { 20.0 }).color(t.text_tertiary));
        let tile = s.border(s.radius(tile, Radius::Xl2), BorderKind::Subtle);
        c = c.child(tile);
    }
    c = c.child(
        text(title.into())
            .font(s.display(if compact { 14.0 } else { 15.0 }, 680.0))
            .color(t.text_primary)
            .wrap(),
    );
    if let Some(desc) = description {
        c = c.child(
            col().w_full().max_w(360.0).items_center().child(
                text(desc.to_string())
                    .font(s.ui(13.0, 400.0))
                    .color(t.text_secondary)
                    .wrap(),
            ),
        );
    }
    if let Some(action) = action {
        c = c.child(
            col()
                .w_full()
                .items_center()
                .pt(scale::SPACE_4)
                .child(action),
        );
    }
    c
}

/* --------------------------------- callout -------------------------------- */

/// Tinted/outlined notice panel used for auth errors, pinned banners, sync
/// warnings and docs blockquotes. Matches the web Callout: tone fill, 1 px tone
/// border, radius 7, leading status icon and optional title.
pub fn callout(s: &Style, tone: Tone, title: Option<&str>, body: impl Into<String>) -> El {
    let p = s.tone(tone);
    let mut c = col().w_full().gap(3.0).padding(scale::SPACE_3).fill(p.bg);
    c = s.radius(c, Radius::Lg);
    c = c.border(
        1.0,
        if tone == Tone::Neutral {
            s.border_subtle
        } else {
            p.border
        },
    );
    if let Some(title) = title {
        c = c.child(
            text(title.to_string())
                .font(s.display(14.0, 650.0))
                .color(if tone == Tone::Neutral {
                    s.text_primary
                } else {
                    p.fg
                })
                .wrap(),
        );
    }
    c.child(
        text(body.into())
            .font(s.ui(13.0, 400.0))
            .color(if tone == Tone::Neutral {
                s.text_secondary
            } else {
                s.text_primary
            })
            .wrap(),
    )
}

/* ---------------------------------- toast --------------------------------- */

/// Result/alert notification (flat editorial notice, 16 px radius on paper).
pub fn toast(
    s: &Style,
    tone: Tone,
    title: impl Into<String>,
    description: Option<&str>,
    dismissible: bool,
) -> El {
    let t = s.tokens();
    let p = s.tone(tone);
    let title: String = title.into();
    let label = match tone {
        Tone::Neutral => "NOTICE",
        Tone::Accent => "INFO",
        Tone::Success => "DONE",
        Tone::Warning => "WARNING",
        Tone::Danger => "ERROR",
    };
    let g: &'static Icon = match tone {
        Tone::Neutral | Tone::Accent => icons::BELL,
        Tone::Success => icons::CHECK,
        Tone::Warning | Tone::Danger => &ALERT,
    };
    let icon_tile = el()
        .size(20.0, 20.0)
        .center()
        .fill(p.bg)
        .child(icon(g, 12.0).color(p.fg));
    let icon_tile = s.radius(icon_tile, Radius::Sm);
    let mut body = col()
        .gap(0.0)
        .grow(1.0)
        .min_w(0.0)
        .child(text(label.to_string()).font(s.mono(9.0, 600.0)).color(p.fg));
    body = body.child(
        col().pt(4.0).gap(2.0).w_full().child(
            text(title.clone())
                .font(s.ui(13.0, 600.0))
                .color(t.text_primary)
                .wrap(),
        ),
    );
    if let Some(desc) = description {
        body = body.child(
            text(desc.to_string())
                .font(s.ui(12.5, 400.0))
                .color(t.text_secondary)
                .wrap(),
        );
    }
    let mut r = row()
        .role(if matches!(tone, Tone::Warning | Tone::Danger) {
            "alert"
        } else {
            "status"
        })
        .label(title)
        .w_full()
        .items_start()
        .gap(10.0)
        .px(12.0)
        .py(10.0)
        .fill(t.surface_1)
        .child(icon_tile)
        .child(body);
    if dismissible {
        r = r.child(
            el().role("button")
                .label("Dismiss notification")
                .size(24.0, 24.0)
                .radius(12.0)
                .center()
                .hover(t.surface_2)
                .child(icon(icons::X, 14.0).color(t.text_tertiary)),
        );
    }
    s.border(s.radius(r, Radius::Sm), BorderKind::Strong)
}
