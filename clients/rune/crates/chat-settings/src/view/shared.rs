//! Shared view primitives and reusable panel widgets.

use super::*;

pub(super) fn style(tokens: &ChatTokens) -> Style {
    Style::new(*tokens)
}

pub(super) fn caption(tokens: &ChatTokens, value: impl Into<String>) -> El {
    let s = style(tokens);
    text(value.into())
        .font(s.ui(12.5, 400.0))
        .color(s.text_secondary)
        .wrap()
}

pub(super) fn badge(tokens: &ChatTokens, value: impl Into<String>, accent: bool) -> El {
    kit::badge(
        &style(tokens),
        value,
        if accent { Tone::Accent } else { Tone::Neutral },
    )
}

pub(super) fn button(tokens: &ChatTokens, label: impl Into<String>, variant: ButtonVariant) -> El {
    KitButton::new(label)
        .variant(variant)
        .size(ButtonSize::Sm)
        .build(&style(tokens))
}

pub(super) fn divider(tokens: &ChatTokens) -> El {
    kit::divider(&style(tokens))
}

pub(super) fn card(tokens: &ChatTokens) -> El {
    let s = style(tokens);
    kit::card(&s, CardVariant::Outlined, Vec::new()).corners(s.corners(kit::Radius::Xl))
}

pub(super) fn avatar(tokens: &ChatTokens, initials: impl Into<String>, size: f32) -> El {
    let avatar_size = if size >= 40.0 {
        AvatarSize::Lg
    } else if size >= 32.0 {
        AvatarSize::Md
    } else {
        AvatarSize::Sm
    };
    kit::avatar(&style(tokens), initials, avatar_size, None, false)
}

pub(super) fn empty_state(tokens: &ChatTokens, title: &str, detail: &str) -> El {
    kit::empty_state(
        &style(tokens),
        Some(icons::SETTINGS),
        title,
        Some(detail),
        None,
        EmptySize::Md,
    )
}

pub(super) fn press<S: SettingsHost + 'static>(element: El, action: Action) -> El {
    element.on_press(move |s: &mut S| {
        let _ = s.apply(action.clone());
    })
}
pub(super) fn tr(lang: LanguageId, key: &str, params: &[(&str, &str)]) -> String {
    translate(lang, key, params)
}
pub(super) fn panel_header(tokens: &ChatTokens, title: &str, description: &str) -> El {
    let s = style(tokens);
    col()
        .w_full()
        .gap(4.0)
        .child(
            text(title)
                .font(s.display(26.0, 700.0))
                .color(tokens.text_primary)
                .wrap(),
        )
        .child(
            text(description)
                .font(s.ui(13.0, 400.0))
                .color(tokens.text_secondary)
                .wrap(),
        )
}

pub(super) fn info_panel(
    tokens: &ChatTokens,
    lang: LanguageId,
    title_key: &str,
    detail: &str,
) -> El {
    col()
        .key("settings-info-panel")
        .w_full()
        .gap(scale::SPACE_4)
        .child(
            card(tokens)
                .w_full()
                .child(kit::card_header(
                    &style(tokens),
                    t(lang, title_key),
                    None,
                    None,
                ))
                .child(
                    text(detail)
                        .font(tokens.body())
                        .color(tokens.text_secondary)
                        .wrap(),
                ),
        )
}

pub(super) fn choice<S: SettingsHost + 'static>(
    tokens: &ChatTokens,
    label: impl Into<String>,
    active: bool,
    key: String,
    action: Action,
) -> El {
    let s = style(tokens);
    let label = label.into();
    let chip = kit::label_chip(&s, label.clone(), Tone::Accent, active);
    let base = row()
        .key(key)
        .role("button")
        .label(label)
        .min_h(32.0)
        .px(2.0)
        .center()
        .focusable(true)
        .hover(tokens.surface_2)
        .child(chip);
    press::<S>(base, action)
}

pub(super) fn toggle_row<S: SettingsHost + 'static>(
    tokens: &ChatTokens,
    _lang: LanguageId,
    label: impl Into<String>,
    hint: impl Into<String>,
    on: bool,
    key: String,
    on_action: Action,
    off_action: Action,
) -> El {
    let s = style(tokens);
    let label = label.into();
    let hint = hint.into();
    let next = if on { off_action } else { on_action };
    let row_el = kit::switch_row(&s, label.clone(), Some(&hint), on)
        .key(key)
        .label(label)
        .checked(on)
        .min_h(44.0)
        .px(scale::SPACE_3)
        .py(scale::SPACE_2)
        .radius(scale::RADIUS_MD)
        .hover(tokens.surface_2);
    press::<S>(row_el, next)
}
pub(super) fn field_row(tokens: &ChatTokens, label: &str, value: &str) -> El {
    col()
        .w_full()
        .gap(4.0)
        .padding(scale::SPACE_3)
        .radius(scale::RADIUS_MD)
        .fill(tokens.surface_0)
        .border(1.0, tokens.border_subtle)
        .child(
            text(label)
                .font(tokens.section())
                .color(tokens.text_tertiary),
        )
        .child(
            text(value)
                .font(tokens.body())
                .color(tokens.text_primary)
                .wrap(),
        )
}
