use chat_ui::kit::{ButtonVariant, Card, CardPadding, CardVariant, Radius};
use chat_ui::theme::{ChatTokens, scale};
use rune::{El, ScrollSpec, col, row, text};

use crate::constants::*;
use crate::controller::{AuthAction, now_ms};
use crate::validation::AuthField;

use super::common::{
    alerts, avatar, badge, button, caption, danger_button, field_el, heading, style,
};
use super::format::{format_age, format_countdown, session_expiry_text};
use super::security_sections::{mfa_section, passkeys_section, password_section};
use super::types::{AuthHost, StepUpChoice};
use super::view::restoring_view;

/* ---------------------------- security panel --------------------------- */

pub(super) fn section(t: &ChatTokens, key: &str, title: &str) -> El {
    Card::new()
        .variant(CardVariant::Outlined)
        .padding(CardPadding::Lg)
        .gap(scale::SPACE_2)
        .child(heading(t, title))
        .build(&style(t))
        .key(format!("auth-section-{key}"))
        .w_full()
        .corners(style(t).corners(Radius::Xl))
}

pub(super) fn security_view<S: AuthHost>(state: &S, t: &ChatTokens, compact: bool) -> El {
    let auth = state.auth();
    let st = auth.state();
    let ui = auth.ui();
    let now = now_ms();
    let Some(user) = st.user() else {
        return restoring_view(t);
    };

    let header = Card::new()
        .variant(CardVariant::Outlined)
        .padding(CardPadding::Md)
        .gap(scale::SPACE_3)
        .build(&style(t))
        .key("auth-security-header")
        .w_full()
        .corners(style(t).corners(Radius::Xl))
        .child(
            row()
                .w_full()
                .items_center()
                .gap(scale::SPACE_3)
                .child(avatar(t, user.initials(), scale::AVATAR_LG))
                .child(
                    col()
                        .grow(1.0)
                        .min_w(0.0)
                        .gap(2.0)
                        .child(
                            text(if user.display_name.trim().is_empty() {
                                user.handle.as_str()
                            } else {
                                user.display_name.as_str()
                            })
                            .font(t.heading())
                            .color(t.text_primary),
                        )
                        .child(
                            text(format!("@{} · {}", user.handle, user.email))
                                .font(t.body())
                                .color(t.text_secondary),
                        ),
                )
                .child(
                    button(t, "Refresh", ButtonVariant::Ghost)
                        .key("auth-refresh-security")
                        .on_press(|s: &mut S| {
                            s.auth_mut().dispatch(AuthAction::RefreshSecurity);
                        }),
                ),
        )
        .child(
            row()
                .gap(scale::SPACE_2)
                .items_center()
                .child(badge(
                    t,
                    if user.email_verified {
                        "Email verified"
                    } else {
                        "Email not verified"
                    },
                    user.email_verified,
                ))
                .child(badge(
                    t,
                    if st.snapshot.mfa_verified {
                        "MFA verified"
                    } else {
                        "MFA not verified"
                    },
                    st.snapshot.mfa_verified,
                )),
        );

    let mut content = col()
        .key("auth-security")
        .w_full()
        .gap(scale::SPACE_3)
        .child(header)
        .child(alerts::<S>(state, t));

    content = content.child(password_section::<S>(t, ui));
    content = content.child(mfa_section::<S>(state, t, now));
    content = content.child(passkeys_section::<S>(state, t, now));

    /* Step-up -------------------------------------------------------- */
    let mut step_up = section(t, "step-up", "Confirm it’s you");
    step_up = step_up.child(caption(
        t,
        match st.step_up_remaining_ms(now) {
            Some(remaining) => format!(
                "Fresh verification is active for about {}.",
                format_countdown(remaining.max(0) as u64, STEP_UP_WINDOW_MS as u64)
            ),
            None => {
                "Sensitive changes need a fresh factor first. Verification lasts 5 minutes.".into()
            }
        },
    ));
    let mut choice_row = row().key("auth-stepup-choices").gap(scale::SPACE_2);
    for choice in StepUpChoice::ALL {
        choice_row = choice_row.child(
            button(
                t,
                choice.label(),
                if ui.step_up_choice == choice {
                    ButtonVariant::Primary
                } else {
                    ButtonVariant::Secondary
                },
            )
            .key(format!("auth-stepup-choice-{}", choice.label()))
            .on_press(move |s: &mut S| {
                s.auth_mut().dispatch(AuthAction::SetStepUpChoice(choice));
            }),
        );
    }
    step_up = step_up.child(choice_row);
    if ui.step_up_choice != StepUpChoice::Passkey {
        let (label, placeholder) = match ui.step_up_choice {
            StepUpChoice::Password => ("Your password", "Enter your password"),
            StepUpChoice::Totp => ("Authenticator code", "6-digit code"),
            StepUpChoice::RecoveryCode => ("Recovery code", "A saved recovery code"),
            StepUpChoice::Passkey => ("", ""),
        };
        step_up = step_up.child(field_el::<S>(
            t,
            ui.edit(AuthField::StepUpCode),
            label,
            AuthField::StepUpCode,
            placeholder,
            AuthAction::SubmitStepUp,
        ));
    }
    step_up = step_up.child(
        button(t, "Confirm it’s you", ButtonVariant::Primary)
            .key("auth-step-up")
            .on_press(|s: &mut S| {
                s.auth_mut().dispatch(AuthAction::SubmitStepUp);
            }),
    );
    content = content.child(step_up);

    /* Single sign-on ------------------------------------------------- */
    let mut sso = section(t, "sso", "Single sign-on");
    if st.identities.is_empty() {
        sso = sso.child(caption(t, "No single sign-on accounts connected yet."));
    } else {
        for identity in &st.identities {
            let provider = identity.provider.clone();
            let display = st
                .providers
                .iter()
                .find(|p| p.id == identity.provider)
                .map(|p| p.display_name.clone())
                .unwrap_or_else(|| identity.provider.clone());
            sso = sso.child(
                row()
                    .key(format!("auth-identity-{}", identity.provider))
                    .w_full()
                    .items_center()
                    .gap(scale::SPACE_2)
                    .child(
                        col()
                            .grow(1.0)
                            .min_w(0.0)
                            .gap(2.0)
                            .child(text(display).font(t.body()).color(t.text_primary))
                            .child(caption(
                                t,
                                if identity.email.is_empty() {
                                    identity.provider.clone()
                                } else {
                                    identity.email.clone()
                                },
                            )),
                    )
                    .child(
                        danger_button(t, "Disconnect")
                            .key(format!("auth-unlink-{}", identity.provider))
                            .on_press(move |s: &mut S| {
                                s.auth_mut()
                                    .dispatch(AuthAction::UnlinkOidc(provider.clone()));
                            }),
                    ),
            );
        }
    }
    if st.providers.is_empty() {
        sso = sso.child(caption(t, "No single sign-on providers are configured."));
    } else {
        let mut provider_row = row()
            .key("auth-sso-providers")
            .w_full()
            .gap(scale::SPACE_2)
            .items_center();
        for provider in &st.providers {
            let linked = st.identities.iter().any(|i| i.provider == provider.id);
            let id = provider.id.clone();
            provider_row = provider_row.child(
                button(
                    t,
                    if linked {
                        format!("Reconnect {}", provider.display_name)
                    } else {
                        format!("Connect {}", provider.display_name)
                    },
                    ButtonVariant::Secondary,
                )
                .key(format!("auth-link-{}", provider.id))
                .on_press(move |s: &mut S| {
                    s.auth_mut().dispatch(AuthAction::BeginOidcLink(id.clone()));
                }),
            );
        }
        sso = sso.child(provider_row);
    }
    if let Some(provider) = &ui.oidc_pending_provider {
        sso = sso.child(caption(
            t,
            format!("Finish connecting {provider} in your browser, then return to Chat."),
        ));
    }
    sso = sso.child(caption(t, "You can’t disconnect your last way to sign in."));
    content = content.child(sso);

    /* Sessions ------------------------------------------------------- */
    let mut sessions = section(t, "sessions", "Sessions & devices");
    if st.sessions.is_empty() {
        sessions = sessions.child(caption(t, "No other active sessions."));
    } else {
        for session in &st.sessions {
            let label = if !session.device_name.trim().is_empty() {
                session.device_name.clone()
            } else if !session.device_id.trim().is_empty() {
                session.device_id.clone()
            } else {
                "Unknown device".to_owned()
            };
            let id = session.id.clone();
            let mut row_el = row()
                .key(format!("auth-session-{}", session.id))
                .w_full()
                .items_center()
                .gap(scale::SPACE_2)
                .child(
                    col()
                        .grow(1.0)
                        .min_w(0.0)
                        .gap(2.0)
                        .child(
                            row()
                                .gap(scale::SPACE_2)
                                .items_center()
                                .child(text(label).font(t.body()).color(t.text_primary))
                                .child(badge(t, session.auth_method.label(), session.current)),
                        )
                        .child(caption(
                            t,
                            format!(
                                "Last used {} · {}",
                                format_age(session.last_used_at_ms, now),
                                session_expiry_text(session.expires_at_ms, now)
                            ),
                        )),
                );
            if session.current {
                row_el = row_el.child(badge(t, "This device", true));
            } else {
                row_el = row_el.child(
                    button(t, "Sign out", ButtonVariant::Secondary)
                        .key(format!("auth-revoke-{}", session.id))
                        .on_press(move |s: &mut S| {
                            s.auth_mut().dispatch(AuthAction::RevokeSession(id.clone()));
                        }),
                );
            }
            sessions = sessions.child(row_el);
        }
    }
    sessions = sessions.child(
        row()
            .key("auth-session-actions")
            .w_full()
            .gap(scale::SPACE_2)
            .child(
                button(t, "Sign out", ButtonVariant::Secondary)
                    .key("auth-logout")
                    .on_press(|s: &mut S| {
                        s.auth_mut().dispatch(AuthAction::Logout);
                    }),
            )
            .child(
                danger_button(t, "Sign out everywhere")
                    .key("auth-logout-all")
                    .on_press(|s: &mut S| {
                        s.auth_mut().dispatch(AuthAction::LogoutAll);
                    }),
            ),
    );
    content = content.child(sessions);

    let _ = compact;
    col()
        .key("auth-screen")
        .role("main")
        .w_full()
        .h_full()
        .scroll(ScrollSpec {
            stick_bottom: false,
        })
        .child(
            col()
                .w_full()
                .items_center()
                .padding(if compact {
                    scale::SPACE_3
                } else {
                    scale::SPACE_5
                })
                .child(
                    col()
                        .w_full()
                        .max_w(760.0)
                        .gap(scale::SPACE_3)
                        .child(content),
                ),
        )
}
