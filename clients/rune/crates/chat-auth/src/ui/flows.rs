use chat_ui::kit::ButtonVariant;
use chat_ui::theme::{ChatTokens, scale};
use rune::{El, col, row, text};

use crate::constants::*;
use crate::controller::{AuthAction, now_ms};
use crate::model::{MfaMethod, PasskeyPurpose};
use crate::validation::AuthField;

use super::common::{
    alerts, auth_title, button, caption, divider, field_el, strength_meter,
};
use super::format::format_countdown;
use super::types::{AuthHost, AuthScreen};

/* ------------------------------ public flows --------------------------- */

pub(super) fn login_view<S: AuthHost>(state: &S, t: &ChatTokens) -> El {
    let auth = state.auth();
    let ui = auth.ui();
    let st = auth.state();

    let mut body = col()
        .key("auth-login")
        .w_full()
        .gap(14.0)
        .child(auth_title(t, "Sign in to Fast Chat"))
        .child(caption(
            t,
            "Use your email and password, a passkey, or single sign-on.",
        ))
        .child(alerts::<S>(state, t))
        .child(field_el::<S>(
            t,
            ui.edit(AuthField::Email),
            "Email",
            AuthField::Email,
            "you@example.com",
            AuthAction::SubmitLogin,
        ))
        .child(field_el::<S>(
            t,
            ui.edit(AuthField::Password),
            "Password",
            AuthField::Password,
            "Your password",
            AuthAction::SubmitLogin,
        ));

    body = body
        .child(
            row()
                .w_full()
                .justify_between()
                .items_center()
                .gap(scale::SPACE_2)
                .child(
                    button(t, "Forgot password?", ButtonVariant::Ghost)
                        .key("auth-forgot-link")
                        .on_press(|s: &mut S| {
                            s.auth_mut()
                                .dispatch(AuthAction::Open(AuthScreen::ForgotPassword));
                        }),
                )
                .child(
                    button(t, "Create account", ButtonVariant::Secondary)
                        .key("auth-go-register")
                        .on_press(|s: &mut S| {
                            s.auth_mut()
                                .dispatch(AuthAction::Open(AuthScreen::Register));
                        }),
                ),
        )
        .child(
            button(t, "Sign in", ButtonVariant::Primary)
                .key("auth-submit-login")
                .w_full()
                .h(scale::TOUCH_TARGET)
                .on_press(|s: &mut S| {
                    s.auth_mut().dispatch(AuthAction::SubmitLogin);
                }),
        )
        .child(divider(t));

    if ui.passkey_assertion.is_some() {
        let purpose = ui.passkey_purpose;
        if purpose == PasskeyPurpose::Login {
            body = body.child(
                col()
                    .key("auth-passkey-assertion")
                    .w_full()
                    .padding(scale::SPACE_3)
                    .gap(scale::SPACE_2)
                    .radius(scale::RADIUS_MD)
                    .fill(t.surface_inset)
                    .border(1.0, t.border_subtle)
                    .child(
                        text("Finish passkey sign-in")
                            .font(t.heading())
                            .color(t.text_primary),
                    )
                    .child(caption(
                        t,
                        "Approve the passkey prompt on your device, then paste its response here.",
                    ))
                    .child(field_el::<S>(
                        t,
                        ui.edit(AuthField::CredentialJson),
                        "Passkey response JSON",
                        AuthField::CredentialJson,
                        "Paste the credential JSON from the authenticator",
                        AuthAction::FinishPasskeyAssertion {
                            credential_json: String::new(),
                        },
                    ))
                    .child(
                        button(t, "Complete passkey sign-in", ButtonVariant::Primary)
                            .key("auth-finish-passkey-login")
                            .w_full()
                            .on_press(|s: &mut S| {
                                s.auth_mut().dispatch(AuthAction::FinishPasskeyAssertion {
                                    credential_json: String::new(),
                                });
                            }),
                    ),
            );
        }
    } else {
        body = body.child(
            button(t, "Sign in with a passkey", ButtonVariant::Secondary)
                .key("auth-passkey-login")
                .w_full()
                .h(scale::TOUCH_TARGET)
                .on_press(|s: &mut S| {
                    s.auth_mut().dispatch(AuthAction::BeginPasskeyLogin);
                }),
        );
    }

    if st.providers.is_empty() {
        body = body.child(
            button(t, "Continue with single sign-on", ButtonVariant::Secondary)
                .key("auth-load-providers")
                .w_full()
                .h(scale::TOUCH_TARGET)
                .on_press(|s: &mut S| {
                    s.auth_mut().dispatch(AuthAction::LoadProviders);
                }),
        );
    } else {
        let mut providers = col().key("auth-providers").w_full().gap(scale::SPACE_2);
        for provider in &st.providers {
            let id = provider.id.clone();
            providers = providers.child(
                button(
                    t,
                    format!("Continue with {}", provider.display_name),
                    ButtonVariant::Secondary,
                )
                .key(format!("auth-oidc-login-{}", provider.id))
                .w_full()
                .h(scale::TOUCH_TARGET)
                .on_press(move |s: &mut S| {
                    s.auth_mut()
                        .dispatch(AuthAction::BeginOidcLogin(id.clone()));
                }),
            );
        }
        body = body.child(providers);
    }
    if let Some(provider) = &ui.oidc_pending_provider {
        body = body.child(caption(
            t,
            format!("Waiting for single sign-on ({provider}) in your browser…"),
        ));
    }
    body
}

