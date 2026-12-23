use chat_ui::kit::ButtonVariant;
use chat_ui::theme::{ChatTokens, scale};
use rune::{El, col, row, text};

use crate::constants::*;
use crate::controller::{AuthAction, AuthUiState};
use crate::model::{MfaMethod, PasskeyPurpose};
use crate::validation::AuthField;

use super::common::{badge, button, caption, danger_button, field_el, strength_meter};
use super::format::{format_age, format_countdown};
use super::security::section;
use super::types::{AuthHost, RecoveryCodeSource};

pub(super) fn password_section<S: AuthHost>(t: &ChatTokens, ui: &AuthUiState) -> El {

    let has_password = true;
    let mut password = section(t, "password", "Password");
    password = password
        .child(caption(
            t,
            if has_password {
                "Confirm your current password to set a new one. Changing it signs out other devices."
            } else {
                "This account signs in without a password. Set one here; leave the current password empty."
            },
        ))
        .child(field_el::<S>(
            t,
            ui.edit(AuthField::CurrentPassword),
            if has_password {
                "Current password"
            } else {
                "Current password (not set)"
            },
            AuthField::CurrentPassword,
            "Your current password",
            AuthAction::SubmitChangePassword,
        ))
        .child(field_el::<S>(
            t,
            ui.edit(AuthField::NewPassword),
            "New password",
            AuthField::NewPassword,
            "At least 12 characters",
            AuthAction::SubmitChangePassword,
        ))
        .child(strength_meter(t, &ui.new_password.text))
        .child(field_el::<S>(
            t,
            ui.edit(AuthField::PasswordConfirm),
            "Confirm new password",
            AuthField::PasswordConfirm,
            "Repeat your new password",
            AuthAction::SubmitChangePassword,
        ))
        .child(
            button(t, "Update password", ButtonVariant::Primary)
                .key("auth-change-password")
                .on_press(|s: &mut S| {
                    s.auth_mut().dispatch(AuthAction::SubmitChangePassword);
                }),
        );
    password
}

