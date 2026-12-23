//! Results body, virtualized result rows and footer for the search view.

use std::rc::Rc;

use chat_ui::icons;
use chat_ui::kit::{self, Button as KitButton, ButtonSize, ButtonVariant, EmptySize, Style};
use chat_ui::theme::{ChatTokens, scale};

use rune::{El, GrowthSpec, ScrollSpec, col, row, text};

use crate::controller::SearchAction;
use crate::model::SearchResult;

use super::host::SearchHost;
use super::recent::{caption, recent_block, result_row, status_banners};
use super::shell::style;

pub(super) fn results_body<S: SearchHost + 'static>(
    state: &S,
    t: &ChatTokens,
    compact: bool,
) -> El {
    let s = style(t, compact);
    let st = state.search();
    let query = st.trimmed_query().to_owned();
    let results: Rc<Vec<SearchResult>> = Rc::new(st.results());
    let terms: Rc<Vec<String>> = Rc::new(st.terms());
    let active = st.active_index();
    let mut body = col()
        .key("search-results")
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .gap(2.0)
        .padding(scale::SPACE_2)
        .scroll(ScrollSpec::default());

    let banners = status_banners::<S>(state, &s);
    for banner in banners {
        body = body.child(banner);
    }

    if query.is_empty() {
        body = body.child(recent_block(state, &s));
        return body;
    }
    if results.is_empty() {
        if st.validation_error().is_some() {
            return body;
        }
        if st.is_loading() {
            let mut loading = col()
                .key("search-loading")
                .w_full()
                .gap(scale::SPACE_2)
                .padding(scale::SPACE_4);
            for _ in 0..3 {
                loading = loading.child(kit::skeleton_row(&s));
            }
            body = body.child(loading);
            return body;
        }
        let detail = if st.is_fallback() {
            "Backend unavailable — no matches in the local corpus."
        } else {
            "Try a room name, a person, a file name, or a shorter phrase."
        };
        body = body.child(
            kit::empty_state(
                &s,
                Some(icons::SEARCH),
                "No matches",
                Some(detail),
                None,
                EmptySize::Md,
            )
            .key("search-empty")
            .h(180.0),
        );
        return body;
    }
    let style_capture = s;
    let results_key = Rc::clone(&results);
    let results_build = Rc::clone(&results);
    let terms_build = Rc::clone(&terms);
    let rows = col()
        .key("search-result-rows")
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .growth(GrowthSpec::default())
        .virtual_keep_mounted_up_to(24)
        .virtual_rows_key_with(
            results.len(),
            64.0,
            move |_s: &S, index, emit| match results_key.get(index) {
                Some(_) => stack_index_key("search-result-", index, emit),
                None => stack_index_key("search-result-missing-", index, emit),
            },
            move |_s: &S, index| match results_build.get(index) {
                Some(result) => {
                    result_row::<S>(&style_capture, result, index, index == active, &terms_build)
                }
                None => col().key("search-result-missing").w_full().h(0.0),
            },
        );
    body = body.child(rows);
    body
}

fn stack_index_key(prefix: &str, index: usize, emit: &mut dyn FnMut(&str)) {
    let mut digits = [0u8; 20];
    let mut n = 0;
    let mut value = index;
    loop {
        digits[n] = b'0' + (value % 10) as u8;
        n += 1;
        value /= 10;
        if value == 0 {
            break;
        }
    }
    let total = prefix.len() + n;
    let mut buf = [0u8; 64];
    if total <= buf.len() {
        buf[..prefix.len()].copy_from_slice(prefix.as_bytes());
        for i in 0..n {
            buf[prefix.len() + i] = digits[n - 1 - i];
        }
        if let Ok(key) = std::str::from_utf8(&buf[..total]) {
            emit(key);
        }
    }
}

pub(super) fn footer<S: SearchHost + 'static>(state: &S, s: &Style, compact: bool) -> El {
    let st = state.search();
    let results = st.results();
    let mut foot = row()
        .key("search-footer")
        .w_full()
        .px(scale::SPACE_3)
        .py(scale::SPACE_2)
        .gap(scale::SPACE_2)
        .items_center()
        .justify_between();

    let mut left = row().gap(scale::SPACE_2).items_center();
    if let Some(err) = st.load_more_error() {
        left = left.child(
            text(format!("Load more failed: {}", err.message()))
                .key("search-load-more-error")
                .font(s.section())
                .color(s.danger),
        );
    }
    if st.is_loading() {
        left = left.child(
            row()
                .key("search-loading-footer")
                .role("status")
                .label("Loading more results")
                .items_center()
                .child(kit::skeleton(s, 64.0, 10.0)),
        );
    } else if st.has_more() {
        let load_more = KitButton::new("Load more")
            .variant(ButtonVariant::Secondary)
            .size(ButtonSize::Sm)
            .build(s)
            .key("search-load-more")
            .on_press(|s: &mut S| {
                s.search_mut().dispatch(SearchAction::LoadMore);
            });
        left = left.child(load_more);
    } else if !results.is_empty() {
        let took = st
            .took_ms()
            .map(|ms| format!(" · {ms} ms"))
            .unwrap_or_default();
        let body = match st.is_fallback() {
            true => format!("{} local results{}", results.len(), took),
            false => format!("{} results{}", results.len(), took),
        };
        left = left.child(caption::<S>(s, body).key("search-result-count"));
    }
    foot = foot.child(left);

    if !compact {
        foot = foot.child(
            row()
                .gap(4.0)
                .items_center()
                .child(kit::kbd(s, "↑↓"))
                .child(caption::<S>(s, "move"))
                .child(kit::kbd(s, "↵"))
                .child(caption::<S>(s, "open"))
                .child(kit::kbd(s, "Tab"))
                .child(caption::<S>(s, "scope"))
                .child(kit::kbd(s, "Esc"))
                .child(caption::<S>(s, "close"))
                .key("search-hints"),
        );
    } else {
        foot = foot.child(
            row()
                .gap(4.0)
                .items_center()
                .child(kit::kbd(s, "Esc"))
                .child(caption::<S>(s, "closes"))
                .key("search-hints"),
        );
    }
    foot
}
