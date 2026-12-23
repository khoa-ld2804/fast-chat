//! Responsive Rune Settings screen composed from `chat_ui::kit` components:
//! desktop renders the 940×760 modal sheet centered over a dimmed backdrop
//! (228 px navigation rail + scrollable content); mobile renders a full-screen
//! sheet with horizontal section chips.
//!
//! Compose with [`view`] (controller) or [`view_host`] (any [`SettingsHost`]
//! implementing state + action mutation). The screen never touches the app
//! shell; the shell only needs to render [`view`] for its Settings route.

use chat_ui::icons;
use chat_ui::kit::{
    self, AvatarSize, Button as KitButton, ButtonSize, ButtonVariant, Card, CardPadding,
    CardVariant, EmptySize, Style, Tone,
};
use chat_ui::theme::{ChatTokens, scale};
use rune::{El, col, el, row, text};

mod account;
mod appearance;
mod composer;
mod privacy;
mod shared;
mod shell;
mod shortcuts;
mod workspace;

pub use shell::{view, view_host};

use crate::appearance::{
    BubbleStyleId, DensityId, FONT_SIZE_MESSAGE, FONT_SIZE_UI, MessageLayoutId, RADIUS_OPTIONS,
    RadiusId, SendModeId, density_scale, ui_font_scale,
};
use crate::i18n::{LOCALE_OPTIONS, LanguageId, t, translate};
use crate::push::{PushPermission, PushPlatformId, mask_secret};
use crate::settings::{DmPolicy, PresenceStatus};
use crate::shortcuts::{ShortcutAction, ShortcutScope, shortcuts};
use crate::state::{
    Action, AdvancedToggle, NotificationToggle, PrivacyToggle, SettingsController, SettingsGroup,
    SettingsHost, SettingsSection, SettingsState, StatusTone,
};
use crate::theme::{EffectiveTheme, PALETTE_OPTIONS, PaletteId, ThemeMode};
use crate::workspace::WORKSPACE_TONES;

mod labels {
    //! Localized labels for settings sections, options and status values.

    use super::*;

    pub(super) fn section_label(lang: LanguageId, section: SettingsSection) -> String {
        let key = match section {
            SettingsSection::Account => "settings.account",
            SettingsSection::Appearance => "settings.appearance",
            SettingsSection::Language => "settings.language",
            SettingsSection::Composer => "settings.composer",
            SettingsSection::Notifications => "settings.notifications",
            SettingsSection::Privacy => "settings.privacy",
            SettingsSection::Security => "settings.security",
            SettingsSection::Shortcuts => "settings.shortcuts",
            SettingsSection::Advanced => "settings.advanced",
            SettingsSection::About => "settings.about",
            SettingsSection::General => "settings.general",
            SettingsSection::Members => "settings.members",
            SettingsSection::Permissions => "settings.permissions",
            SettingsSection::Audit => "settings.audit",
            SettingsSection::Danger => "settings.danger",
        };
        t(lang, key)
    }

    pub(super) fn group_label(lang: LanguageId, group: SettingsGroup) -> String {
        match group {
            SettingsGroup::Personal => t(lang, "settings.personal"),
            SettingsGroup::Workspace => t(lang, "settings.workspace"),
        }
    }

    pub(super) fn theme_mode_label(lang: LanguageId, mode: ThemeMode) -> String {
        match mode {
            ThemeMode::Light => t(lang, "settings.themeLight"),
            ThemeMode::Dark => t(lang, "settings.themeDark"),
            ThemeMode::System => t(lang, "settings.themeSystem"),
        }
    }

    pub(super) fn effective_theme_label(lang: LanguageId, theme: EffectiveTheme) -> String {
        match theme {
            EffectiveTheme::Light => t(lang, "settings.effectiveLight"),
            EffectiveTheme::Dark => t(lang, "settings.effectiveDark"),
        }
    }

    pub(super) fn palette_label(lang: LanguageId, palette: PaletteId) -> String {
        let key = match palette {
            PaletteId::Discord => "settings.paletteDiscord",
            PaletteId::Slack => "settings.paletteSlack",
            PaletteId::Linear => "settings.paletteLinear",
            PaletteId::Mono => "settings.paletteMono",
            PaletteId::Notebook => "settings.paletteNotebook",
        };
        t(lang, key)
    }

