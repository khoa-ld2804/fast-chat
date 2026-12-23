use rune::{Color, El, Icon, el, icon, row, text};

use super::super::style::{BorderKind, Radius, Style};
use super::feedback::spinner;

/* --------------------------------- button -------------------------------- */

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ButtonVariant {
    Primary,
    Secondary,
    Subtle,
    Ghost,
    Danger,
}

impl ButtonVariant {
    pub const ALL: [ButtonVariant; 5] = [
        ButtonVariant::Primary,
        ButtonVariant::Secondary,
        ButtonVariant::Subtle,
        ButtonVariant::Ghost,
        ButtonVariant::Danger,
    ];

    pub const fn id(self) -> &'static str {
        match self {
            ButtonVariant::Primary => "primary",
            ButtonVariant::Secondary => "secondary",
            ButtonVariant::Subtle => "subtle",
            ButtonVariant::Ghost => "ghost",
            ButtonVariant::Danger => "danger",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ButtonSize {
    Sm,
    Md,
    Lg,
}

impl ButtonSize {
    pub const ALL: [ButtonSize; 3] = [ButtonSize::Sm, ButtonSize::Md, ButtonSize::Lg];

    pub const fn height(self) -> f32 {
        match self {
            ButtonSize::Sm => 32.0,
            ButtonSize::Md => 36.0,
            ButtonSize::Lg => 40.0,
        }
    }

    pub const fn px(self) -> f32 {
        match self {
            ButtonSize::Sm => 12.0,
            ButtonSize::Md => 14.0,
            ButtonSize::Lg => 16.0,
        }
    }

    pub const fn font_px(self) -> f32 {
        match self {
            ButtonSize::Sm | ButtonSize::Md => 13.0,
            ButtonSize::Lg => 14.0,
        }
    }

    pub const fn id(self) -> &'static str {
        match self {
            ButtonSize::Sm => "sm",
            ButtonSize::Md => "md",
            ButtonSize::Lg => "lg",
        }
    }
}

/// Builder for the five button tones × three heights, with optional leading
/// icon, loading spinner, disabled state and full-width fill.
pub struct Button {
    label: String,
    variant: ButtonVariant,
    size: ButtonSize,
    leading: Option<&'static Icon>,
    loading: bool,
    disabled: bool,
    full_width: bool,
}

impl Button {
    pub fn new(label: impl Into<String>) -> Self {
        Self {
            label: label.into(),
            variant: ButtonVariant::Primary,
            size: ButtonSize::Md,
            leading: None,
            loading: false,
            disabled: false,
            full_width: false,
        }
    }

    pub fn variant(mut self, variant: ButtonVariant) -> Self {
        self.variant = variant;
        self
    }

    pub fn size(mut self, size: ButtonSize) -> Self {
        self.size = size;
        self
    }

    pub fn leading(mut self, glyph_icon: &'static Icon) -> Self {
        self.leading = Some(glyph_icon);
        self
    }

    pub fn loading(mut self, loading: bool) -> Self {
        self.loading = loading;
        self
    }

    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }

    pub fn full_width(mut self, full_width: bool) -> Self {
        self.full_width = full_width;
        self
    }

    pub fn build(self, s: &Style) -> El {
        let t = s.tokens();
        let dim = self.disabled || self.loading;
        let (bg, fg, hover, border) = match self.variant {
            ButtonVariant::Primary => {
                (t.accent, t.text_on_accent, t.accent_hover, BorderKind::None)
            }
            ButtonVariant::Secondary => {
                (t.surface_1, t.text_primary, t.surface_2, BorderKind::Strong)
            }
            ButtonVariant::Subtle => (t.surface_2, t.text_primary, t.surface_3, BorderKind::None),
            ButtonVariant::Ghost => (
                Color::TRANSPARENT,
                t.text_secondary,
                t.surface_2,
                BorderKind::None,
            ),
            ButtonVariant::Danger => (
                t.danger,
                t.text_on_accent,
                t.danger.mix(t.text_primary, 0.12),
                BorderKind::None,
            ),
        };
        let glyph_px = if self.size == ButtonSize::Lg {
            16.0
        } else {
            14.0
        };
        let mut b = row()
            .role("button")
            .label(self.label.clone())
            .h(self.size.height())
            .px(self.size.px())
            .gap(6.0)
            .center()
            .fill(bg)
            .hover(hover);
        // Web parity: pill buttons (radius = height / 2), 36 px medium.
        let pill = self.size.height() / 2.0;
        b = b.radius(pill);
        b = s.border(b, border);
        if self.full_width {
            b = b.w_full();
        }
        if dim {
            b = b.opacity(if self.disabled { 0.5 } else { 0.85 });
        }
        if self.loading {
            b = b.child(spinner(s, glyph_px, fg));
        } else if let Some(g) = self.leading {
            b = b.child(icon(g, glyph_px).color(fg));
        }
        b.child(
            text(self.label)
                .font(s.ui(self.size.font_px(), 560.0))
                .color(fg)
                .truncate(),
        )
    }
}

