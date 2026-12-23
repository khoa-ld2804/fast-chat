//! Scope, mode, filter and active-filter chip controls for the search view.

use chat_ui::kit::{self, Style, Tone};

use rune::{Align, El, HasPopup, Key, KeyEvent, Side, Tx, col, row};

use crate::controller::SearchAction;
use crate::model::GlobalSearchScope;

use super::host::SearchHost;

fn chip<S: SearchHost + 'static>(
    s: &Style,
    key: impl Into<String>,
    label: impl Into<String>,
    active: bool,
    on_press: impl Fn(&mut S) + 'static,
) -> El {
    let label = label.into();
    let chip = kit::label_chip(
        s,
        label.clone(),
        if active { Tone::Accent } else { Tone::Neutral },
        false,
    );
    row()
        .key(key.into())
        .role("button")
        .label(label)
        .h(28.0)
        .center()
        .focusable(true)
        .hover(s.surface_2)
        .child(chip)
        .on_press(move |s: &mut S| on_press(s))
}

pub(super) fn chips_row(chips: Vec<El>) -> El {
    let mut r = row().w_full().gap(6.0).flex_wrap().items_center();
    for chip in chips {
        r = r.child(chip);
    }
    r
}

pub(super) fn scope_chips<S: SearchHost + 'static>(state: &S, s: &Style) -> Vec<El> {
    let st = state.search();
    let counts = st.scope_counts();
    let current = st.scope();
    GlobalSearchScope::ALL
        .iter()
        .map(|scope| {
            let scope = *scope;
            let label = format!("{} {}", scope.label(), counts.get(scope));
            chip(
                s,
                format!("search-scope-{}", scope.id()),
                label,
                scope == current,
                move |s: &mut S| {
                    s.search_mut().dispatch(SearchAction::SetScope(scope));
                },
            )
        })
        .collect()
}

fn preset_ms(days: i64) -> i64 {
    days * 24 * 60 * 60 * 1000
}

fn activate_key(ev: &KeyEvent) -> bool {
    ev.key == Key::Enter || matches!(&ev.key, Key::Text(text) if text == " ")
}

fn mode_filter<S: SearchHost + 'static>(state: &S, s: &Style) -> El {
    use crate::model::SearchMode;

    let st = state.search();
    let current = st.mode();
    let open = st.mode_menu_open();
    let label = if current == SearchMode::Any {
        "Match: any word"
    } else {
        "Match: all words"
    };
    let tone = if current == SearchMode::Any {
        Tone::Accent
    } else {
        Tone::Neutral
    };
    let trigger_chip = kit::label_chip(s, format!("{label} ▾"), tone, false);
    let trigger = row()
        .key("search-mode")
        .role("button")
        .label(format!("{label} ▾"))
        .h(28.0)
        .center()
        .focusable(true)
        .press_on_return()
        .hover(s.surface_2)
        .expanded(open)
        .has_popup(HasPopup::Menu)
        .controls("search-mode-menu")
        .child(trigger_chip)
        .on_press(|s: &mut S, tx: &mut Tx| {
            let next = !s.search().mode_menu_open();
            s.search_mut().dispatch(SearchAction::SetModeMenuOpen(next));
            if next {
                tx.focus("search-mode-all", true);
            }
        })
        .on_key(|s: &mut S, ev: &KeyEvent, tx: &mut Tx| {
            if !activate_key(ev) {
                return false;
            }
            s.search_mut().dispatch(SearchAction::SetModeMenuOpen(true));
            tx.focus("search-mode-all", true);
            true
        });
    let trigger = s.radius(trigger, kit::Radius::Sm);
    if !open {
        return trigger;
    }
    let rows = [
        (SearchMode::All, "search-mode-all", "All words"),
        (SearchMode::Any, "search-mode-any", "Any word"),
    ]
    .into_iter()
    .map(|(mode, key, label)| {
        kit::menu_item(s, kit::MenuItem::new(label), current == mode)
            .key(key)
            .focusable(true)
            .press_on_return()
            .on_press(move |s: &mut S, tx: &mut Tx| {
                s.search_mut().dispatch(SearchAction::SetMode(mode));
                tx.focus("search-mode", true);
            })
            .on_key(move |s: &mut S, ev: &KeyEvent, tx: &mut Tx| {
                if !activate_key(ev) {
                    return false;
                }
                s.search_mut().dispatch(SearchAction::SetMode(mode));
                tx.focus("search-mode", true);
                true
            })
    })
    .collect();
    let menu = kit::menu_panel(s, 176.0, rows)
        .key("search-mode-menu")
        .role("menu")
        .label("Match mode")
        .anchored("search-mode", Side::Bottom, Align::Start, 4.0)
        .modal(true, |s: &mut S| {
            s.search_mut()
                .dispatch(SearchAction::SetModeMenuOpen(false));
        });
    col().child(trigger).child(menu)
}