pub(super) fn register_view<S: AuthHost>(state: &S, t: &ChatTokens) -> El {
    let auth = state.auth();
    let ui = auth.ui();
    col()
        .key("auth-register")
        .w_full()
        .gap(14.0)
        .child(auth_title(t, "Create your account"))
        .child(caption(
            t,
            "Sign up with email, then add a passkey or single sign-on from Security.",
        ))
        .child(alerts::<S>(state, t))
        .child(field_el::<S>(
            t,
            ui.edit(AuthField::Email),
            "Email",
            AuthField::Email,
            "you@example.com",
            AuthAction::SubmitRegister,
        ))
        .child(field_el::<S>(
            t,
            ui.edit(AuthField::DisplayName),
            "Display name (optional)",
            AuthField::DisplayName,
            "How people see you",
            AuthAction::SubmitRegister,
        ))
        .child(field_el::<S>(
            t,
            ui.edit(AuthField::Handle),
            "Handle",
            AuthField::Handle,
            "lowercase letters, numbers, underscores",
            AuthAction::SubmitRegister,
        ))
        .child(field_el::<S>(
            t,
            ui.edit(AuthField::Password),
            "Password",
            AuthField::Password,
            "At least 12 characters",
            AuthAction::SubmitRegister,
        ))
        .child(strength_meter(t, &ui.password.text))
        .child(field_el::<S>(
            t,
            ui.edit(AuthField::PasswordConfirm),
            "Confirm password",
            AuthField::PasswordConfirm,
            "Repeat your password",
            AuthAction::SubmitRegister,
        ))
        .child(
            button(t, "Create account", ButtonVariant::Primary)
                .key("auth-submit-register")
                .w_full()
                .h(scale::TOUCH_TARGET)
                .on_press(|s: &mut S| {
                    s.auth_mut().dispatch(AuthAction::SubmitRegister);
                }),
        )
        .child(
            button(t, "Already have an account? Sign in", ButtonVariant::Ghost)
                .key("auth-go-login")
                .w_full()
                .on_press(|s: &mut S| {
                    s.auth_mut().dispatch(AuthAction::Open(AuthScreen::Login));
                }),
        )
}