pub(super) fn mfa_section<S: AuthHost>(state: &S, t: &ChatTokens, now: i64) -> El {
    let auth = state.auth();
    let st = auth.state();
    let ui = auth.ui();
    let mfa = st.mfa_status();
    let mut mfa_section = section(t, "mfa", "Authenticator app & recovery codes").child(
        row()
            .gap(scale::SPACE_2)
            .items_center()
            .child(badge(
                t,
                if mfa.totp_enabled {
                    "Authenticator on"
                } else {
                    "Authenticator off"
                },
                mfa.totp_enabled,
            ))
            .child(caption(
                t,
                format!(
                    "{} recovery code{} left",
                    mfa.recovery_codes_remaining,
                    if mfa.recovery_codes_remaining == 1 {
                        ""
                    } else {
                        "s"
                    }
                ),
            )),
    );
    if let Some(enrollment) = &ui.totp_enrollment {
        mfa_section = mfa_section
            .child(
                col()
                    .key("auth-totp-enroll")
                    .w_full()
                    .gap(scale::SPACE_2)
                    .padding(scale::SPACE_3)
                    .radius(scale::RADIUS_MD)
                    .fill(t.surface_inset)
                    .border(1.0, t.border_subtle)
                    .child(
                        text("Set up your authenticator")
                            .font(t.label())
                            .color(t.text_primary),
                    )
                    .child(caption(
                        t,
                        "Add this key to your authenticator app (or open the otpauth link), then enter the 6-digit code.",
                    ))
                    .child(
                        text(format!("Manual key: {}", enrollment.secret_base32))
                            .font(t.body().mono())
                            .color(t.accent_text)
                            .wrap(),
                    )
                    .child(
                        text(&enrollment.otpauth_uri)
                            .font(t.label().mono())
                            .color(t.text_secondary)
                            .wrap(),
                    )
                    .child(caption(
                        t,
                        if enrollment.expires_at_ms > 0 {
                            format!(
                                "Expires in about {}.",
                                format_countdown(
                                    (enrollment.expires_at_ms - now).max(0) as u64,
                                    TOTP_ENROLLMENT_TTL_MS as u64
                                )
                            )
                        } else {
                            "This setup prompt is short-lived.".into()
                        },
                    )),
            )
            .child(field_el::<S>(
                t,
                ui.edit(AuthField::Code),
                "Authenticator code",
                AuthField::Code,
                "6-digit code",
                AuthAction::ConfirmTotpEnrollment {
                    ceremony_id: String::new(),
                    code: String::new(),
                },
            ))
            .child(
                row()
                    .gap(scale::SPACE_2)
                    .child(
                        button(t, "Confirm authenticator", ButtonVariant::Primary)
                            .key("auth-confirm-totp")
                            .on_press(|s: &mut S| {
                                s.auth_mut().dispatch(AuthAction::ConfirmTotpEnrollment {
                                    ceremony_id: String::new(),
                                    code: String::new(),
                                });
                            }),
                    )
                    .child(
                        button(t, "Cancel setup", ButtonVariant::Ghost)
                            .key("auth-cancel-totp")
                            .on_press(|s: &mut S| {
                                s.auth_mut().dispatch(AuthAction::CancelCeremony);
                            }),
                    ),
            );
    } else if mfa.totp_enabled {
        let mut method_row = row().key("auth-security-mfa-methods").gap(scale::SPACE_2);
        for method in [MfaMethod::Totp, MfaMethod::RecoveryCode] {
            method_row = method_row.child(
                button(
                    t,
                    method.label(),
                    if ui.mfa_method == method {
                        ButtonVariant::Primary
                    } else {
                        ButtonVariant::Secondary
                    },
                )
                .key(format!("auth-security-mfa-method-{}", method.label()))
                .on_press(move |s: &mut S| {
                    s.auth_mut().dispatch(AuthAction::SetMfaMethod(method));
                }),
            );
        }
        let recovery = ui.mfa_method == MfaMethod::RecoveryCode;
        let mfa_method = ui.mfa_method;
        mfa_section = mfa_section
            .child(caption(
                t,
                "Turning off the authenticator or issuing new recovery codes needs a fresh code.",
            ))
            .child(method_row)
            .child(field_el::<S>(
                t,
                ui.edit(AuthField::Code),
                if recovery {
                    "Recovery code"
                } else {
                    "Authenticator code"
                },
                AuthField::Code,
                if recovery {
                    "A saved recovery code"
                } else {
                    "6-digit code"
                },
                AuthAction::DisableTotp {
                    method: ui.mfa_method,
                    code: String::new(),
                },
            ))
            .child(
                row()
                    .gap(scale::SPACE_2)
                    .child(
                        danger_button(t, "Turn off authenticator")
                            .key("auth-disable-totp")
                            .on_press(move |s: &mut S| {
                                s.auth_mut().dispatch(AuthAction::DisableTotp {
                                    method: mfa_method,
                                    code: String::new(),
                                });
                            }),
                    )
                    .child(
                        button(t, "New recovery codes", ButtonVariant::Secondary)
                            .key("auth-regen-recovery")
                            .on_press(move |s: &mut S| {
                                s.auth_mut().dispatch(AuthAction::RegenerateRecoveryCodes {
                                    method: mfa_method,
                                    code: String::new(),
                                });
                            }),
                    ),
            );
    } else {
        mfa_section = mfa_section.child(
            button(t, "Set up authenticator app", ButtonVariant::Primary)
                .key("auth-begin-totp")
                .on_press(|s: &mut S| {
                    s.auth_mut().dispatch(AuthAction::BeginTotpEnrollment);
                }),
        );
    }
    if !ui.recovery_codes.is_empty() {
        let title = match ui.recovery_source {
            RecoveryCodeSource::Enroll => "Save your recovery codes",
            RecoveryCodeSource::Regenerate => "Your new recovery codes",
        };
        let mut codes = col()
            .key("auth-recovery-codes")
            .w_full()
            .gap(4.0)
            .padding(scale::SPACE_3)
            .radius(scale::RADIUS_MD)
            .fill(t.surface_inset)
            .border(1.0, t.accent_border)
            .child(text(title).font(t.heading()).color(t.accent_text))
            .child(caption(
                t,
                "These replace any old codes and are shown once. Store them somewhere safe.",
            ));
        for code in &ui.recovery_codes {
            codes = codes.child(text(code).font(t.body().mono()).color(t.text_primary));
        }
        codes = codes.child(
            button(t, "I saved these codes", ButtonVariant::Secondary)
                .key("auth-recovery-saved")
                .on_press(|s: &mut S| {
                    s.auth_mut().dispatch(AuthAction::DismissRecoveryCodes);
                }),
        );
        mfa_section = mfa_section.child(codes);
    }
    mfa_section
}

