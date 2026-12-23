use rune::{El, col, row, text};

use super::super::style::{Radius, Style};

/* ---------------------------------- field --------------------------------- */

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum FieldState {
    Default,
    Focused,
    Error,
    Disabled,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum FieldSize {
    Sm,
    Md,
    Lg,
}

impl FieldSize {
    pub const ALL: [FieldSize; 3] = [FieldSize::Sm, FieldSize::Md, FieldSize::Lg];

    pub const fn height(self) -> f32 {
        match self {
            FieldSize::Sm => 32.0,
            FieldSize::Md => 36.0,
            FieldSize::Lg => 40.0,
        }
    }

    pub const fn font_px(self) -> f32 {
        match self {
            FieldSize::Sm | FieldSize::Md => 13.0,
            FieldSize::Lg => 14.0,
        }
    }

    pub const fn id(self) -> &'static str {
        match self {
            FieldSize::Sm => "sm",
            FieldSize::Md => "md",
            FieldSize::Lg => "lg",
        }
    }
}

/// Text field shell wrapping a caller-provided Rune input control (`text_input`)
/// so palette, border, focus and error states live in the kit. Sizes mirror web
/// `Input`: Sm 32 px, Md 36 px (default), Lg 40 px; match the control font to
/// [`FieldSize::font_px`] at the call site.
pub struct Field {
    label: Option<String>,
    control: El,
    hint: Option<String>,
    error: Option<String>,
    state: FieldState,
    required: bool,
    size: FieldSize,
}

impl Field {
    pub fn new(control: El) -> Self {
        Self {
            label: None,
            control,
            hint: None,
            error: None,
            state: FieldState::Default,
            required: false,
            size: FieldSize::Md,
        }
    }

    pub fn size(mut self, size: FieldSize) -> Self {
        self.size = size;
        self
    }

    pub fn label(mut self, label: impl Into<String>) -> Self {
        self.label = Some(label.into());
        self
    }

    pub fn hint(mut self, hint: impl Into<String>) -> Self {
        self.hint = Some(hint.into());
        self
    }

    pub fn error(mut self, error: impl Into<String>) -> Self {
        self.error = Some(error.into());
        self.state = FieldState::Error;
        self
    }

    pub fn state(mut self, state: FieldState) -> Self {
        self.state = state;
        self
    }

    pub fn required(mut self, required: bool) -> Self {
        self.required = required;
        self
    }

    pub fn build(self, s: &Style) -> El {
        let t = s.tokens();
        let (bg, border_color, border_w) = match self.state {
            FieldState::Default => (t.surface_inset, t.border_subtle, 1.0),
            FieldState::Focused => (t.surface_inset, t.accent_border, 1.5),
            FieldState::Error => (t.surface_inset, t.danger, 1.0),
            FieldState::Disabled => (t.surface_2, t.border_subtle, 1.0),
        };
        let mut shell = row()
            .w_full()
            .h(self.size.height())
            .px(12.0)
            .gap(6.0)
            .items_center()
            .fill(bg)
            .border(border_w, border_color)
            .child(self.control.w_full().min_w(0.0));
        shell = s.radius(shell, Radius::Md);
        if self.state == FieldState::Disabled {
            shell = shell.opacity(0.65);
        }
        let mut root = col().w_full().gap(5.0);
        if let Some(label) = self.label {
            let label_text = if self.required {
                format!("{label} *")
            } else {
                label
            };
            root = root.child(
                text(label_text)
                    .font(s.ui(12.5, 560.0))
                    .color(t.text_primary)
                    .wrap(),
            );
        }
        root = root.child(shell);
        if let Some(error) = self.error {
            root = root.child(text(error).font(s.ui(11.5, 400.0)).color(t.danger).wrap());
        } else if let Some(hint) = self.hint {
            root = root.child(
                text(hint)
                    .font(s.ui(11.5, 400.0))
                    .color(t.text_tertiary)
                    .wrap(),
            );
        }
        root
    }
}

/// Shorthand field: label + control + optional message (default Md).
pub fn field(
    s: &Style,
    label: impl Into<String>,
    control: El,
    message: Option<&str>,
    error: bool,
) -> El {
    field_sized(s, label, control, message, error, FieldSize::Md)
}

/// Shorthand field with an explicit web-matched size.
pub fn field_sized(
    s: &Style,
    label: impl Into<String>,
    control: El,
    message: Option<&str>,
    error: bool,
    size: FieldSize,
) -> El {
    let mut f = Field::new(control).label(label).size(size);
    if let Some(msg) = message {
        if error {
            f = f.error(msg);
        } else {
            f = f.hint(msg);
        }
    }
    f.build(s)
}
