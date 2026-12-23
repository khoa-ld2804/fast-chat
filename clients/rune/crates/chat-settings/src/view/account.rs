//! Account and profile panel.

use super::labels::*;
use super::shared::*;
use super::*;

pub(super) fn account_panel<S: SettingsHost + 'static>(
    state: &SettingsState,
    tokens: &ChatTokens,
    lang: LanguageId,
) -> El {
    let profile = &state.runtime.profile;
    let remote = state.profile.as_ref();
    let initials: String = profile
        .display_name
        .split_whitespace()
        .filter_map(|word| word.chars().next())
        .take(2)
        .collect::<String>()
        .to_uppercase();
    let display_name = if profile.display_name.is_empty() {
        t(lang, "settings.unnamed")
    } else {
        profile.display_name.clone()
    };

    let status_note = if profile.status_note.is_empty() {
        t(lang, "settings.fieldNoStatusNote")
    } else {
        profile.status_note.clone()
    };
    let mut field_list = col()
        .w_full()
        .gap(scale::SPACE_2)
        .child(field_row(
            tokens,
            &t(lang, "settings.fieldDisplayName"),
            &display_name,
        ))
        .child(field_row(
            tokens,
            &t(lang, "settings.fieldHandle"),
            &format!("@{}", profile.handle),
        ))
        .child(field_row(
            tokens,
            &t(lang, "settings.fieldBio"),
            &profile.bio,
        ))
        .child(field_row(
            tokens,
            &t(lang, "settings.fieldStatusNote"),
            &status_note,
        ));
    if let Some(user) = remote {
        if let Some(email) = &user.email {
            let verified_label = if user.email_verified {
                t(lang, "settings.verified")
            } else {
                t(lang, "settings.unverified")
            };
            field_list = field_list.child(field_row(
                tokens,
                &t(lang, "settings.fieldEmail"),
                &format!("{email} · {verified_label}"),
            ));
        }
        let identity = remote_identity(lang, user);
        if !identity.is_empty() {
            field_list = field_list.child(field_row(
                tokens,
                &t(lang, "settings.fieldAccount"),
                &identity,
            ));
        }
    }

    let mut presences = row().w_full().flex_wrap().gap(scale::SPACE_1);
    for presence in PresenceStatus::ALL {
        presences = presences.child(choice::<S>(
            tokens,
            presence_label(lang, presence),
            profile.presence == presence,
            format!("settings-presence-{}", presence.id()),
            Action::SetPresence(presence),
        ));
    }

    col()
        .key("settings-account-panel")
        .w_full()
        .gap(scale::SPACE_4)
        .child(panel_header(
            tokens,
            &t(lang, "settings.accountTitle"),
            &t(lang, "settings.accountDescription"),
        ))
        .child(caption(tokens, t(lang, "settings.localOnly")))
        .child(
            card(tokens)
                .w_full()
                .child(
                    row()
                        .gap(scale::SPACE_3)
                        .items_center()
                        .child(avatar(tokens, initials, scale::AVATAR_LG))
                        .child(
                            col()
                                .gap(2.0)
                                .min_w(0.0)
                                .child(
                                    text(&display_name)
                                        .font(style(tokens).display(17.0, 680.0))
                                        .color(tokens.text_primary),
                                )
                                .child(
                                    row()
                                        .gap(4.0)
                                        .items_center()
                                        .child(kit::presence_dot(
                                            &style(tokens),
                                            presence_kit(profile.presence),
                                            7.0,
                                        ))
                                        .child(
                                            text(format!(
                                                "@{} · {}",
                                                profile.handle,
                                                presence_label(lang, profile.presence)
                                            ))
                                            .font(tokens.body())
                                            .color(tokens.text_secondary),
                                        ),
                                ),
                        ),
                )
                .child(field_list)
                .child(
                    text(t(lang, "settings.fieldPresence"))
                        .font(tokens.section())
                        .color(tokens.text_tertiary),
                )
                .child(presences)
                .child(
                    row()
                        .gap(scale::SPACE_2)
                        .child(press::<S>(
                            button(tokens, t(lang, "common.save"), ButtonVariant::Primary)
                                .key("settings-save-profile"),
                            Action::SaveProfile,
                        ))
                        .child(press::<S>(
                            button(tokens, t(lang, "common.cancel"), ButtonVariant::Ghost)
                                .key("settings-reset-profile"),
                            Action::ResetProfile,
                        )),
                ),
        )
}

pub(super) fn remote_identity(lang: LanguageId, user: &crate::state::UserProfile) -> String {
    let mut parts: Vec<String> = Vec::new();
    if !user.team.is_empty() {
        parts.push(tr(lang, "settings.team", &[("team", &user.team)]));
    }
    if !user.id.is_empty() {
        parts.push(user.id.clone());
    }
    parts.join(" · ")
}