    pub(super) fn palette_blurb(lang: LanguageId, palette: PaletteId) -> String {
        let key = match palette {
            PaletteId::Discord => "settings.paletteDiscordBlurb",
            PaletteId::Slack => "settings.paletteSlackBlurb",
            PaletteId::Linear => "settings.paletteLinearBlurb",
            PaletteId::Mono => "settings.paletteMonoBlurb",
            PaletteId::Notebook => "settings.paletteNotebookBlurb",
        };
        t(lang, key)
    }

    pub(super) fn radius_label(lang: LanguageId, radius: RadiusId) -> String {
        match radius {
            RadiusId::Sharp => t(lang, "settings.radiusSharp"),
            RadiusId::Soft => t(lang, "settings.radiusSoft"),
            RadiusId::Round => t(lang, "settings.radiusRound"),
        }
    }

    pub(super) fn density_label(lang: LanguageId, density: DensityId) -> String {
        match density {
            DensityId::Compact => t(lang, "settings.densityCompact"),
            DensityId::Comfortable => t(lang, "settings.densityComfortable"),
            DensityId::Roomy => t(lang, "settings.densityRoomy"),
        }
    }

    pub(super) fn layout_label(lang: LanguageId, layout: MessageLayoutId) -> String {
        match layout {
            MessageLayoutId::Bubbles => t(lang, "settings.layoutBubbles"),
            MessageLayoutId::Stream => t(lang, "settings.layoutStream"),
            MessageLayoutId::Teams => t(lang, "settings.layoutTeams"),
        }
    }

    pub(super) fn layout_hint(lang: LanguageId, layout: MessageLayoutId) -> String {
        match layout {
            MessageLayoutId::Bubbles => t(lang, "settings.layoutBubblesHint"),
            MessageLayoutId::Stream => t(lang, "settings.layoutStreamHint"),
            MessageLayoutId::Teams => t(lang, "settings.layoutTeamsHint"),
        }
    }

    pub(super) fn layout_blurb(lang: LanguageId, layout: MessageLayoutId) -> String {
        match layout {
            MessageLayoutId::Bubbles => t(lang, "settings.layoutBubblesBlurb"),
            MessageLayoutId::Stream => t(lang, "settings.layoutStreamBlurb"),
            MessageLayoutId::Teams => t(lang, "settings.layoutTeamsBlurb"),
        }
    }

    pub(super) fn bubble_label(lang: LanguageId, style: BubbleStyleId) -> String {
        match style {
            BubbleStyleId::Solid => t(lang, "settings.bubbleSolid"),
            BubbleStyleId::Outline => t(lang, "settings.bubbleOutline"),
            BubbleStyleId::Transparent => t(lang, "settings.bubbleTransparent"),
            BubbleStyleId::None => t(lang, "settings.bubbleNone"),
        }
    }

    pub(super) fn send_mode_label(lang: LanguageId, mode: SendModeId) -> String {
        match mode {
            SendModeId::Enter => t(lang, "settings.sendEnter"),
            SendModeId::Editor => t(lang, "settings.sendEditor"),
        }
    }

    pub(super) fn send_mode_blurb(lang: LanguageId, mode: SendModeId) -> String {
        match mode {
            SendModeId::Enter => t(lang, "settings.sendEnterBlurb"),
            SendModeId::Editor => t(lang, "settings.sendEditorBlurb"),
        }
    }

    pub(super) fn presence_kit(presence: PresenceStatus) -> kit::Presence {
        match presence {
            PresenceStatus::Online => kit::Presence::Online,
            PresenceStatus::Idle => kit::Presence::Away,
            PresenceStatus::Dnd => kit::Presence::Busy,
            PresenceStatus::Offline => kit::Presence::Offline,
        }
    }

    pub(super) fn presence_label(lang: LanguageId, presence: PresenceStatus) -> String {
        match presence {
            PresenceStatus::Online => t(lang, "settings.presenceOnline"),
            PresenceStatus::Idle => t(lang, "settings.presenceIdle"),
            PresenceStatus::Dnd => t(lang, "settings.presenceDnd"),
            PresenceStatus::Offline => t(lang, "settings.presenceOffline"),
        }
    }

    pub(super) fn dm_policy_label(lang: LanguageId, policy: DmPolicy) -> String {
        match policy {
            DmPolicy::Everyone => t(lang, "settings.dmEveryone"),
            DmPolicy::Members => t(lang, "settings.dmMembers"),
            DmPolicy::Nobody => t(lang, "settings.dmNobody"),
        }
    }