pub(super) fn passkeys_section<S: AuthHost>(state: &S, t: &ChatTokens, now: i64) -> El {
    let auth = state.auth();
    let st = auth.state();
    let ui = auth.ui();
    let mut passkeys = section(t, "passkeys", "Passkeys");
    if st.passkeys.is_empty() {
        passkeys = passkeys.child(caption(t, "No passkeys yet."));
    } else {
        for passkey in &st.passkeys {
            let id = passkey.id.clone();
            let transports = if passkey.transports.is_empty() {
                "Passkey".to_owned()
            } else {
                passkey.transports.join(", ")
            };
            passkeys = passkeys.child(
                row()
                    .key(format!("auth-passkey-{}", passkey.id))
                    .w_full()
                    .items_center()
                    .gap(scale::SPACE_2)
                    .child(
                        col()
                            .grow(1.0)
                            .min_w(0.0)
                            .gap(2.0)
                            .child(text(&passkey.name).font(t.body()).color(t.text_primary))
                            .child(caption(
                                t,
                                format!(
                                    "{} · Added {}",
                                    transports,
                                    format_age(passkey.created_at_ms, now)
                                ),
                            )),
                    )
                    .child(
                        danger_button(t, "Remove")
                            .key(format!("auth-remove-passkey-{}", passkey.id))
                            .on_press(move |s: &mut S| {
                                s.auth_mut().dispatch(AuthAction::DeletePasskey(id.clone()));
                            }),
                    ),
            );
        }
    }
    let webauthn_available = state.auth().webauthn_available();
    if ui.passkey_purpose == PasskeyPurpose::StepUp && ui.passkey_assertion.is_some() {
        passkeys = passkeys
            .child(caption(
                t,
                if webauthn_available {
                    "Approve the passkey prompt on your device to confirm it’s you."
                } else {
                    "Passkeys aren’t available in this build. Use another confirmation method."
                },
            ))
            .child(
                button(t, "Cancel", ButtonVariant::Secondary)
                    .key("auth-cancel-passkey-stepup")
                    .on_press(|s: &mut S| {
                        s.auth_mut().dispatch(AuthAction::CancelCeremony);
                    }),
            );
    } else if let Some(ceremony) = &ui.passkey_registration {
        passkeys = passkeys
            .child(caption(
                t,
                if webauthn_available {
                    "Approve the passkey prompt on your device to add it."
                } else {
                    "Passkeys aren’t available in this build."
                },
            ))
            .child(
                button(t, "Cancel", ButtonVariant::Secondary)
                    .key("auth-cancel-passkey-reg")
                    .on_press(|s: &mut S| {
                        s.auth_mut().dispatch(AuthAction::CancelCeremony);
                    }),
            );
        let _ = ceremony;
    } else {
        passkeys = passkeys
            .child(field_el::<S>(
                t,
                ui.edit(AuthField::PasskeyName),
                "Passkey name",
                AuthField::PasskeyName,
                "e.g. MacBook Touch ID",
                AuthAction::BeginPasskeyRegistration {
                    name: String::new(),
                },
            ))
            .child(
                button(
                    t,
                    if webauthn_available {
                        "Add a passkey"
                    } else {
                        "Passkeys unavailable"
                    },
                    ButtonVariant::Secondary,
                )
                .key("auth-add-passkey")
                .on_press(|s: &mut S| {
                    s.auth_mut().dispatch(AuthAction::BeginPasskeyRegistration {
                        name: String::new(),
                    });
                }),
            );
    }
    passkeys = passkeys.child(caption(
        t,
        format!("You can keep up to {MAX_PASSKEYS} passkeys on this account."),
    ));
    passkeys
}
