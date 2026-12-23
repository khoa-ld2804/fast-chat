//! Shortcuts and advanced panels.

use super::labels::*;
use super::shared::*;
use super::*;

pub(super) fn shortcuts_panel(state: &SettingsState, tokens: &ChatTokens, lang: LanguageId) -> El {
    let _ = state;
    let mut list = col().w_full().gap(scale::SPACE_2);
    let specs = shortcuts();
    for scope in [
        ShortcutScope::Global,
        ShortcutScope::Composer,
        ShortcutScope::MarkdownEditor,
        ShortcutScope::Document,
        ShortcutScope::SearchOverlay,
        ShortcutScope::Forum,
    ] {
        let mut scoped = col().w_full().gap(scale::SPACE_1);
        for spec in specs.iter().filter(|spec| spec.scope == scope) {
            let mut row_el = row()
                .key(format!(
                    "settings-shortcut-{}-{:?}",
                    scope.id(),
                    spec.action
                ))
                .w_full()
                .items_center()
                .justify_between()
                .gap(scale::SPACE_2)
                .padding(scale::SPACE_2)
                .radius(scale::RADIUS_MD)
                .fill(tokens.surface_0)
                .child(
                    col().gap(2.0).min_w(0.0).grow(1.0).child(
                        text(shortcut_action_label(lang, spec.action))
                            .font(tokens.label())
                            .color(tokens.text_primary)
                            .wrap(),
                    ),
                )
                .child(badge(tokens, spec.chord.display_native(), true));
            if let Some(condition) = spec.condition {
                row_el = row_el.child(
                    text(shortcut_condition_label(lang, condition))
                        .font(tokens.section())
                        .color(tokens.text_tertiary),
                );
            }
            scoped = scoped.child(row_el);
        }
        list = list
            .child(
                text(format!(
                    "{} · {}",
                    lang.tag(),
                    shortcut_scope_label(lang, scope)
                ))
                .font(tokens.section())
                .color(tokens.text_tertiary),
            )
            .child(scoped);
    }
    col()
        .key("settings-shortcuts-panel")
        .w_full()
        .gap(scale::SPACE_4)
        .child(panel_header(
            tokens,
            &t(lang, "settings.shortcutsTitle"),
            &t(lang, "settings.shortcutsDescription"),
        ))
        .child(card(tokens).w_full().child(list))
}

pub(super) fn advanced_panel<S: SettingsHost + 'static>(
    state: &SettingsState,
    tokens: &ChatTokens,
    lang: LanguageId,
) -> El {
    let a = &state.runtime.advanced;
    col()
        .key("settings-advanced-panel")
        .w_full()
        .gap(scale::SPACE_4)
        .child(panel_header(
            tokens,
            &t(lang, "settings.advanced"),
            &t(lang, "settings.advancedDescription"),
        ))
        .child(caption(tokens, t(lang, "settings.localOnly")))
        .child(
            card(tokens)
                .w_full()
                .child(toggle_row::<S>(
                    tokens,
                    lang,
                    t(lang, "settings.telemetry"),
                    t(lang, "settings.telemetryHint"),
                    a.telemetry,
                    "settings-toggle-telemetry".into(),
                    Action::SetAdvanced(AdvancedToggle::Telemetry, true),
                    Action::SetAdvanced(AdvancedToggle::Telemetry, false),
                ))
                .child(toggle_row::<S>(
                    tokens,
                    lang,
                    t(lang, "settings.autoDownload"),
                    t(lang, "settings.autoDownloadHint"),
                    a.auto_download,
                    "settings-toggle-autodownload".into(),
                    Action::SetAdvanced(AdvancedToggle::AutoDownload, true),
                    Action::SetAdvanced(AdvancedToggle::AutoDownload, false),
                ))
                .child(toggle_row::<S>(
                    tokens,
                    lang,
                    t(lang, "settings.developerMode"),
                    t(lang, "settings.developerModeHint"),
                    a.developer_mode,
                    "settings-toggle-developer".into(),
                    Action::SetAdvanced(AdvancedToggle::DeveloperMode, true),
                    Action::SetAdvanced(AdvancedToggle::DeveloperMode, false),
                )),
        )
        .child(
            card(tokens)
                .key("settings-about")
                .w_full()
                .child(kit::card_header(
                    &style(tokens),
                    t(lang, "settings.aboutTitle"),
                    None,
                    None,
                ))
                .child(
                    text(tr(
                        lang,
                        "settings.aboutVersion",
                        &[
                            ("app", &t(lang, "app.name")),
                            ("version", env!("CARGO_PKG_VERSION")),
                        ],
                    ))
                    .font(tokens.body())
                    .color(tokens.text_secondary),
                )
                .child(
                    text(t(lang, "app.tagline"))
                        .font(tokens.body())
                        .color(tokens.text_secondary)
                        .wrap(),
                )
                .child(
                    text(tr(
                        lang,
                        "settings.aboutDesignSystem",
                        &[
                            ("palettes", &PALETTE_OPTIONS.len().to_string()),
                            ("themes", &(PALETTE_OPTIONS.len() * 2).to_string()),
                            ("locales", &LOCALE_OPTIONS.len().to_string()),
                        ],
                    ))
                    .font(tokens.section())
                    .color(tokens.text_tertiary)
                    .wrap(),
                )
                .child(press::<S>(
                    button(
                        tokens,
                        t(lang, "settings.resetAll"),
                        ButtonVariant::Secondary,
                    )
                    .key("settings-reset-all"),
                    Action::ResetAll,
                )),
        )
}
