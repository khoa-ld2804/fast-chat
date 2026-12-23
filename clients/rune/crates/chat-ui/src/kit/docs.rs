//! Docs navigation rows: active, inactive, nested and code/proto variants.
//!
//! Mirrors `clients/web/src/components/docs/DocsNav.tsx` and the Penpot
//! `DocTreeRow` master: pill rows with optional depth indent, glyph, and a
//! mono `proto` badge for code pages.

use rune::{El, Icon, icon, row, text};

use super::style::{BorderKind, Radius, Style};
use crate::icons;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum DocTreeVariant {
    /// Current page (accent soft fill, accent border, check marker).
    Active,
    /// Regular inactive page.
    Inactive,
    /// Nested child page at depth indent with leading glyph.
    Nested,
    /// Code/proto page with trailing mono badge.
    Proto,
}

impl DocTreeVariant {
    pub const ALL: [DocTreeVariant; 4] = [
        DocTreeVariant::Active,
        DocTreeVariant::Inactive,
        DocTreeVariant::Nested,
        DocTreeVariant::Proto,
    ];

    pub const fn id(self) -> &'static str {
        match self {
            DocTreeVariant::Active => "active",
            DocTreeVariant::Inactive => "inactive",
            DocTreeVariant::Nested => "nested",
            DocTreeVariant::Proto => "proto",
        }
    }
}

/// One documentation navigation tree row.
#[derive(Debug, Clone)]
pub struct DocTreeRow {
    label: String,
    variant: DocTreeVariant,
    depth: u8,
    glyph: Option<&'static Icon>,
    badge: Option<String>,
}

impl DocTreeRow {
    pub fn new(label: impl Into<String>) -> Self {
        Self {
            label: label.into(),
            variant: DocTreeVariant::Inactive,
            depth: 0,
            glyph: None,
            badge: None,
        }
    }

    pub fn variant(mut self, variant: DocTreeVariant) -> Self {
        self.variant = variant;
        self
    }

    /// Tree depth (0 = group top level, 1+ = nested child indent).
    pub fn depth(mut self, depth: u8) -> Self {
        self.depth = depth;
        self
    }

    pub fn glyph(mut self, glyph_icon: &'static Icon) -> Self {
        self.glyph = Some(glyph_icon);
        self
    }

    pub fn badge(mut self, badge: impl Into<String>) -> Self {
        self.badge = Some(badge.into());
        self
    }

    pub fn active(self, active: bool) -> Self {
        if active {
            self.variant(DocTreeVariant::Active)
        } else if self.variant == DocTreeVariant::Active {
            self.variant(DocTreeVariant::Inactive)
        } else {
            self
        }
    }

    pub fn build(self, s: &Style) -> El {
        let t = s.tokens();
        let active = self.variant == DocTreeVariant::Active;
        let nested = self.variant == DocTreeVariant::Nested;
        let proto = self.variant == DocTreeVariant::Proto || self.badge.is_some();
        let depth = self.depth.max(if nested { 1 } else { 0 });
        let indent = (depth as f32).min(4.0) * 14.0;

        let fg = if active {
            t.text_primary
        } else if nested {
            t.text_secondary
        } else {
            t.text_secondary
        };
        let glyph_color = if active {
            t.accent_text
        } else {
            t.text_tertiary
        };

        let mut item = row()
            .role("button")
            .w_full()
            .min_w(0.0)
            .h(if s.is_compact() { 38.0 } else { 30.0 })
            .px(10.0)
            .gap(6.0)
            .items_center()
            .fill(if active {
                t.accent_soft
            } else {
                rune::Color::TRANSPARENT
            })
            .hover(if active { t.accent_soft } else { t.surface_2 });

        if let Some(g) = self.glyph {
            item = item.child(icon(g, 14.0).color(glyph_color));
        } else if nested {
            item = item.child(icon(icons::CHEVRON_RIGHT, 12.0).color(t.text_tertiary));
        }

        item = item.child(
            text(self.label.clone())
                .font(s.ui(12.5, if active { 600.0 } else { 400.0 }))
                .color(if proto && !active { t.text_primary } else { fg })
                .grow(1.0)
                .min_w(0.0)
                .truncate(),
        );

        if proto {
            let badge_label = self.badge.clone().unwrap_or_else(|| "proto".to_string());
            let badge = row()
                .h(17.0)
                .px(5.0)
                .center()
                .border(
                    1.0,
                    if active {
                        t.accent_border
                    } else {
                        t.border_subtle
                    },
                )
                .child(text(badge_label).font(s.mono(8.5, 500.0)).color(if active {
                    t.accent_text
                } else {
                    t.text_tertiary
                }));
            item = item.child(s.radius(badge, Radius::Sm));
        }

        if active {
            item = item.child(icon(icons::CHECK, 12.0).color(t.accent_text));
        }

        let item = if indent > 0.0 {
            row().w_full().min_w(0.0).pl(indent).child(item)
        } else {
            item
        };

        let item = s.radius(item, Radius::Sm);
        if active {
            s.border(item, BorderKind::Accent)
        } else {
            item
        }
    }
}

/// Convenience constructor for a docs navigation row.
pub fn doc_tree_row(s: &Style, label: impl Into<String>, variant: DocTreeVariant) -> El {
    DocTreeRow::new(label).variant(variant).build(s)
}
