//! Search shell layout, compact/desktop views and the public `view` entrypoint.

use chat_ui::kit::{self, Button as KitButton, ButtonSize, ButtonVariant, Style};
use chat_ui::theme::{ChatTokens, scale};

use rune::{Cx, El, Key, KeyEvent, Tx, col, row};

use crate::controller::SearchAction;

use super::chips::{chips_row, filter_chips, scope_chips};
use super::host::SearchHost;
use super::keys::handle_key_event;
use super::recent::search_input;
use super::results::{footer, results_body};

pub(super) fn style(t: &ChatTokens, compact: bool) -> Style {
    Style::new(*t).compact(compact)
}

fn header<S: SearchHost + 'static>(state: &S, s: &Style, compact: bool) -> El {
    let close = KitButton::new("Close")
        .variant(ButtonVariant::Ghost)
        .size(ButtonSize::Sm)
        .build(s)
        .key("search-close")
        .on_press(|s: &mut S| {
            s.search_mut().dispatch(SearchAction::Close);
        });
    row()
        .key("search-header")
        .w_full()
        .px(scale::SPACE_3)
        .py(if compact {
            scale::SPACE_2
        } else {
            scale::SPACE_3
        })
        .gap(scale::SPACE_2)
        .items_center()
        .child(search_input(state, s, compact))
        .child(close)
}

fn filters_panel<S: SearchHost + 'static>(state: &S, s: &Style) -> El {
    col()
        .key("search-filters")
        .w_full()
        .gap(scale::SPACE_2)
        .px(scale::SPACE_3)
        .pb(scale::SPACE_3)
        .child(chips_row(scope_chips(state, s)))
        .child(chips_row(filter_chips(state, s)))
}

fn compact_view<S: SearchHost + 'static>(
    state: &S,
    t: &ChatTokens,
    safe: [f32; 4],
    keyboard: f32,
) -> El {
    let s = style(t, true);
    let top = safe[0];
    let right = safe[1];
    let bottom = (safe[2] + keyboard).max(0.0);
    let left = safe[3];
    col()
        .key("search-root")
        .w_full()
        .h_full()
        .fill(t.surface_0)
        .shape(t.paper_shape())
        .pt(top)
        .pr(right)
        .pb(bottom)
        .pl(left)
        .child(header(state, &s, true))
        .child(filters_panel(state, &s))
        .child(row().w_full().px(scale::SPACE_3).child(kit::divider(&s)))
        .child(results_body(state, t, true))
        .child(kit::divider(&s))
        .child(footer(state, &s, true))
}

fn desktop_view<S: SearchHost + 'static>(
    state: &S,
    t: &ChatTokens,
    width: f32,
    height: f32,
    safe: [f32; 4],
) -> El {
    let s = style(t, false);
    // Web SearchOverlay: max-w-[612px] px-6, max-h-[min(640px,82%)].
    let palette_w = (width - 2.0 * 24.0).clamp(360.0, 612.0);
    let palette_h = (height * 0.82).clamp(320.0, 640.0);
    let base = kit::overlay_panel(
        &s,
        palette_w,
        vec![
            header(state, &s, false),
            row()
                .w_full()
                .px(scale::SPACE_3)
                .child(kit::divider(&s))
                .into(),
            filters_panel(state, &s),
            row()
                .w_full()
                .px(scale::SPACE_3)
                .child(kit::divider(&s))
                .into(),
            results_body(state, t, false),
            row()
                .w_full()
                .px(scale::SPACE_3)
                .child(kit::divider(&s))
                .into(),
            footer(state, &s, false),
        ],
    )
    .key("search-palette")
    .w(palette_w)
    .h(palette_h);
    col()
        .key("search-root")
        .w_full()
        .h_full()
        .fill(t.surface_inset.alpha(if t.dark { 0.68 } else { 0.42 }))
        .pt(safe[0])
        .pr(safe[1])
        .pb(safe[2])
        .pl(safe[3])
        .items_center()
        .justify_center()
        .child(base)
}

/// Render the search overlay/screen for the host state. The returned root
/// installs `.on_key_preview` for capture-before-global Escape/Enter/arrows/
/// Tab/digit shortcuts. Embed only while `state.search().is_open()`.
pub fn view<S: SearchHost + 'static>(state: &S, cx: &mut Cx<S>) -> El {
    let dark = cx.system_dark();
    let t = state.search_tokens(dark);
    let (width, height) = cx.window_size();
    let compact = width < scale::COMPACT_BREAKPOINT;
    let safe = cx.safe_area();
    let keyboard = cx.keyboard_inset();
    let root = if compact {
        compact_view(state, &t, safe, keyboard)
    } else {
        desktop_view(state, &t, width, height, safe)
    };
    root.focusable(true)
        .role("dialog")
        .label("Search")
        .on_key_preview(|s: &mut S, ev: &KeyEvent, tx: &mut Tx| {
            let handled = handle_key_event(s, ev);
            if handled && matches!(ev.key, Key::Up | Key::Down) {
                let active = s.search().active_index();
                tx.scroll_into_view(format!("search-result-{active}"));
            }
            handled
        })
        .modal(true, |s: &mut S| {
            s.search_mut().dispatch(SearchAction::Close);
        })
}
