use rune::{El, col, row, text};

use super::super::style::{BorderKind, Radius, Style};
use crate::theme::scale;

/* ---------------------------------- card --------------------------------- */

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum CardVariant {
    Elevated,
    Outlined,
    Inset,
}

impl CardVariant {
    pub const ALL: [CardVariant; 3] = [
        CardVariant::Elevated,
        CardVariant::Outlined,
        CardVariant::Inset,
    ];

    pub const fn id(self) -> &'static str {
        match self {
            CardVariant::Elevated => "elevated",
            CardVariant::Outlined => "outlined",
            CardVariant::Inset => "inset",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum CardPadding {
    None,
    Sm,
    Md,
    Lg,
}

impl CardPadding {
    pub const ALL: [CardPadding; 4] = [
        CardPadding::None,
        CardPadding::Sm,
        CardPadding::Md,
        CardPadding::Lg,
    ];

    pub const fn value(self) -> f32 {
        match self {
            CardPadding::None => 0.0,
            CardPadding::Sm => 12.0,
            CardPadding::Md => 16.0,
            CardPadding::Lg => 20.0,
        }
    }

    pub const fn id(self) -> &'static str {
        match self {
            CardPadding::None => "none",
            CardPadding::Sm => "sm",
            CardPadding::Md => "md",
            CardPadding::Lg => "lg",
        }
    }
}

/// Feature surface container (generous radius-2xl, three elevations).
pub struct Card {
    variant: CardVariant,
    padding: CardPadding,
    gap: f32,
    width: Option<f32>,
    children: Vec<El>,
}

impl Card {
    pub fn new() -> Self {
        Self {
            variant: CardVariant::Elevated,
            padding: CardPadding::Md,
            gap: scale::SPACE_2,
            width: None,
            children: Vec::new(),
        }
    }

    pub fn variant(mut self, variant: CardVariant) -> Self {
        self.variant = variant;
        self
    }

    pub fn padding(mut self, padding: CardPadding) -> Self {
        self.padding = padding;
        self
    }

    pub fn gap(mut self, gap: f32) -> Self {
        self.gap = gap;
        self
    }

    pub fn width(mut self, width: f32) -> Self {
        self.width = Some(width);
        self
    }

    pub fn child(mut self, child: El) -> Self {
        self.children.push(child);
        self
    }

    pub fn build(self, s: &Style) -> El {
        let t = s.tokens();
        let pad = self.padding.value();
        let mut c = col().gap(self.gap);
        c = if let Some(w) = self.width {
            c.w(w)
        } else {
            c.w_full()
        };
        if pad > 0.0 {
            c = c.padding(pad);
        }
        c = c.children(self.children);
        c = match self.variant {
            CardVariant::Elevated => {
                let c = c.fill(t.surface_1);
                let c = s.border(c, BorderKind::Subtle);
                if s.is_handdrawn() {
                    s.lift(c, 2.0)
                } else {
                    c.shadow(
                        2.0,
                        8.0,
                        t.text_primary.alpha(if t.dark { 0.28 } else { 0.08 }),
                    )
                }
            }
            CardVariant::Outlined => s.border(c.fill(t.surface_1), BorderKind::Subtle),
            CardVariant::Inset => s.border(c.fill(t.surface_inset), BorderKind::Subtle),
        };
        s.radius(c, Radius::Xl2)
    }
}

impl Default for Card {
    fn default() -> Self {
        Self::new()
    }
}

/// Shorthand elevated card.
pub fn card(s: &Style, variant: CardVariant, children: Vec<El>) -> El {
    let mut c = Card::new().variant(variant);
    for child in children {
        c = c.child(child);
    }
    c.build(s)
}

/// Card title, optional supporting line and trailing actions.
pub fn card_header(
    s: &Style,
    title: impl Into<String>,
    description: Option<&str>,
    action: Option<El>,
) -> El {
    let t = s.tokens();
    let mut left = col().gap(2.0).grow(1.0).min_w(0.0).child(
        text(title.into())
            .font(s.display(15.0, 680.0))
            .color(t.text_primary)
            .wrap(),
    );
    if let Some(desc) = description {
        left = left.child(
            text(desc.to_string())
                .font(s.ui(12.5, 400.0))
                .color(t.text_secondary)
                .wrap(),
        );
    }
    let mut r = row().w_full().items_start().gap(scale::SPACE_3).child(left);
    if let Some(action) = action {
        r = r.child(action);
    }
    r
}