pub(super) fn verify_email_view<S: AuthHost>(state: &S, t: &ChatTokens) -> El {
    let auth = state.auth();
    let ui = auth.ui();
    col()
        .key("auth-verify-email")
        .w_full()
        .gap(14.0)
        .child(auth_title(t, "Verify your email"))
        .child(caption(
            t,
            "Open the link we emailed you, or paste its token below. Verification is required before email sign-in.",
        ))
        .child(alerts::<S>(state, t))
        .child(field_el::<S>(
            t,
            ui.edit(AuthField::Email),
            "Email",
            AuthField::Email,
            "you@example.com",
            AuthAction::SubmitVerifyEmail,
        ))
        .child(field_el::<S>(
            t,
            ui.edit(AuthField::VerifyToken),
            "Verification token",
            AuthField::VerifyToken,
            "Paste the token from your verification link",
            AuthAction::SubmitVerifyEmail,
        ))
        .child(
            button(t, "Verify email", ButtonVariant::Primary)
                .key("auth-submit-verify")
                .w_full()
                .h(scale::TOUCH_TARGET)
                .on_press(|s: &mut S| {
                    s.auth_mut().dispatch(AuthAction::SubmitVerifyEmail);
                }),
        )
        .child(
            button(t, "Resend verification email", ButtonVariant::Secondary)
                .key("auth-resend-verify")
                .w_full()
                .h(scale::TOUCH_TARGET)
                .on_press(|s: &mut S| {
                    s.auth_mut().dispatch(AuthAction::ResendVerification);
                }),
        )
        .child(
            button(t, "Back to sign in", ButtonVariant::Ghost)
                .key("auth-verify-back")
                .on_press(|s: &mut S| {
                    s.auth_mut().dispatch(AuthAction::Open(AuthScreen::Login));
                }),
        )
}

pub(super) fn forgot_view<S: AuthHost>(state: &S, t: &ChatTokens) -> El {
    let auth = state.auth();
    let ui = auth.ui();
    col()
        .key("auth-forgot")
        .w_full()
        .gap(14.0)
        .child(auth_title(t, "Reset your password"))
        .child(caption(
            t,
            "Enter your email and we’ll send a reset link if an account exists.",
        ))
        .child(alerts::<S>(state, t))
        .child(field_el::<S>(
            t,
            ui.edit(AuthField::Email),
            "Email",
            AuthField::Email,
            "you@example.com",
            AuthAction::SubmitForgotPassword,
        ))
        .child(
            button(t, "Send reset link", ButtonVariant::Primary)
                .key("auth-submit-forgot")
                .w_full()
                .h(scale::TOUCH_TARGET)
                .on_press(|s: &mut S| {
                    s.auth_mut().dispatch(AuthAction::SubmitForgotPassword);
                }),
        )
        .child(
            row()
                .w_full()
                .justify_between()
                .items_center()
                .child(
                    button(t, "Back to sign in", ButtonVariant::Ghost)
                        .key("auth-forgot-back")
                        .on_press(|s: &mut S| {
                            s.auth_mut().dispatch(AuthAction::Open(AuthScreen::Login));
                        }),
                )
                .child(
                    button(t, "Have a reset token?", ButtonVariant::Ghost)
                        .key("auth-goto-reset")
                        .on_press(|s: &mut S| {
                            s.auth_mut()
                                .dispatch(AuthAction::Open(AuthScreen::ResetPassword));
                        }),
                ),
        )
}