/// Shorthand for a default builder.
pub fn button(s: &Style, label: impl Into<String>, variant: ButtonVariant) -> El {
    Button::new(label).variant(variant).build(s)
}

/* ------------------------------- icon button ----------------------------- */

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum IconButtonVariant {
    Ghost,
    Subtle,
    Danger,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum IconButtonSize {
    Sm,
    Md,
    /// Explicit diameter for dense toolbars (kept compatible with the old numeric API).
    Custom(f32),
}

impl IconButtonSize {
    pub const ALL: [IconButtonSize; 2] = [IconButtonSize::Sm, IconButtonSize::Md];

    pub const fn px(self) -> f32 {
        match self {
            IconButtonSize::Sm => 32.0,
            IconButtonSize::Md => 36.0,
            IconButtonSize::Custom(px) => px,
        }
    }

    pub const fn id(self) -> &'static str {
        match self {
            IconButtonSize::Sm => "sm",
            IconButtonSize::Md => "md",
            IconButtonSize::Custom(_) => "custom",
        }
    }
}

impl From<f32> for IconButtonSize {
    fn from(px: f32) -> Self {
        Self::Custom(px)
    }
}

/// Square icon-only button (web parity: Sm 32 px, Md 36 px; numeric custom sizes stay supported).
pub struct IconButton {
    icon: &'static Icon,
    label: String,
    variant: IconButtonVariant,
    active: bool,
    size: IconButtonSize,
}

impl IconButton {
    pub fn new(glyph_icon: &'static Icon, label: impl Into<String>) -> Self {
        Self {
            icon: glyph_icon,
            label: label.into(),
            variant: IconButtonVariant::Ghost,
            active: false,
            size: IconButtonSize::Md,
        }
    }

    pub fn variant(mut self, variant: IconButtonVariant) -> Self {
        self.variant = variant;
        self
    }

    pub fn active(mut self, active: bool) -> Self {
        self.active = active;
        self
    }

    pub fn size(mut self, size: impl Into<IconButtonSize>) -> Self {
        self.size = size.into();
        self
    }

    pub fn build(self, s: &Style) -> El {
        let t = s.tokens();
        let size = self.size.px();
        let (bg, fg, hover) = match self.variant {
            IconButtonVariant::Ghost if self.active => (t.surface_2, t.text_primary, t.surface_3),
            IconButtonVariant::Ghost => (Color::TRANSPARENT, t.text_secondary, t.surface_2),
            IconButtonVariant::Subtle => (t.surface_2, t.text_primary, t.surface_3),
            IconButtonVariant::Danger => (Color::TRANSPARENT, t.danger, t.danger_soft),
        };
        let mut b = el()
            .role("button")
            .label(self.label)
            .size(size, size)
            .center()
            .fill(bg)
            .hover(hover)
            .child(icon(self.icon, (size * 0.46).max(14.0)).color(fg));
        if self.active {
            b = s.border(b, BorderKind::Subtle);
        } else if self.variant == IconButtonVariant::Subtle {
            b = s.border(b, BorderKind::None);
        }
        s.radius(b, Radius::Md)
    }
}

/// Ghost icon button shorthand; attach `.key(...)` / `.on_press(...)` outside.
pub fn icon_button(s: &Style, glyph_icon: &'static Icon, label: impl Into<String>) -> El {
    IconButton::new(glyph_icon, label).build(s)
}
