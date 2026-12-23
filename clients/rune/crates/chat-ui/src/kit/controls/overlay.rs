use rune::{Color, El, Icon, col, icon, row, text};

use super::super::style::{BorderKind, Radius, Style, Tone};
use super::toggles::kbd;

/* --------------------------------- menu ---------------------------------- */

/// One dropdown/menu row.
#[derive(Debug, Clone, Copy)]
pub struct MenuItem<'a> {
    pub icon: Option<&'static Icon>,
    pub label: &'a str,
    pub shortcut: Option<&'a str>,
    pub tone: Tone,
    pub disabled: bool,
}

impl<'a> MenuItem<'a> {
    pub const fn new(label: &'a str) -> Self {
        Self {
            icon: None,
            label,
            shortcut: None,
            tone: Tone::Neutral,
            disabled: false,
        }
    }

    pub const fn icon(mut self, icon: &'static Icon) -> Self {
        self.icon = Some(icon);
        self
    }

    pub const fn shortcut(mut self, shortcut: &'a str) -> Self {
        self.shortcut = Some(shortcut);
        self
    }

    pub const fn tone(mut self, tone: Tone) -> Self {
        self.tone = tone;
        self
    }

    pub const fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }
}

/// A single menu row (34 px). Attach `.key(...)` / `.on_press(...)` here for
/// custom menus, or use [`dropdown`].
pub fn menu_item(s: &Style, item: MenuItem<'_>, active: bool) -> El {
    let t = s.tokens();
    let fg = match item.tone {
        Tone::Neutral => t.text_primary,
        other => s.tone(other).fg,
    };
    let icon_fg = match item.tone {
        Tone::Neutral => t.text_secondary,
        other => s.tone(other).fg,
    };
    let dim = if item.disabled { 0.45 } else { 1.0 };
    let mut r = row()
        .role("menuitem")
        .label(item.label.to_string())
        .w_full()
        .h(32.0)
        .px(8.0)
        .gap(10.0)
        .items_center()
        .fill(if active {
            t.surface_2
        } else {
            Color::TRANSPARENT
        })
        .hover(t.surface_2)
        .opacity(dim);
    if let Some(g) = item.icon {
        r = r.child(icon(g, 14.0).color(icon_fg));
    }
    r = r.child(
        text(item.label.to_string())
            .font(s.ui(13.0, 450.0))
            .color(fg)
            .grow(1.0)
            .min_w(0.0)
            .truncate(),
    );
    if let Some(shortcut) = item.shortcut {
        r = r.child(kbd(s, shortcut));
    }
    s.radius(r, Radius::Sm)
}

/// Menu panel surface (surface_1, strong border, medium radius + sketch lift).
pub fn menu_panel(s: &Style, width: f32, children: Vec<El>) -> El {
    let panel = col()
        .w(width)
        .padding(6.0)
        .gap(2.0)
        .fill(s.surface_1)
        .children(children);
    let panel = s.radius(panel, Radius::Md);
    let panel = s.border(panel, BorderKind::Strong);
    s.lift(panel, 2.0)
}

/// Static dropdown: panel + menu rows. Interactive menus compose [`menu_item`]
/// rows with callbacks inside [`menu_panel`] (e.g. the search match-mode filter).
pub fn dropdown(s: &Style, width: f32, items: &[MenuItem<'_>], highlighted: Option<usize>) -> El {
    let rows = items
        .iter()
        .enumerate()
        .map(|(i, item)| menu_item(s, *item, highlighted == Some(i)))
        .collect();
    menu_panel(s, width, rows)
}
