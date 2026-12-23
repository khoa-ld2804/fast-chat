//! Appearance panel (palette, theme mode, density, layout and typography).

use super::labels::*;
use super::shared::*;
use super::*;

pub(super) fn appearance_panel<S: SettingsHost + 'static>(
    state: &SettingsState,
    tokens: &ChatTokens,
    lang: LanguageId,
) -> El {
    let appearance = &state.appearance;
    let effective = appearance.theme_mode.effective(state.system_dark);

    let mut modes = row().gap(scale::SPACE_1).flex_wrap();
    for mode in ThemeMode::ALL {
        modes = modes.child(choice::<S>(
            tokens,
            theme_mode_label(lang, mode),
            appearance.theme_mode == mode,
            format!("settings-theme-mode-{}", mode.id()),
            Action::SetThemeMode(mode),
        ));
    }

    let palette_style = style(tokens);
    let mut palette_grid = row()
        .key("settings-palette-grid")
        .w_full()
        .flex_wrap()
        .gap(scale::SPACE_2);
    for option in &PALETTE_OPTIONS {
        let tile = kit::ThemeSwatchTile::new(chat_ui::Palette::from_id(option.id.id()))
            .dark(effective == EffectiveTheme::Dark)
            .selected(appearance.palette == option.id)
            .build(&palette_style)
            .key(format!("settings-palette-{}", option.id.id()))
            .label(format!(
                "{}: {}",
                palette_label(lang, option.id),
                palette_blurb(lang, option.id)
            ))
            .w(196.0);
        palette_grid = palette_grid.child(press::<S>(tile, Action::SetPalette(option.id)));
    }

    let active_theme = state.active_theme();
    let mut radii = row().w_full().flex_wrap().gap(scale::SPACE_1);
    for option in RADIUS_OPTIONS.iter() {
        radii = radii.child(choice::<S>(
            tokens,
            format!("{} · {:.0}", radius_label(lang, option.id), option.preview),
            appearance.radius == option.id,
            format!("settings-radius-{}", option.id.id()),
            Action::SetRadius(option.id),
        ));
    }

    let mut densities = row().w_full().flex_wrap().gap(scale::SPACE_1);
    for option in [DensityId::Compact, DensityId::Comfortable, DensityId::Roomy] {
        densities = densities.child(choice::<S>(
            tokens,
            format!(
                "{} ({}%)",
                density_label(lang, option),
                option.text_density()
            ),
            state.density() == option,
            format!("settings-density-{}", option.id()),
            Action::SetTextDensity(option.text_density()),
        ));
    }

    col()
        .key("settings-appearance-panel")
        .w_full()
        .gap(scale::SPACE_4)
        .child(panel_header(
            tokens,
            &t(lang, "settings.appearance"),
            &t(lang, "settings.appearanceDescription"),
        ))
        .child(
            card(tokens)
                .w_full()
                .child(kit::card_header(
                    &style(tokens),
                    t(lang, "settings.theme"),
                    None,
                    None,
                ))
                .child(
                    row()
                        .w_full()
                        .items_center()
                        .justify_between()
                        .gap(scale::SPACE_2)
                        .child(modes)
                        .child(badge(
                            tokens,
                            format!(
                                "{} · {}",
                                active_theme.name,
                                effective_theme_label(lang, effective)
                            ),
                            true,
                        )),
                )
                .child(
                    text(format!(
                        "{} — {}",
                        palette_label(lang, appearance.palette),
                        palette_blurb(lang, appearance.palette)
                    ))
                    .font(tokens.section())
                    .color(tokens.text_secondary)
                    .wrap(),
                )
                .child(palette_grid),
        )
        .child(
            card(tokens)
                .w_full()
                .child(kit::card_header(
                    &style(tokens),
                    t(lang, "settings.corners"),
                    None,
                    None,
                ))
                .child(radii)
                .child(divider(tokens))
                .child(
                    text(tr(
                        lang,
                        "settings.textDensity",
                        &[
                            ("percent", &appearance.text_density.to_string()),
                            (
                                "scale",
                                &format!("{:.2}", density_scale(appearance.text_density)),
                            ),
                        ],
                    ))
                    .font(tokens.label())
                    .color(tokens.text_primary),
                )
                .child(densities)
                .child(
                    text(t(lang, "settings.densityRange"))
                        .font(tokens.section())
                        .color(tokens.text_tertiary),
                ),
        )
        .child(
            card(tokens)
                .w_full()
                .child(kit::card_header(
                    &style(tokens),
                    t(lang, "settings.fontSize"),
                    None,
                    None,
                ))
                .child(stepper_row::<S>(
                    tokens,
                    &t(lang, "settings.messageText"),
                    format!("{:.1} px", appearance.font_size_message),
                    "settings-font-message-dec",
                    Action::SetFontSizeMessage(
                        appearance.font_size_message - FONT_SIZE_MESSAGE.step,
                    ),
                    "settings-font-message-inc",
                    Action::SetFontSizeMessage(
                        appearance.font_size_message + FONT_SIZE_MESSAGE.step,
                    ),
                    tr(
                        lang,
                        "settings.fontRangeStep",
                        &[
                            ("min", &format!("{:.0}", FONT_SIZE_MESSAGE.min)),
                            ("max", &format!("{:.0}", FONT_SIZE_MESSAGE.max)),
                            ("step", &format!("{:.1}", FONT_SIZE_MESSAGE.step)),
                        ],
                    ),
                ))
                .child(stepper_row::<S>(
                    tokens,
                    &t(lang, "settings.interfaceText"),
                    format!("{:.1} px", appearance.font_size_ui),
                    "settings-font-ui-dec",
                    Action::SetFontSizeUi(appearance.font_size_ui - FONT_SIZE_UI.step),
                    "settings-font-ui-inc",
                    Action::SetFontSizeUi(appearance.font_size_ui + FONT_SIZE_UI.step),
                    tr(
                        lang,
                        "settings.fontRangeScale",
                        &[
                            ("min", &format!("{:.0}", FONT_SIZE_UI.min)),
                            ("max", &format!("{:.0}", FONT_SIZE_UI.max)),
                            (
                                "scale",
                                &format!("{:.0}", ui_font_scale(appearance.font_size_ui) * 100.0),
                            ),
                        ],
                    ),
                )),
        )
        .child(
            card(tokens)
                .w_full()
                .child(kit::card_header(
                    &style(tokens),
                    t(lang, "settings.motionDisplay"),
                    None,
                    None,
                ))
                .child(toggle_row::<S>(
                    tokens,
                    lang,
                    t(lang, "settings.reduceMotion"),
                    t(lang, "settings.reduceMotionHint"),
                    appearance.reduce_motion,
                    "settings-toggle-reduce-motion".into(),
                    Action::SetReduceMotion(true),
                    Action::SetReduceMotion(false),
                ))
                .child(toggle_row::<S>(
                    tokens,
                    lang,
                    t(lang, "settings.showTimestamps"),
                    t(lang, "settings.showTimestampsHint"),
                    appearance.show_timestamps,
                    "settings-toggle-timestamps".into(),
                    Action::SetShowTimestamps(true),
                    Action::SetShowTimestamps(false),
                )),
        )
        .child(
            row()
                .gap(scale::SPACE_2)
                .child(press::<S>(
                    button(
                        tokens,
                        t(lang, "settings.resetAppearance"),
                        ButtonVariant::Secondary,
                    )
                    .key("settings-reset-appearance"),
                    Action::ResetAppearance,
                ))
                .child(badge(
                    tokens,
                    if state.preferences_dirty {
                        tr(
                            lang,
                            "settings.unsavedVersion",
                            &[("version", &state.preferences_version.to_string())],
                        )
                    } else {
                        tr(
                            lang,
                            "settings.syncedVersion",
                            &[("version", &state.preferences_version.to_string())],
                        )
                    },
                    state.preferences_dirty,
                )),
        )
}

