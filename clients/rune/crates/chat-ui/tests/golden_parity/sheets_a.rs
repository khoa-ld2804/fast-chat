//! Sheet layout, card composition, and swatch strips for golden sheets.

use chat_ui::kit::*;
use chat_ui::theme::scale;
use rune::{El, col, el, row, text};

use super::catalog::family_for;
use super::specimens::component_body;
use super::state::GoldenState;

pub(super) fn swatch_strip(s: &Style) -> El {
    let t = s.tokens();
    let colors: [(&str, rune::Color); 10] = [
        ("surface_0", t.surface_0),
        ("surface_1", t.surface_1),
        ("surface_2", t.surface_2),
        ("inset", t.surface_inset),
        ("accent", t.accent),
        ("accent_2", t.accent_2),
        ("success", t.success),
        ("warning", t.warning),
        ("danger", t.danger),
        ("text", t.text_primary),
    ];
    let mut strip = row().w_full().gap(6.0).flex_wrap();
    for (name, color) in colors {
        strip = strip.child(
            col()
                .w(if s.is_compact() { 64.0 } else { 132.0 })
                .gap(3.0)
                .child(
                    el().w_full()
                        .h(22.0)
                        .radius(scale::RADIUS_SM)
                        .fill(color)
                        .border(1.0, t.border_subtle),
                )
                .child(
                    text(name.to_string())
                        .font(s.mono(8.5, 500.0))
                        .color(t.text_tertiary),
                ),
        );
    }
    strip
}

pub(super) fn component_card(st: &GoldenState, id: &str, width: Option<f32>) -> El {
    let s = &st.style;
    let t = s.tokens();
    let compact = s.is_compact();
    let header = row()
        .w_full()
        .items_center()
        .gap(8.0)
        .child(
            text(id.to_string())
                .font(s.display(if compact { 16.0 } else { 15.0 }, 700.0))
                .color(t.text_primary),
        )
        .child(el().grow(1.0))
        .child(
            text(format!("canonical · {}", family_for(id).slug))
                .font(s.mono(8.5, 500.0))
                .color(t.text_tertiary),
        );
    let mut card = col()
        .key(format!("gp::{id}"))
        .min_w(0.0)
        .padding(if compact { 12.0 } else { 14.0 })
        .gap(10.0)
        .fill(t.surface_1)
        .child(header)
        .child(component_body(id, st));
    card = if compact {
        card.w_full()
    } else if let Some(w) = width {
        card.w(w)
    } else {
        card
    };
    s.radius(card, Radius::Lg)
}