    pub(super) fn dm_policy_hint(lang: LanguageId, policy: DmPolicy) -> String {
        match policy {
            DmPolicy::Everyone => t(lang, "settings.dmEveryoneHint"),
            DmPolicy::Members => t(lang, "settings.dmMembersHint"),
            DmPolicy::Nobody => t(lang, "settings.dmNobodyHint"),
        }
    }

    pub(super) fn push_permission_label(lang: LanguageId, permission: PushPermission) -> String {
        match permission {
            PushPermission::Default => t(lang, "settings.pushPermissionDefault"),
            PushPermission::Granted => t(lang, "settings.pushPermissionGranted"),
            PushPermission::Denied => t(lang, "settings.pushPermissionDenied"),
            PushPermission::Unsupported => t(lang, "settings.pushPermissionUnsupported"),
        }
    }

    pub(super) fn push_platform_label(lang: LanguageId, platform: PushPlatformId) -> String {
        match platform {
            PushPlatformId::Ios => t(lang, "settings.pushPlatformIos"),
            PushPlatformId::Android => t(lang, "settings.pushPlatformAndroid"),
            PushPlatformId::Web => t(lang, "settings.pushPlatformWeb"),
        }
    }

    pub(super) fn shortcut_scope_label(lang: LanguageId, scope: ShortcutScope) -> String {
        let key = match scope {
            ShortcutScope::Global => "settings.scopeGlobal",
            ShortcutScope::Composer => "settings.scopeComposer",
            ShortcutScope::MarkdownEditor => "settings.scopeMarkdownEditor",
            ShortcutScope::Document => "settings.scopeDocument",
            ShortcutScope::SearchOverlay => "settings.scopeSearchOverlay",
            ShortcutScope::Forum => "settings.scopeForum",
            ShortcutScope::Settings => "settings.scopeSettings",
        };
        t(lang, key)
    }

    pub(super) fn shortcut_action_label(lang: LanguageId, action: ShortcutAction) -> String {
        let key = match action {
            ShortcutAction::SearchMessages => "settings.shortcutSearchMessages",
            ShortcutAction::DismissOverlay => "settings.shortcutDismissOverlay",
            ShortcutAction::ToggleSidebar => "settings.shortcutToggleSidebar",
            ShortcutAction::CloseThread => "settings.shortcutCloseThread",
            ShortcutAction::CancelReply => "settings.shortcutCancelReply",
            ShortcutAction::SendMessage => "settings.shortcutSendMessage",
            ShortcutAction::InsertNewLine => "settings.shortcutInsertNewLine",
            ShortcutAction::Bold => "settings.shortcutBold",
            ShortcutAction::Italic => "settings.shortcutItalic",
            ShortcutAction::InlineCode => "settings.shortcutInlineCode",
            ShortcutAction::InsertLink => "settings.shortcutInsertLink",
            ShortcutAction::SaveDocument => "settings.shortcutSaveDocument",
            ShortcutAction::SelectScope1 => "settings.shortcutSelectScope1",
            ShortcutAction::SelectScope2 => "settings.shortcutSelectScope2",
            ShortcutAction::SelectScope3 => "settings.shortcutSelectScope3",
            ShortcutAction::SelectScope4 => "settings.shortcutSelectScope4",
            ShortcutAction::SelectScope5 => "settings.shortcutSelectScope5",
            ShortcutAction::NextResult => "settings.shortcutNextResult",
            ShortcutAction::PreviousResult => "settings.shortcutPreviousResult",
            ShortcutAction::OpenResult => "settings.shortcutOpenResult",
            ShortcutAction::SearchCycleScope => "settings.shortcutSearchCycleScope",
            ShortcutAction::ForumNextPost => "settings.shortcutForumNextPost",
            ShortcutAction::ForumPreviousPost => "settings.shortcutForumPreviousPost",
        };
        t(lang, key)
    }

    pub(super) fn shortcut_condition_label(lang: LanguageId, condition: &str) -> String {
        let key = match condition {
            "overlay open" => Some("settings.condOverlayOpen"),
            "mobile sidebar open" => Some("settings.condMobileSidebarOpen"),
            "thread open" => Some("settings.condThreadOpen"),
            "reply target set" => Some("settings.condReplyTargetSet"),
            "send mode = enter" => Some("settings.condSendModeEnter"),
            "send mode = editor" => Some("settings.condSendModeEditor"),
            "raster focus" => Some("settings.condRasterFocus"),
            _ => None,
        };
        key.map(|key| t(lang, key))
            .unwrap_or_else(|| condition.to_owned())
    }