pub(super) fn stepper_row<S: SettingsHost + 'static>(
    tokens: &ChatTokens,
    label: &str,
    value: String,
    dec_key: &str,
    dec_action: Action,
    inc_key: &str,
    inc_action: Action,
    hint: String,
) -> El {
    row()
        .w_full()
        .items_center()
        .justify_between()
        .gap(scale::SPACE_3)
        .padding(scale::SPACE_2)
        .radius(scale::RADIUS_MD)
        .fill(tokens.surface_0)
        .border(1.0, tokens.border_subtle)
        .child(
            col()
                .gap(2.0)
                .min_w(0.0)
                .grow(1.0)
                .child(text(label).font(tokens.label()).color(tokens.text_primary))
                .child(
                    text(hint)
                        .font(tokens.section())
                        .color(tokens.text_tertiary)
                        .wrap(),
                ),
        )
        .child(
            row()
                .gap(scale::SPACE_1)
                .items_center()
                .child(press::<S>(
                    button(tokens, "−", ButtonVariant::Secondary).key(dec_key.to_owned()),
                    dec_action,
                ))
                .child(text(value).font(tokens.label()).color(tokens.text_primary))
                .child(press::<S>(
                    button(tokens, "+", ButtonVariant::Secondary).key(inc_key.to_owned()),
                    inc_action,
                )),
        )
}