pub(super) fn reset_view<S: AuthHost>(state: &S, t: &ChatTokens) -> El {
    let auth = state.auth();
    let ui = auth.ui();
    col()
        .key("auth-reset")
        .w_full()
        .gap(14.0)
        .child(auth_title(t, "Choose a new password"))
        .child(caption(
            t,
            "Paste the reset token from your link and pick a new password. Resetting signs out all devices.",
        ))
        .child(alerts::<S>(state, t))
        .child(field_el::<S>(
            t,
            ui.edit(AuthField::ResetToken),
            "Reset token",
            AuthField::ResetToken,
            "Paste the token from your reset link",
            AuthAction::SubmitResetPassword,
        ))
        .child(field_el::<S>(
            t,
            ui.edit(AuthField::NewPassword),
            "New password",
            AuthField::NewPassword,
            "At least 12 characters",
            AuthAction::SubmitResetPassword,
        ))
        .child(strength_meter(t, &ui.new_password.text))
        .child(field_el::<S>(
            t,
            ui.edit(AuthField::PasswordConfirm),
            "Confirm new password",
            AuthField::PasswordConfirm,
            "Repeat your new password",
            AuthAction::SubmitResetPassword,
        ))
        .child(
            button(t, "Set new password", ButtonVariant::Primary)
                .key("auth-submit-reset")
                .w_full()
                .h(scale::TOUCH_TARGET)
                .on_press(|s: &mut S| {
                    s.auth_mut().dispatch(AuthAction::SubmitResetPassword);
                }),
        )
        .child(
            button(t, "Back to sign in", ButtonVariant::Ghost)
                .key("auth-reset-back")
                .on_press(|s: &mut S| {
                    s.auth_mut().dispatch(AuthAction::Open(AuthScreen::Login));
                }),
        )
}

pub(super) fn mfa_view<S: AuthHost>(
    state: &S,
    t: &ChatTokens,
    methods: &[MfaMethod],
    expires_at_ms: i64,
    email: &str,
    selected: MfaMethod,
) -> El {
    let auth = state.auth();
    let ui = auth.ui();
    let mut choices = row().key("auth-mfa-methods").gap(scale::SPACE_2).w_full();
    for method in methods {
        let method = *method;
        if method == MfaMethod::Unspecified {
            continue;
        }
        choices = choices.child(
            button(
                t,
                method.label(),
                if method == selected {
                    ButtonVariant::Primary
                } else {
                    ButtonVariant::Secondary
                },
            )
            .key(format!("auth-mfa-method-{}", method.label()))
            .on_press(move |s: &mut S| {
                s.auth_mut().dispatch(AuthAction::SetMfaMethod(method));
            }),
        );
    }
    let recovery = selected == MfaMethod::RecoveryCode;
    let mut body = col()
        .key("auth-mfa")
        .w_full()
        .gap(14.0)
        .child(auth_title(t, "Two-step verification"))
        .child(caption(
            t,
            if email.is_empty() {
                "Enter a code from one of your saved methods to finish signing in.".into()
            } else {
                format!("Finish signing in as {email} with one of your saved methods.")
            },
        ))
        .child(alerts::<S>(state, t))
        .child(choices);
    if expires_at_ms > 0 {
        let remaining = (expires_at_ms - now_ms()).max(0) as u64;
        body = body.child(caption(
            t,
            format!(
                "This prompt expires in about {}.",
                format_countdown(remaining, MFA_CHALLENGE_TTL_MS as u64)
            ),
        ));
    }
    body.child(field_el::<S>(
        t,
        ui.edit(AuthField::Code),
        if recovery {
            "Recovery code"
        } else {
            "Authenticator code"
        },
        AuthField::Code,
        if recovery {
            "One of your saved recovery codes"
        } else {
            "6-digit code"
        },
        AuthAction::SubmitMfa,
    ))
    .child(
        button(t, "Verify", ButtonVariant::Primary)
            .key("auth-submit-mfa")
            .w_full()
            .h(scale::TOUCH_TARGET)
            .on_press(|s: &mut S| {
                s.auth_mut().dispatch(AuthAction::SubmitMfa);
            }),
    )
    .child(
        button(t, "Cancel and sign in again", ButtonVariant::Ghost)
            .key("auth-mfa-cancel")
            .on_press(|s: &mut S| {
                s.auth_mut().dispatch(AuthAction::Open(AuthScreen::Login));
            }),
    )
}