pub(super) fn filter_chips<S: SearchHost + 'static>(state: &S, s: &Style) -> Vec<El> {
    let st = state.search();
    let filter = st.filter();
    let now = st.now_ms();
    let mut chips = Vec::new();

    // Matching strictness dropdown (local ranking; backend stays BM25 keyword).
    // The trigger keeps the `search-mode` key and opens a real anchored menu
    // whose options dispatch the existing `SetMode` action.
    chips.push(mode_filter(state, s));

    // Has attachment toggle.
    let has_attachment = filter.has_attachment;
    chips.push(chip(
        s,
        "search-filter-attachment",
        "Has attachment",
        has_attachment,
        move |s: &mut S| {
            let next = !s.search().filter().has_attachment;
            s.search_mut()
                .dispatch(SearchAction::SetHasAttachment(next));
        },
    ));

    // Date presets (last 24h / 7d / 30d). Pressing an active preset clears it.
    for (label, key, days) in [
        ("Past 24h", "search-date-24h", 1i64),
        ("Past 7d", "search-date-7d", 7),
        ("Past 30d", "search-date-30d", 30),
    ] {
        let active = filter.before_ms.is_none()
            && filter.after_ms.is_some_and(|after| {
                let current = now - after;
                // Treat a preset as active when within one minute of its window.
                (current - preset_ms(days)).abs() <= 60_000
            });
        chips.push(chip(s, key, label, active, move |s: &mut S| {
            let was_active = {
                let st = s.search();
                let f = st.filter();
                f.before_ms.is_none()
                    && f.after_ms.is_some_and(|after| {
                        let current = st.now_ms() - after;
                        (current - preset_ms(days)).abs() <= 60_000
                    })
            };
            let range = if was_active {
                (None, None)
            } else {
                (Some(s.search().now_ms() - preset_ms(days)), None)
            };
            s.search_mut().dispatch(SearchAction::SetDateRange {
                after_ms: range.0,
                before_ms: range.1,
            });
        }));
    }

    if let Some(room) = filter.room_id.as_deref() {
        chips.push(chip(
            s,
            "search-filter-room",
            format!("Room: {room}"),
            true,
            |s: &mut S| {
                s.search_mut().dispatch(SearchAction::SetRoomFilter(None));
            },
        ));
    }
    if let Some(author) = filter.author_id.as_deref() {
        chips.push(chip(
            s,
            "search-filter-author",
            format!("From: {author}"),
            true,
            |s: &mut S| {
                s.search_mut().dispatch(SearchAction::SetAuthorFilter(None));
            },
        ));
    }
    if let Some(workspace) = filter.workspace_id.as_deref() {
        chips.push(chip(
            s,
            "search-filter-workspace",
            format!("Workspace: {workspace}"),
            true,
            |s: &mut S| {
                s.search_mut().dispatch(SearchAction::SetWorkspace(None));
            },
        ));
    }
    // Custom date range chip whenever a manual range is present (or a
    // non-preset lower bound); clearing resets both bounds.
    let preset_active = filter.before_ms.is_none()
        && [1i64, 7, 30].iter().any(|days| {
            filter.after_ms.is_some_and(|after| {
                let current = now - after;
                (current - preset_ms(*days)).abs() <= 60_000
            })
        });
    if (filter.after_ms.is_some() || filter.before_ms.is_some()) && !preset_active {
        let label = match (filter.after_ms, filter.before_ms) {
            (Some(_), Some(_)) => "Custom date range",
            (Some(_), None) => "After date",
            (None, Some(_)) => "Before date",
            (None, None) => "Date range",
        };
        chips.push(chip(s, "search-filter-date", label, true, |s: &mut S| {
            s.search_mut().dispatch(SearchAction::SetDateRange {
                after_ms: None,
                before_ms: None,
            });
        }));
    }
    if st.active_filter_count() > 0 {
        chips.push(chip(
            s,
            "search-filters-clear",
            "Clear filters",
            false,
            |s: &mut S| {
                s.search_mut().dispatch(SearchAction::ClearFilters);
            },
        ));
    }
    chips
}
