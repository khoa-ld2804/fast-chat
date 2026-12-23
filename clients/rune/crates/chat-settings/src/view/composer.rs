//! Language and composer panels.

use super::labels::*;
use super::shared::*;
use super::*;

pub(super) fn language_panel<S: SettingsHost + 'static>(
    state: &SettingsState,
    tokens: &ChatTokens,
    lang: LanguageId,
) -> El {
    let mut grid = col().w_full().gap(scale::SPACE_1);
    for option in LOCALE_OPTIONS {
        let active = state.appearance.language == option.id;
        let entry = row()
            .key(format!("settings-language-{}", option.id.id()))
            .role("button")
            .label(format!("{} ({})", option.label, option.english_label))
            .w_full()
            .min_h(44.0)
            .px(scale::SPACE_3)
            .py(scale::SPACE_2)
            .gap(scale::SPACE_3)
            .items_center()
            .justify_between()
            .radius(scale::RADIUS_MD)
            .border(
                1.0,
                if active {
                    tokens.accent
                } else {
                    tokens.border_subtle
                },
            )
            .fill(if active {
                tokens.accent_soft
            } else {
                tokens.surface_1
            })
            .hover(tokens.surface_2)
            .child(
                col()
                    .gap(2.0)
                    .child(text(option.label).font(tokens.label()).color(if active {
                        tokens.accent_text
                    } else {
                        tokens.text_primary
                    }))
                    .child(
                        text(format!("{} · {}", option.english_label, option.tag))
                            .font(tokens.section())
                            .color(tokens.text_tertiary),
                    ),
            )
            .child(if active {
                badge(tokens, t(lang, "settings.common.active"), true)
            } else {
                el()
            });
        grid = grid.child(press::<S>(entry, Action::SetLanguage(option.id)));
    }

    col()
        .key("settings-language-panel")
        .w_full()
        .gap(scale::SPACE_4)
        .child(panel_header(
            tokens,
            &t(lang, "settings.language"),
            &t(lang, "settings.languageHint"),
        ))
        .child(
            card(tokens).w_full().child(grid).child(
                text(format!(
                    "{} · {} · {}",
                    t(lang, "settings.title"),
                    t(lang, "common.save"),
                    t(lang, "settings.saved")
                ))
                .font(tokens.section())
                .color(tokens.text_tertiary),
            ),
        )
}

pub(super) fn composer_panel<S: SettingsHost + 'static>(
    state: &SettingsState,
    tokens: &ChatTokens,
    lang: LanguageId,
) -> El {
    let appearance = &state.appearance;
    let mut layouts = row().w_full().flex_wrap().gap(scale::SPACE_1);
    for layout in MessageLayoutId::ALL {
        if layout.wire_id().is_none() {
            continue;
        }
        layouts = layouts.child(choice::<S>(
            tokens,
            format!(
                "{} · {}",
                layout_label(lang, layout),
                layout_hint(lang, layout)
            ),
            appearance.message_layout == layout,
            format!("settings-layout-{}", layout.id()),
            Action::SetMessageLayout(layout),
        ));
    }

    let mut mine = row().w_full().flex_wrap().gap(scale::SPACE_1);
    let mut other = row().w_full().flex_wrap().gap(scale::SPACE_1);
    for style in BubbleStyleId::ALL {
        mine = mine.child(choice::<S>(
            tokens,
            bubble_label(lang, style),
            appearance.bubble_style_mine == style,
            format!("settings-bubble-mine-{}", style.id()),
            Action::SetBubbleStyleMine(style),
        ));
        other = other.child(choice::<S>(
            tokens,
            bubble_label(lang, style),
            appearance.bubble_style_other == style,
            format!("settings-bubble-other-{}", style.id()),
            Action::SetBubbleStyleOther(style),
        ));
    }

    let mut sends = row().w_full().flex_wrap().gap(scale::SPACE_1);
    for mode in SendModeId::ALL {
        sends = sends.child(choice::<S>(
            tokens,
            send_mode_label(lang, mode),
            appearance.send_mode == mode,
            format!("settings-send-mode-{}", mode.id()),
            Action::SetSendMode(mode),
        ));
    }

    col()
        .key("settings-composer-panel")
        .w_full()
        .gap(scale::SPACE_4)
        .child(panel_header(
            tokens,
            &t(lang, "settings.composerTitle"),
            &t(lang, "settings.composerDescription"),
        ))
        .child(
            card(tokens)
                .w_full()
                .child(kit::card_header(
                    &style(tokens),
                    t(lang, "settings.messageLayout"),
                    None,
                    None,
                ))
                .child(layouts)
                .child(
                    text(layout_blurb(lang, appearance.message_layout))
                        .font(tokens.section())
                        .color(tokens.text_tertiary)
                        .wrap(),
                )
                .child(divider(tokens))
                .child(kit::card_header(
                    &style(tokens),
                    t(lang, "settings.yourMessages"),
                    None,
                    None,
                ))
                .child(mine)
                .child(kit::card_header(
                    &style(tokens),
                    t(lang, "settings.othersMessages"),
                    None,
                    None,
                ))
                .child(other),
        )
        .child(
            card(tokens)
                .w_full()
                .child(kit::card_header(
                    &style(tokens),
                    t(lang, "settings.sendKey"),
                    None,
                    None,
                ))
                .child(sends)
                .child(
                    text(send_mode_blurb(lang, appearance.send_mode))
                        .font(tokens.section())
                        .color(tokens.text_secondary)
                        .wrap(),
                )
                .child(toggle_row::<S>(
                    tokens,
                    lang,
                    t(lang, "settings.showTimestamps"),
                    t(lang, "settings.composerTimestampsHint"),
                    appearance.show_timestamps,
                    "settings-composer-timestamps".into(),
                    Action::SetShowTimestamps(true),
                    Action::SetShowTimestamps(false),
                )),
        )
        .child(caption(
            tokens,
            format!(
                "{} · {}",
                t(lang, "settings.composer"),
                t(lang, "settings.composerWireNote")
            ),
        ))
}
