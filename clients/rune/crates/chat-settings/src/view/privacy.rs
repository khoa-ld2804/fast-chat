//! Privacy panel.

use super::labels::*;
use super::shared::*;
use super::*;

pub(super) fn privacy_panel<S: SettingsHost + 'static>(
    state: &SettingsState,
    tokens: &ChatTokens,
    lang: LanguageId,
) -> El {
    let p = &state.runtime.privacy;
    let mut policies = row().w_full().flex_wrap().gap(scale::SPACE_1);
    for policy in DmPolicy::ALL {
        policies = policies.child(choice::<S>(
            tokens,
            dm_policy_label(lang, policy),
            p.dm_policy == policy,
            format!("settings-dm-policy-{}", policy.id()),
            Action::SetDmPolicy(policy),
        ));
    }
    col()
        .key("settings-privacy-panel")
        .w_full()
        .gap(scale::SPACE_4)
        .child(panel_header(
            tokens,
            &t(lang, "settings.privacy"),
            &t(lang, "settings.privacyDescription"),
        ))
        .child(caption(tokens, t(lang, "settings.localOnly")))
        .child(
            card(tokens)
                .w_full()
                .child(toggle_row::<S>(
                    tokens,
                    lang,
                    t(lang, "settings.readReceipts"),
                    t(lang, "settings.readReceiptsHint"),
                    p.read_receipts,
                    "settings-privacy-read-receipts".into(),
                    Action::SetPrivacy(PrivacyToggle::ReadReceipts, true),
                    Action::SetPrivacy(PrivacyToggle::ReadReceipts, false),
                ))
                .child(toggle_row::<S>(
                    tokens,
                    lang,
                    t(lang, "settings.typingIndicators"),
                    t(lang, "settings.typingIndicatorsHint"),
                    p.typing_indicators,
                    "settings-privacy-typing".into(),
                    Action::SetPrivacy(PrivacyToggle::TypingIndicators, true),
                    Action::SetPrivacy(PrivacyToggle::TypingIndicators, false),
                ))
                .child(toggle_row::<S>(
                    tokens,
                    lang,
                    t(lang, "settings.showPresence"),
                    t(lang, "settings.showPresenceHint"),
                    p.show_presence,
                    "settings-privacy-presence".into(),
                    Action::SetPrivacy(PrivacyToggle::ShowPresence, true),
                    Action::SetPrivacy(PrivacyToggle::ShowPresence, false),
                )),
        )
        .child(
            card(tokens)
                .w_full()
                .child(kit::card_header(
                    &style(tokens),
                    t(lang, "settings.dmPolicyTitle"),
                    None,
                    None,
                ))
                .child(policies)
                .child(
                    text(dm_policy_hint(lang, p.dm_policy))
                        .font(tokens.section())
                        .color(tokens.text_tertiary)
                        .wrap(),
                ),
        )
        .child(caption(tokens, t(lang, "settings.privacyLocalOnlyCaption")))
        .child(caption(tokens, t(lang, "settings.blockingCaption")))
}
