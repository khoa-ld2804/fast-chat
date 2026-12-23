//! Hover/focus tooltips: native Rune `.help(...)` attachment plus an
//! always-present anchored label/panel overlay for polished parity surfaces.
//!
//! Mirrors `clients/web/src/components/ui/Tooltip.tsx` (`side` placement,
//! hover delay, shortcut hint, simple label vs. titled panel).

use rune::{Align, El, Side, col, row, text};

use super::controls::kbd;
use super::style::{BorderKind, Radius, Style};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum TooltipSide {
    Top,
    Bottom,
    Left,
    Right,
}

impl TooltipSide {
    pub const ALL: [TooltipSide; 4] = [
        TooltipSide::Top,
        TooltipSide::Bottom,
        TooltipSide::Left,
        TooltipSide::Right,
    ];

    pub const fn id(self) -> &'static str {
        match self {
            TooltipSide::Top => "top",
            TooltipSide::Bottom => "bottom",
            TooltipSide::Left => "left",
            TooltipSide::Right => "right",
        }
    }

    pub const fn side(self) -> Side {
        match self {
            TooltipSide::Top => Side::Top,
            TooltipSide::Bottom => Side::Bottom,
            TooltipSide::Left => Side::Left,
            TooltipSide::Right => Side::Right,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum TooltipVariant {
    /// Single-line inverted hint label (web default).
    Label,
    /// Titled panel with supporting detail and optional shortcut footer.
    Panel,
}

/// Tooltip spec consumed by either [`Tooltip::attach`] (native hover/focus
/// help) or [`Tooltip::build`] (anchored overlay at a keyed anchor).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Tooltip {
    content: String,
    detail: Option<String>,
    side: TooltipSide,
    variant: TooltipVariant,
    delay_ms: u32,
    shortcut: Option<String>,
}

impl Tooltip {
    /// Simple single-line hint.
    pub fn label(content: impl Into<String>) -> Self {
        Self {
            content: content.into(),
            detail: None,
            side: TooltipSide::Top,
            variant: TooltipVariant::Label,
            delay_ms: 250,
            shortcut: None,
        }
    }

    /// Titled panel with supporting copy.
    pub fn panel(title: impl Into<String>, detail: impl Into<String>) -> Self {
        Self {
            content: title.into(),
            detail: Some(detail.into()),
            side: TooltipSide::Top,
            variant: TooltipVariant::Panel,
            delay_ms: 250,
            shortcut: None,
        }
    }

    pub fn side(mut self, side: TooltipSide) -> Self {
        self.side = side;
        self
    }

    pub fn variant(mut self, variant: TooltipVariant) -> Self {
        self.variant = variant;
        self
    }

    /// Hover-rest delay in milliseconds before the hint opens.
    pub fn delay_ms(mut self, delay_ms: u32) -> Self {
        self.delay_ms = delay_ms;
        self
    }

    /// Keyboard shortcut hint (e.g. "⌘K" or "Esc").
    pub fn shortcut(mut self, shortcut: impl Into<String>) -> Self {
        self.shortcut = Some(shortcut.into());
        self
    }

    /// Attach native Rune help to a trigger element (`.help` / `.help_side` /
    /// `.help_delay` / `.help_keys`), so hover, focus and accessibility
    /// tooltips follow the platform layer.
    pub fn attach(&self, trigger: El) -> El {
        let mut help = trigger
            .help(self.content.clone())
            .help_side(self.side.side());
        if self.delay_ms > 0 {
            help = help.help_delay(self.delay_ms as f64 / 1000.0);
        }
        if let Some(detail) = &self.detail {
            help = help.help_row(detail.clone());
        }
        if let Some(shortcut) = &self.shortcut {
            help = help.help_keys([rune::HelpKey::text(shortcut.clone())]);
        }
        help
    }

    /// Render an anchored tooltip overlay placed on `side` of `anchor_key`.
    ///
    /// Attach the returned overlay at the root (or alongside the anchor) so it
    /// escapes clipping ancestors; callers drive visibility/delay through their
    /// controller and this method supplies the real token-driven surface.
    pub fn build(&self, s: &Style, anchor_key: impl Into<String>) -> El {
        let t = s.tokens();
        let anchor: String = anchor_key.into();
        let overlay = match self.variant {
            TooltipVariant::Label => {
                let mut label = row()
                    .role("tooltip")
                    .gap(6.0)
                    .items_center()
                    .px(8.0)
                    .py(4.0)
                    .fill(t.text_primary)
                    .child(
                        text(self.content.clone())
                            .font(s.ui(11.5, 550.0))
                            .color(t.surface_0),
                    );
                if let Some(shortcut) = &self.shortcut {
                    label = label.child(
                        text(shortcut.clone())
                            .font(s.mono(9.5, 600.0))
                            .color(t.surface_0.alpha(0.72)),
                    );
                }
                let label = s.radius(label, Radius::Sm);
                if s.is_handdrawn() {
                    s.lift(label, 2.0)
                } else {
                    label.shadow(
                        6.0,
                        14.0,
                        t.text_primary.alpha(if t.dark { 0.6 } else { 0.2 }),
                    )
                }
            }
            TooltipVariant::Panel => {
                let mut panel = col()
                    .role("tooltip")
                    .max_w(260.0)
                    .gap(4.0)
                    .padding(8.0)
                    .fill(t.surface_0)
                    .child(
                        text(self.content.clone())
                            .font(s.ui(12.0, 600.0))
                            .color(t.text_primary),
                    );
                if let Some(detail) = &self.detail {
                    panel = panel.child(
                        text(detail.clone())
                            .font(s.ui(11.5, 400.0))
                            .color(t.text_secondary)
                            .wrap(),
                    );
                }
                if let Some(shortcut) = &self.shortcut {
                    panel = panel.child(
                        row()
                            .items_center()
                            .gap(5.0)
                            .child(kbd(s, shortcut.clone()))
                            .child(
                                text("shortcut".to_string())
                                    .font(s.mono(9.0, 500.0))
                                    .color(t.text_tertiary),
                            ),
                    );
                }
                let panel = s.radius(panel, Radius::Md);
                let panel = s.border(panel, BorderKind::Strong);
                if s.is_handdrawn() {
                    s.lift(panel, 2.0)
                } else {
                    panel.shadow(
                        8.0,
                        22.0,
                        t.text_primary.alpha(if t.dark { 0.55 } else { 0.18 }),
                    )
                }
            }
        };
        overlay.anchored(anchor, self.side.side(), Align::Center, 8.0)
    }
}

/// Simple label tooltip anchored to `anchor_key`.
pub fn tooltip(
    s: &Style,
    anchor_key: impl Into<String>,
    content: impl Into<String>,
    side: TooltipSide,
) -> El {
    Tooltip::label(content).side(side).build(s, anchor_key)
}

/// Titled panel tooltip anchored to `anchor_key`.
pub fn tooltip_panel(
    s: &Style,
    anchor_key: impl Into<String>,
    title: impl Into<String>,
    detail: impl Into<String>,
    side: TooltipSide,
) -> El {
    Tooltip::panel(title, detail)
        .side(side)
        .build(s, anchor_key)
}
