use rune::{El, col, el, icon, row, text};

use super::super::style::{BorderKind, Style};
use crate::theme::scale;

/* -------------------------------- composer ------------------------------- */

/// Message composer shell with caller-provided input control, tools and send
/// button so interactions stay at the call site.
pub struct Composer {
    editor: El,
    hint: Option<String>,
    tools: Vec<El>,
    counter: Option<String>,
    send: Option<El>,
}

impl Composer {
    pub fn new(editor: El, send: El) -> Self {
        Self {
            editor,
            hint: None,
            tools: Vec::new(),
            counter: None,
            send: Some(send),
        }
    }

    pub fn hint(mut self, hint: impl Into<String>) -> Self {
        self.hint = Some(hint.into());
        self
    }

    pub fn tool(mut self, tool: El) -> Self {
        self.tools.push(tool);
        self
    }

    pub fn counter(mut self, counter: impl Into<String>) -> Self {
        self.counter = Some(counter.into());
        self
    }

    pub fn build(self, s: &Style) -> El {
        let t = s.tokens();
        // Web parity: surface-1 well, strong 1 px border, 16 px radius.
        let mut c = col().w_full().gap(6.0).padding(12.0).fill(t.surface_1);
        c = c.radius(16.0);
        c = s.border(c, BorderKind::Strong);
        c = c.child(self.editor);
        if let Some(hint) = self.hint {
            c = c.child(
                text(hint)
                    .font(s.mono(10.0, 400.0))
                    .color(t.text_tertiary)
                    .wrap(),
            );
        }
        let mut bar = row().w_full().items_center().gap(4.0);
        for tool in self.tools {
            bar = bar.child(tool);
        }
        bar = bar.child(el().grow(1.0));
        if let Some(counter) = self.counter {
            bar = bar.child(
                text(counter)
                    .font(s.mono(9.5, 400.0))
                    .color(t.text_tertiary),
            );
        }
        if let Some(send) = self.send {
            bar = bar.child(send);
        }
        c.child(bar)
    }
}

/* ------------------------------- chat header ------------------------------ */

/// Channel/DM header: glyph, display title, optional topic and trailing
/// actions, with a hairline bottom border.
pub fn chat_header(
    s: &Style,
    glyph_icon: &'static rune::Icon,
    title: impl Into<String>,
    topic: Option<&str>,
    leading: Option<El>,
    actions: Vec<El>,
) -> El {
    let t = s.tokens();
    let title: String = title.into();
    let mut left = row().items_center().gap(8.0).min_w(0.0).grow(1.0);
    left = left
        .child(icon(glyph_icon, 15.0).color(t.accent_text))
        .child(
            text(title)
                .font(s.display(19.0, 700.0))
                .color(t.text_primary)
                .truncate(),
        );
    if let Some(topic) = topic {
        left = left
            .child(super::super::surfaces::divider_vertical(s, 16.0))
            .child(
                text(topic.to_string())
                    .font(s.ui(12.5, 400.0))
                    .color(t.text_secondary)
                    .grow(1.0)
                    .min_w(0.0)
                    .truncate(),
            );
    }
    let mut head = row()
        .w_full()
        .items_center()
        .gap(scale::SPACE_3)
        .px(scale::SPACE_4)
        .h(scale::HEADER_HEIGHT);
    if let Some(leading) = leading {
        head = head.child(leading);
    }
    head = head.child(left);
    for action in actions {
        head = head.child(action);
    }
    col()
        .w_full()
        .gap(0.0)
        .child(head)
        .child(el().w_full().h(1.0).fill(t.border_subtle))
}

/* ----------------------------- day divider / typing ----------------------- */

/// Centered day separator: hairline + Patrick Hand caption + hairline.
pub fn day_divider(s: &Style, label: impl Into<String>) -> El {
    let t = s.tokens();
    row()
        .w_full()
        .items_center()
        .gap(8.0)
        .child(el().h(1.0).grow(1.0).fill(t.border_subtle))
        .child(
            text(label.into())
                .font(s.ui(10.5, 500.0))
                .color(t.text_tertiary),
        )
        .child(el().h(1.0).grow(1.0).fill(t.border_subtle))
}

/// Typing indicator row: three 8 px dots + Patrick Hand label.
pub fn typing_indicator(s: &Style, label: impl Into<String>) -> El {
    let t = s.tokens();
    row()
        .items_center()
        .gap(6.0)
        .child(
            row()
                .items_center()
                .gap(3.0)
                .child(el().size(8.0, 8.0).radius(4.0).fill(t.accent))
                .child(el().size(8.0, 8.0).radius(4.0).fill(t.accent_border))
                .child(el().size(8.0, 8.0).radius(4.0).fill(t.accent_soft)),
        )
        .child(
            text(label.into())
                .font(s.ui(12.0, 400.0))
                .color(t.text_tertiary),
        )
}
