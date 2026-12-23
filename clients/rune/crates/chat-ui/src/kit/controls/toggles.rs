use rune::{El, col, el, row, text};

use super::super::style::{BorderKind, Radius, Style};
use crate::icons;
use crate::theme::scale;

/* ---------------------------- switch / checkbox --------------------------- */

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum SwitchSize {
    Xs,
    Sm,
    Md,
}

impl SwitchSize {
    pub const ALL: [SwitchSize; 3] = [SwitchSize::Xs, SwitchSize::Sm, SwitchSize::Md];

    pub const fn track(self) -> (f32, f32) {
        match self {
            SwitchSize::Xs => (32.0, 18.0),
            SwitchSize::Sm => (36.0, 20.0),
            SwitchSize::Md => (44.0, 24.0),
        }
    }

    pub const fn knob(self) -> f32 {
        match self {
            SwitchSize::Xs => 12.0,
            SwitchSize::Sm => 16.0,
            SwitchSize::Md => 20.0,
        }
    }

    pub const fn id(self) -> &'static str {
        match self {
            SwitchSize::Xs => "xs",
            SwitchSize::Sm => "sm",
            SwitchSize::Md => "md",
        }
    }
}

fn switch_track(s: &Style, on: bool, size: SwitchSize) -> El {
    let t = s.tokens();
    let (width, height) = size.track();
    let knob_px = size.knob();
    let track = if on { t.accent } else { t.border_strong };
    let knob_color = if on { t.text_on_accent } else { t.surface_1 };
    let knob = el()
        .size(knob_px, knob_px)
        .radius(knob_px / 2.0)
        .fill(knob_color);
    let inner = if on {
        row()
            .w_full()
            .items_center()
            .gap(0.0)
            .child(el().grow(1.0))
            .child(knob)
    } else {
        row()
            .w_full()
            .items_center()
            .gap(0.0)
            .child(knob)
            .child(el().grow(1.0))
    };
    row()
        .w(width)
        .h(height)
        .px(2.0)
        .radius(height / 2.0)
        .items_center()
        .fill(track)
        .hover(if on { t.accent_hover } else { t.text_tertiary })
        .child(inner)
}

/// On/off switch track with a knob (default Md: 44 × 24 pill, 20 px knob).
pub fn switch(s: &Style, on: bool) -> El {
    switch_sized(s, on, SwitchSize::Md)
}

/// On/off switch track in an explicit web-matched size (Xs 32 × 18, Sm 36 × 20, Md 44 × 24).
pub fn switch_sized(s: &Style, on: bool, size: SwitchSize) -> El {
    switch_track(s, on, size)
        .role("switch")
        .label(if on { "On" } else { "Off" })
}

/// Switch plus label/description row. Attach `.key(...)` / `.on_press(...)` to
/// the returned row; its accessibility label is `label`.
pub fn switch_row(s: &Style, label: impl Into<String>, description: Option<&str>, on: bool) -> El {
    switch_row_sized(s, label, description, on, SwitchSize::Md)
}

/// Switch row with an explicit web-matched switch size.
pub fn switch_row_sized(
    s: &Style,
    label: impl Into<String>,
    description: Option<&str>,
    on: bool,
    size: SwitchSize,
) -> El {
    let label = label.into();
    let t = s.tokens();
    let mut texts = col().gap(1.0).grow(1.0).min_w(0.0).child(
        text(label.clone())
            .font(s.ui(13.0, 560.0))
            .color(t.text_primary)
            .wrap(),
    );
    if let Some(desc) = description {
        texts = texts.child(
            text(desc.to_string())
                .font(s.ui(11.5, 400.0))
                .color(t.text_tertiary)
                .wrap(),
        );
    }
    row()
        .role("switch")
        .label(label)
        .w_full()
        .items_center()
        .gap(scale::SPACE_3)
        .child(texts)
        .child(switch_sized(s, on, size))
}

/// Checkbox visual state matching the FigCraft/Web library trio.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum CheckboxState {
    Checked,
    Unchecked,
    Indeterminate,
}

impl CheckboxState {
    pub const ALL: [CheckboxState; 3] = [
        CheckboxState::Checked,
        CheckboxState::Unchecked,
        CheckboxState::Indeterminate,
    ];
}

/// Small 16 px checkbox square (`✓` / `−` in accent when active).
pub fn checkbox(s: &Style, checked: bool) -> El {
    checkbox_state(
        s,
        if checked {
            CheckboxState::Checked
        } else {
            CheckboxState::Unchecked
        },
    )
}

/// Checkbox with explicit checked / unchecked / indeterminate state.
pub fn checkbox_state(s: &Style, state: CheckboxState) -> El {
    let t = s.tokens();
    let active = state != CheckboxState::Unchecked;
    let mut box_el =
        el().size(16.0, 16.0)
            .center()
            .fill(if active { t.accent } else { t.surface_1 });
    box_el = s.radius(box_el, Radius::Sm);
    box_el = s.border(
        box_el,
        if active {
            BorderKind::Accent
        } else {
            BorderKind::Strong
        },
    );
    match state {
        CheckboxState::Checked => {
            box_el = box_el.child(icons::glyph(icons::CHECK, 11.0, t.text_on_accent));
        }
        CheckboxState::Indeterminate => {
            box_el = box_el.child(icons::glyph(icons::MINUS, 11.0, t.text_on_accent));
        }
        CheckboxState::Unchecked => {}
    }
    box_el
}

/* ---------------------------------- kbd ---------------------------------- */

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum KbdSize {
    Sm,
    Md,
}

impl KbdSize {
    pub const ALL: [KbdSize; 2] = [KbdSize::Sm, KbdSize::Md];

    pub const fn height(self) -> f32 {
        match self {
            KbdSize::Sm => 20.0,
            KbdSize::Md => 24.0,
        }
    }

    pub const fn font_px(self) -> f32 {
        match self {
            KbdSize::Sm => 11.0,
            KbdSize::Md => 11.5,
        }
    }

    pub const fn id(self) -> &'static str {
        match self {
            KbdSize::Sm => "sm",
            KbdSize::Md => "md",
        }
    }
}

/// Inline keycap (`⌘K`, `Esc`, `⇧E`) in Geist Mono metadata style.
pub fn kbd(s: &Style, label: impl Into<String>) -> El {
    kbd_sized(s, label, KbdSize::Sm)
}

/// Inline keycap in an explicit web-matched size (Sm 20 px, Md 24 px).
pub fn kbd_sized(s: &Style, label: impl Into<String>, size: KbdSize) -> El {
    let height = size.height();
    let k = row()
        .h(height)
        .min_w(height)
        .px(6.0)
        .center()
        .fill(s.surface_1)
        .child(
            text(crate::primitives::platform_keycap(label))
                .font(s.mono(size.font_px(), 500.0))
                .color(s.text_secondary),
        );
    s.border(s.radius(k, Radius::Md), BorderKind::Subtle)
}