    pub(super) fn workspace_role_label(lang: LanguageId, role: &str) -> String {
        match role {
            "owner" => t(lang, "settings.roleOwner"),
            "admin" => t(lang, "settings.roleAdmin"),
            "member" => t(lang, "settings.roleMember"),
            _ => role.to_owned(),
        }
    }

    pub(super) fn push_status_label(lang: LanguageId, status: &str) -> String {
        let key = match status {
            "Push device registered" => Some("settings.pushStatusRegistered"),
            "Push device unregistered" => Some("settings.pushStatusUnregistered"),
            "Push notifications are blocked in system settings" => {
                Some("settings.pushStatusBlocked")
            }
            _ => None,
        };
        key.map(|key| t(lang, key))
            .unwrap_or_else(|| status.to_owned())
    }
}

mod notifications {
    //! Notification and privacy panels.

    use super::labels::*;
    use super::shared::*;
    use super::*;

    pub(super) fn notifications_panel<S: SettingsHost + 'static>(
        state: &SettingsState,
        tokens: &ChatTokens,
        lang: LanguageId,
    ) -> El {
        let n = &state.runtime.notifications;
        let push = &state.push;
        let mut permission_row = row().gap(scale::SPACE_1).flex_wrap();
        for permission in [
            PushPermission::Default,
            PushPermission::Granted,
            PushPermission::Denied,
            PushPermission::Unsupported,
        ] {
            permission_row = permission_row.child(choice::<S>(
                tokens,
                push_permission_label(lang, permission),
                push.permission == permission,
                format!("settings-push-permission-{}", permission.id()),
                Action::SetPushPermission(permission),
            ));
        }

        let mut push_card = card(tokens)
            .w_full()
            .child(kit::card_header(
                &style(tokens),
                t(lang, "settings.pushRegistration"),
                None,
                None,
            ))
            .child(permission_row)
            .child(
                text(
                    push.status
                        .as_deref()
                        .map(|status| push_status_label(lang, status))
                        .unwrap_or_else(|| t(lang, "settings.pushNoDevice")),
                )
                .font(tokens.body())
                .color(tokens.text_secondary)
                .wrap(),
            );
        if let Some(reg) = &push.registered {
            push_card = push_card
                .child(field_row(
                    tokens,
                    &tr(
                        lang,
                        "settings.pushRegistered",
                        &[("platform", &push_platform_label(lang, reg.platform))],
                    ),
                    &tr(
                        lang,
                        "settings.pushTokenMasked",
                        &[
                            ("token", &mask_secret(&reg.token)),
                            ("device", &mask_secret(&reg.device_id)),
                        ],
                    ),
                ))
                .child(press::<S>(
                    button(
                        tokens,
                        t(lang, "settings.unregisterPush"),
                        ButtonVariant::Secondary,
                    )
                    .key("settings-unregister-push"),
                    Action::UnregisterPush(reg.token.clone()),
                ));
        }
        if let Some(payload) = &state.payloads.last {
            push_card = push_card.child(field_row(
                tokens,
                &tr(
                    lang,
                    "settings.lastPayload",
                    &[
                        ("kind", &format!("{:?}", payload.kind)),
                        ("time", &state.payloads.received.to_string()),
                    ],
                ),
                &t(lang, "settings.payloadRedacted"),
            ));
        }

        col()
            .key("settings-notifications-panel")
            .w_full()
            .gap(scale::SPACE_4)
            .child(panel_header(
                tokens,
                &t(lang, "settings.notifications"),
                &t(lang, "settings.notificationsDescription"),
            ))
            .child(caption(tokens, t(lang, "settings.localOnly")))
            .child(
                card(tokens)
                    .w_full()
                    .child(toggle_row::<S>(
                        tokens,
                        lang,
                        t(lang, "settings.notifyDirectMessages"),
                        t(lang, "settings.notifyDirectMessagesHint"),
                        n.direct_messages,
                        "settings-notify-dms".into(),
                        Action::SetNotification(NotificationToggle::DirectMessages, true),
                        Action::SetNotification(NotificationToggle::DirectMessages, false),
                    ))
                    .child(toggle_row::<S>(
                        tokens,
                        lang,
                        t(lang, "settings.notifyMentions"),
                        t(lang, "settings.notifyMentionsHint"),
                        n.mentions,
                        "settings-notify-mentions".into(),
                        Action::SetNotification(NotificationToggle::Mentions, true),
                        Action::SetNotification(NotificationToggle::Mentions, false),
                    ))
                    .child(toggle_row::<S>(
                        tokens,
                        lang,
                        t(lang, "settings.notifySounds"),
                        t(lang, "settings.notifySoundsHint"),
                        n.message_sounds,
                        "settings-notify-sounds".into(),
                        Action::SetNotification(NotificationToggle::MessageSounds, true),
                        Action::SetNotification(NotificationToggle::MessageSounds, false),
                    ))
                    .child(toggle_row::<S>(
                        tokens,
                        lang,
                        t(lang, "settings.notifyDesktop"),
                        t(lang, "settings.notifyDesktopHint"),
                        n.desktop_alerts,
                        "settings-notify-desktop".into(),
                        Action::SetNotification(NotificationToggle::DesktopAlerts, true),
                        Action::SetNotification(NotificationToggle::DesktopAlerts, false),
                    ))
                    .child(toggle_row::<S>(
                        tokens,
                        lang,
                        t(lang, "settings.notifyDigest"),
                        t(lang, "settings.notifyDigestHint"),
                        n.weekly_digest,
                        "settings-notify-digest".into(),
                        Action::SetNotification(NotificationToggle::WeeklyDigest, true),
                        Action::SetNotification(NotificationToggle::WeeklyDigest, false),
                    )),
            )
            .child(push_card)
            .child(caption(tokens, t(lang, "settings.pushCaption")))
    }
}

