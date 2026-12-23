//! Settings screen composition and panel dispatch.

use super::account::account_panel;
use super::appearance::appearance_panel;
use super::composer::{composer_panel, language_panel};
use super::labels::*;
use super::notifications::notifications_panel;
use super::privacy::privacy_panel;
use super::security::security_panel;
use super::shared::*;
use super::shortcuts::{advanced_panel, shortcuts_panel};
use super::workspace::{members_panel, permissions_panel, workspace_general_panel};
use super::*;

/// Render settings bound to a [`SettingsController`] (computes live tokens).
pub fn view(controller: &SettingsController, compact: bool) -> El {
    let tokens = controller.state().active_tokens();
    view_host(controller, &tokens, compact)
}

/// Render settings for any host state with its already-resolved tokens.
pub fn view_host<S: SettingsHost + 'static>(host: &S, tokens: &ChatTokens, compact: bool) -> El {
    let s = style(tokens);
    let state = host.settings();
    let lang = state.language();
    let title = t(lang, "settings.title");

    let header = row()
        .key("settings-header")
        .w_full()
        .min_h(52.0)
        .px(if compact { 14.0 } else { 18.0 })
        .py(8.0)
        .gap(10.0)
        .items_center()
        .justify_between()
        .fill(tokens.surface_1)
        .child(
            row()
                .gap(8.0)
                .items_center()
                .min_w(0.0)
                .grow(1.0)
                .child(kit::gradient_mark(&s, false))
                .child(
                    text(title)
                        .font(s.display(18.0, 700.0))
                        .color(tokens.text_primary)
                        .truncate(),
                )
                .child(badge(
                    tokens,
                    section_label(lang, state.selected_section),
                    true,
                )),
        )
        .child(
            text(lang.tag())
                .font(s.mono(10.5, 500.0))
                .color(tokens.text_tertiary),
        );

    let body = if compact {
        compact_body::<S>(state, tokens, lang)
    } else {
        desktop_body::<S>(state, tokens, lang)
    };

    let mut sheet_children = vec![header, kit::divider(&s)];
    if let Some(status) = &state.status {
        let tone = match status.tone {
            StatusTone::Ok => Tone::Success,
            StatusTone::Error => Tone::Danger,
            StatusTone::Muted => Tone::Neutral,
        };
        let dismiss = press::<S>(
            button(tokens, t(lang, "common.dismiss"), ButtonVariant::Ghost)
                .key("settings-dismiss-status"),
            Action::ClearStatus,
        );
        sheet_children.push(
            row()
                .w_full()
                .px(if compact { 14.0 } else { 18.0 })
                .py(scale::SPACE_2)
                .child(
                    kit::toast(&s, tone, status.text.clone(), None, false)
                        .key("settings-status")
                        .child(dismiss),
                ),
        );
        sheet_children.push(kit::divider(&s));
    }
    sheet_children.push(body);

    let build_sheet = |children: Vec<El>| {
        let mut builder = Card::new()
            .variant(CardVariant::Outlined)
            .padding(CardPadding::None)
            .gap(0.0);
        for child in children {
            builder = builder.child(child);
        }
        builder.build(&s)
    };

    if compact {
        col()
            .key("settings-screen")
            .w_full()
            .h_full()
            .child(col().w_full().h_full().children(sheet_children))
    } else {
        let mut sheet = build_sheet(sheet_children)
            .w_full()
            .max_w(940.0)
            .h_full()
            .max_h(760.0)
            .fill(tokens.surface_1)
            .border(1.0, tokens.border_strong)
            .corners(s.corners(kit::Radius::Md));
        if s.is_handdrawn() {
            sheet = s.lift(sheet, 3.0);
        } else {
            sheet = sheet.shadow(
                8.0,
                24.0,
                tokens
                    .text_primary
                    .alpha(if tokens.dark { 0.45 } else { 0.16 }),
            );
        }
        col()
            .key("settings-screen")
            .w_full()
            .h_full()
            .fill(
                tokens
                    .surface_inset
                    .alpha(if tokens.dark { 0.68 } else { 0.42 }),
            )
            .padding(16.0)
            .items_center()
            .justify_center()
            .child(sheet)
    }
}

fn section_icon(section: SettingsSection) -> &'static rune::Icon {
    match section {
        SettingsSection::Account => icons::AT_SIGN,
        SettingsSection::Appearance => icons::SPARKLES,
        SettingsSection::Language => icons::FILE_TEXT,
        SettingsSection::Composer => icons::MESSAGE_SQUARE,
        SettingsSection::Notifications => icons::BELL,
        SettingsSection::Privacy => icons::SETTINGS,
        SettingsSection::Security => icons::SETTINGS,
        SettingsSection::Shortcuts => icons::CODE,
        SettingsSection::Advanced => icons::MORE_HORIZONTAL,
        SettingsSection::About => icons::MESSAGE_SQUARE,
        SettingsSection::General => icons::SETTINGS,
        SettingsSection::Members => icons::USERS,
        SettingsSection::Permissions => icons::SETTINGS,
        SettingsSection::Audit => icons::LIST,
        SettingsSection::Danger => icons::X,
    }
}

