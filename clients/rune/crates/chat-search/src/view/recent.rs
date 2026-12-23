//! Search input, result rows, recent searches and status banners.

use chat_ui::kit::{
    self, Button as KitButton, ButtonSize, ButtonVariant, SearchResult as KitResult, Style, Tone,
};
use chat_ui::theme::scale;

use rune::{El, col, row, text, text_input};

use crate::controller::SearchAction;
use crate::model::SearchResult;

use super::host::SearchHost;

fn initials(name: &str) -> String {
    let mut chars = name
        .split_whitespace()
        .filter_map(|word| word.chars().next())
        .map(|c| c.to_uppercase().collect::<String>());
    match (chars.next(), chars.next()) {
        (Some(first), Some(second)) => format!("{first}{second}"),
        (Some(first), None) => first,
        _ => "?".to_owned(),
    }
}

pub(super) fn result_row<S: SearchHost + 'static>(
    s: &Style,
    result: &SearchResult,
    index: usize,
    active: bool,
    _terms: &[String],
) -> El {
    let meta = if result.meta.trim().is_empty() {
        result.room_label.clone()
    } else {
        result.meta.clone()
    };
    let kit_result = KitResult::new(
        initials(&result.title),
        result.title.clone(),
        meta,
        result.time.clone(),
        result.snippet.clone(),
    )
    .active(active);
    kit::search_result_row(s, &kit_result)
        .key(format!("search-result-{index}"))
        .role("option")
        .label(format!(
            "{} {} {}",
            result.title, result.meta, result.snippet
        ))
        .a11y_selected(active)
        .focusable(true)
        .on_press(move |s: &mut S| {
            s.search_mut().dispatch(SearchAction::ActivateResult(index));
        })
}

pub(super) fn search_input<S: SearchHost + 'static>(state: &S, s: &Style, compact: bool) -> El {
    let t = s.tokens();
    let input = text_input(state.search().query_edit(), s.body())
        .key("search-input")
        .label("Search messages, files, rooms and people")
        .placeholder("Search everything…", t.text_tertiary)
        .color(t.text_primary)
        .autofocus()
        .grow(1.0)
        .min_w(0.0)
        .h(if compact { scale::TOUCH_TARGET } else { 36.0 })
        .px(scale::SPACE_2)
        .caret_color(t.accent)
        .on_edit(|s: &mut S| s.search_mut().query_edit_mut())
        .on_input_change(|s: &mut S, _tx| {
            let value = s.search().query_edit().text.clone();
            s.search_mut().dispatch(SearchAction::SetQuery(value));
        })
        .on_submit(|s: &mut S, _tx| {
            s.search_mut().dispatch(SearchAction::Activate);
        });
    kit::search_field_input(s, input, None).key("search-field")
}

pub(super) fn caption<S: SearchHost + 'static>(s: &Style, value: impl Into<String>) -> El {
    text(value.into()).font(s.caption()).color(s.text_tertiary)
}

pub(super) fn recent_block<S: SearchHost + 'static>(state: &S, s: &Style) -> El {
    let st = state.search();
    let recent = st.recent_searches();
    let mut block = col()
        .key("search-recent")
        .w_full()
        .gap(scale::SPACE_1)
        .padding(scale::SPACE_3)
        .child(caption::<S>(
            s,
            if recent.is_empty() {
                "Recent searches"
            } else {
                "Recent"
            },
        ));
    if recent.is_empty() {
        block = block.child(
            text("Search messages, files, rooms and people.")
                .font(s.body())
                .color(s.text_secondary)
                .key("search-recent-empty")
                .wrap(),
        );
        return block;
    }
    let mut header = row().w_full().items_center().justify_between();
    let clear = KitButton::new("Clear")
        .variant(ButtonVariant::Ghost)
        .size(ButtonSize::Sm)
        .build(s)
        .key("search-recent-clear")
        .on_press(|s: &mut S| {
            s.search_mut().dispatch(SearchAction::ClearRecent);
        });
    header = header.child(
        kit::card_header(s, "Recent searches", None, Some(clear)).key("search-recent-header"),
    );
    block = block.child(header);
    for (index, query) in recent.iter().enumerate() {
        let pick = query.clone();
        let remove = query.clone();
        let pick_button = row()
            .role("button")
            .label(format!("Search {query}"))
            .key(format!("search-recent-pick-{index}"))
            .grow(1.0)
            .min_w(0.0)
            .h(32.0)
            .px(scale::SPACE_2)
            .items_center()
            .fill(s.surface_2)
            .hover(s.surface_3)
            .focusable(true)
            .child(text(query.as_str()).font(s.body()).color(s.text_primary))
            .on_press(move |s: &mut S| {
                s.search_mut()
                    .dispatch(SearchAction::PickRecent(pick.clone()));
            });
        let pick_button = s.radius(pick_button, kit::Radius::Sm);
        let remove_button = row()
            .key(format!("search-recent-remove-{index}"))
            .role("button")
            .label(format!("Remove {query}"))
            .h(32.0)
            .px(8.0)
            .center_y()
            .hover(s.surface_2)
            .focusable(true)
            .child(text("×").font(s.label()).color(s.text_secondary))
            .on_press(move |s: &mut S| {
                s.search_mut()
                    .dispatch(SearchAction::RemoveRecent(remove.clone()));
            });
        let remove_button = s.radius(remove_button, kit::Radius::Sm);
        block = block.child(
            row()
                .key(format!("search-recent-{index}"))
                .w_full()
                .gap(scale::SPACE_2)
                .items_center()
                .child(pick_button)
                .child(remove_button),
        );
    }
    block = block.child(
        text("Tap a recent search to run it again.")
            .font(s.section())
            .color(s.text_tertiary),
    );
    block
}

pub(super) fn status_banners<S: SearchHost + 'static>(state: &S, s: &Style) -> Vec<El> {
    let st = state.search();
    let mut out = Vec::new();
    if let Some(err) = st.validation_error() {
        let detail = format!("{}: {}", err.reason(), err.message());
        out.push(
            kit::toast(s, Tone::Danger, "Invalid search", Some(&detail), false)
                .key("search-validation-error"),
        );
    }
    if st.is_fallback() {
        let reason = st
            .backend_error()
            .map(|err| err.message())
            .unwrap_or_else(|| "backend unavailable".into());
        out.push(
            kit::toast(s, Tone::Warning, "Offline results", Some(&reason), false)
                .key("search-fallback-banner"),
        );
    } else if let Some(err) = st.backend_error() {
        out.push(
            kit::toast(
                s,
                Tone::Danger,
                "Search failed",
                Some(&err.message()),
                false,
            )
            .key("search-error"),
        );
    }
    out
}