mod security {
    //! Security panel.

    use super::shared::*;
    use super::*;

    pub(super) fn security_panel<S: SettingsHost + 'static>(
        state: &SettingsState,
        tokens: &ChatTokens,
        lang: LanguageId,
    ) -> El {
        let summary = &state.security;
        let mfa_status = if summary.mfa_enabled {
            t(lang, "settings.enabled")
        } else {
            t(lang, "settings.notEnabled")
        };
        let email_status = if summary.email_verified {
            t(lang, "settings.verified")
        } else {
            t(lang, "settings.unverified")
        };
        let sessions_count = summary
            .active_sessions
            .map(|n| n.to_string())
            .unwrap_or_else(|| "—".into());
        let mut cards = col()
            .w_full()
            .gap(scale::SPACE_2)
            .child(toggleless_summary_row(
                tokens,
                &t(lang, "settings.twoFactor"),
                &mfa_status,
                summary.mfa_enabled,
            ))
            .child(toggleless_summary_row(
                tokens,
                &t(lang, "settings.emailVerification"),
                &email_status,
                summary.email_verified,
            ))
            .child(toggleless_summary_row(
                tokens,
                &t(lang, "settings.activeSessions"),
                &sessions_count,
                summary.active_sessions.unwrap_or(0) > 0,
            ));
        if let Some(email) = &summary.email {
            cards = cards.child(field_row(tokens, &t(lang, "settings.accountEmail"), email));
        }
        for session in state.sessions.iter().take(5) {
            let kind = if session.current {
                t(lang, "settings.thisDevice")
            } else {
                t(lang, "settings.session")
            };
            let device = if session.device_name.is_empty() {
                t(lang, "settings.unknownDevice")
            } else {
                session.device_name.clone()
            };
            let mfa = if session.mfa_verified {
                t(lang, "settings.sessionMfa")
            } else {
                String::new()
            };
            cards = cards.child(field_row(
                tokens,
                &format!("{kind} · {device}{mfa}"),
                &session.id,
            ));
        }

        col()
            .key("settings-security-panel")
            .w_full()
            .gap(scale::SPACE_4)
            .child(panel_header(
                tokens,
                &t(lang, "settings.security"),
                &t(lang, "settings.securityDescription"),
            ))
            .child(card(tokens).w_full().child(cards))
            .child(caption(tokens, t(lang, "settings.securityCaption")))
    }

    pub(super) fn toggleless_summary_row(
        tokens: &ChatTokens,
        label: &str,
        value: &str,
        on: bool,
    ) -> El {
        let s = style(tokens);
        let control = badge(tokens, value.to_owned(), on);
        kit::settings_row(&s, label.to_owned(), None, Some(control), false)
            .min_h(36.0)
            .padding(scale::SPACE_2)
            .radius(scale::RADIUS_MD)
            .fill(tokens.surface_0)
            .border(1.0, tokens.border_subtle)
    }
}
