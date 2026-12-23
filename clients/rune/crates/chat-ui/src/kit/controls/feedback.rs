use rune::{Color, El, Icon, col, el, icon, row};

use super::super::style::{Radius, Style, Tone};
use crate::theme::scale;

static SPINNER: Icon = Icon {
    name: "kit-spinner",
    view: 24.0,
    body: r#"<path d="M21 12a9 9 0 1 1-6.219-8.56"/>"#,
};

/* -------------------------- spinner / skeleton --------------------------- */

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum SpinnerSize {
    Xs,
    Sm,
    Md,
    Lg,
    Custom(f32),
}

impl SpinnerSize {
    pub const ALL: [SpinnerSize; 4] = [
        SpinnerSize::Xs,
        SpinnerSize::Sm,
        SpinnerSize::Md,
        SpinnerSize::Lg,
    ];

    pub const fn px(self) -> f32 {
        match self {
            SpinnerSize::Xs => 12.0,
            SpinnerSize::Sm => 16.0,
            SpinnerSize::Md => 20.0,
            SpinnerSize::Lg => 28.0,
            SpinnerSize::Custom(px) => px,
        }
    }

    pub const fn id(self) -> &'static str {
        match self {
            SpinnerSize::Xs => "xs",
            SpinnerSize::Sm => "sm",
            SpinnerSize::Md => "md",
            SpinnerSize::Lg => "lg",
            SpinnerSize::Custom(_) => "custom",
        }
    }
}

impl From<f32> for SpinnerSize {
    fn from(px: f32) -> Self {
        Self::Custom(px)
    }
}

/// Static activity ring in the requested color.
pub fn spinner(s: &Style, size: impl Into<SpinnerSize>, color: Color) -> El {
    let _ = s;
    icon(&SPINNER, size.into().px()).color(color)
}

/// Neutral rounded skeleton block (surface_2).
pub fn skeleton(s: &Style, width: f32, height: f32) -> El {
    s.radius(
        el().w(width).h(height).fill(s.surface_2).opacity(0.75),
        Radius::Sm,
    )
}

/// Circular skeleton placeholder.
pub fn skeleton_circle(s: &Style, size: f32) -> El {
    el().size(size, size)
        .radius(size / 2.0)
        .fill(s.surface_2)
        .opacity(0.75)
}

/// Placeholder row: circular avatar + two text bars.
pub fn skeleton_row(s: &Style) -> El {
    row()
        .w_full()
        .items_center()
        .gap(scale::SPACE_3)
        .child(skeleton_circle(s, 30.0))
        .child(
            col()
                .grow(1.0)
                .min_w(0.0)
                .gap(6.0)
                .child(skeleton(s, 120.0, 10.0))
                .child(skeleton(s, 180.0, 8.0)),
        )
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ProgressBarSize {
    Xs,
    Sm,
    Md,
    Lg,
}

impl ProgressBarSize {
    pub const ALL: [ProgressBarSize; 4] = [
        ProgressBarSize::Xs,
        ProgressBarSize::Sm,
        ProgressBarSize::Md,
        ProgressBarSize::Lg,
    ];

    pub const fn height(self) -> f32 {
        match self {
            ProgressBarSize::Xs => 2.0,
            ProgressBarSize::Sm => 3.0,
            ProgressBarSize::Md => 4.0,
            ProgressBarSize::Lg => 6.0,
        }
    }

    pub const fn id(self) -> &'static str {
        match self {
            ProgressBarSize::Xs => "xs",
            ProgressBarSize::Sm => "sm",
            ProgressBarSize::Md => "md",
            ProgressBarSize::Lg => "lg",
        }
    }
}

/// Progress bar used by password strength and upload rows (default Lg: 6 px).
pub fn progress_bar(s: &Style, width: f32, fraction: f32, tone: Tone) -> El {
    progress_bar_sized(s, width, fraction, tone, ProgressBarSize::Lg)
}

/// Progress bar in an explicit web-matched height (Xs 2, Sm 3, Md 4, Lg 6 px).
pub fn progress_bar_sized(
    s: &Style,
    width: f32,
    fraction: f32,
    tone: Tone,
    size: ProgressBarSize,
) -> El {
    let p = s.tone(tone);
    let pct = fraction.clamp(0.0, 1.0);
    let height = size.height();
    let radius = height / 2.0;
    row()
        .w(width)
        .h(height)
        .radius(radius)
        .fill(s.surface_2)
        .clip_rounded(radius)
        .child(
            el().w((width * pct).max(0.0))
                .h(height)
                .radius(radius)
                .fill(p.solid),
        )
}