fn section_nav<S: SettingsHost + 'static>(
    state: &SettingsState,
    tokens: &ChatTokens,
    lang: LanguageId,
    section: SettingsSection,
    compact: bool,
) -> El {
    let s = style(tokens);
    let active = state.selected_section == section;
    let label = section_label(lang, section);
    let item = if compact {
        kit::segment_item(&s, label, active).h(36.0).focusable(true)
    } else {
        kit::nav_item(&s, section_icon(section), label, active).focusable(true)
    };
    item.key(format!("settings-nav-{}", section.id()))
        .on_press(move |s: &mut S| {
            let _ = s.apply(Action::SelectSection(section));
        })
}

fn desktop_body<S: SettingsHost + 'static>(
    state: &SettingsState,
    tokens: &ChatTokens,
    lang: LanguageId,
) -> El {
    let s = style(tokens);
    let mut rail = col()
        .key("settings-rail")
        .w(228.0)
        .h_full()
        .fill(tokens.surface_0)
        .px(12.0)
        .py(12.0)
        .gap(2.0);

    for group in SettingsGroup::ALL {
        let items: Vec<SettingsSection> = SettingsSection::ALL
            .iter()
            .copied()
            .filter(|section| section.group() == group)
            .collect();
        if items.is_empty() {
            continue;
        }
        rail = rail.child(
            text(group_label(lang, group).to_uppercase())
                .font(s.mono(10.0, 600.0))
                .color(tokens.text_tertiary)
                .padding(6.0),
        );
        for section in items {
            rail = rail.child(section_nav::<S>(state, tokens, lang, section, false));
        }
    }
    rail = rail
        .child(el().w_full().h(1.0).fill(tokens.border_subtle))
        .child(
            text(t(lang, "settings.localOnly"))
                .font(s.ui(10.5, 400.0))
                .color(tokens.text_tertiary)
                .wrap(),
        );

    let scroll = col()
        .key("settings-panel-scroll")
        .grow(1.0)
        .min_w(0.0)
        .min_h(0.0)
        .h_full()
        .padding(scale::SPACE_6)
        .gap(scale::SPACE_4)
        .child(render_panel::<S>(state, tokens, lang));

    row()
        .key("settings-desktop")
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .child(rail)
        .child(el().w(1.0).h_full().fill(tokens.border_subtle))
        .child(scroll)
}

fn compact_body<S: SettingsHost + 'static>(
    state: &SettingsState,
    tokens: &ChatTokens,
    lang: LanguageId,
) -> El {
    let mut chips = row()
        .key("settings-section-chips")
        .w_full()
        .flex_wrap()
        .gap(scale::SPACE_1);
    for section in SettingsSection::ALL {
        chips = chips.child(section_nav::<S>(state, tokens, lang, section, true));
    }
    col()
        .key("settings-compact")
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .padding(scale::SPACE_3)
        .gap(scale::SPACE_3)
        .child(chips)
        .child(
            col()
                .key("settings-panel-scroll")
                .w_full()
                .grow(1.0)
                .min_h(0.0)
                .child(render_panel::<S>(state, tokens, lang)),
        )
}

fn render_panel<S: SettingsHost + 'static>(
    state: &SettingsState,
    tokens: &ChatTokens,
    lang: LanguageId,
) -> El {
    match state.selected_section {
        SettingsSection::Account => account_panel::<S>(state, tokens, lang),
        SettingsSection::Appearance => appearance_panel::<S>(state, tokens, lang),
        SettingsSection::Language => language_panel::<S>(state, tokens, lang),
        SettingsSection::Composer => composer_panel::<S>(state, tokens, lang),
        SettingsSection::Notifications => notifications_panel::<S>(state, tokens, lang),
        SettingsSection::Privacy => privacy_panel::<S>(state, tokens, lang),
        SettingsSection::Security => security_panel::<S>(state, tokens, lang),
        SettingsSection::Shortcuts => shortcuts_panel(state, tokens, lang),
        SettingsSection::Advanced | SettingsSection::About => {
            advanced_panel::<S>(state, tokens, lang)
        }
        SettingsSection::General => workspace_general_panel::<S>(state, tokens, lang),
        SettingsSection::Members => members_panel(state, tokens, lang),
        SettingsSection::Permissions => permissions_panel(state, tokens, lang),
        SettingsSection::Audit => info_panel(
            tokens,
            lang,
            "settings.audit",
            &t(lang, "settings.auditDescription"),
        ),
        SettingsSection::Danger => {
            // Destructive operations stay out of the native v1 panel (no
            // accidental taps); show policy instead of a delete button.
            info_panel(
                tokens,
                lang,
                "settings.danger",
                &t(lang, "settings.dangerDescription"),
            )
        }
    }
}
