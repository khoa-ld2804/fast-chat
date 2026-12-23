use std::time::{Duration, Instant};

use crate::constants::*;
use crate::error::{AuthError, AuthErrorReason};
use crate::model::*;
use crate::oidc::*;
use crate::validation::*;

use super::action::WithProvider;
use super::command::*;
use super::core::{AuthController, PendingOidcFlow};

impl AuthController {
    pub(super) fn step_up(&mut self, proof: StepUpProof) -> bool {
        if !self.require_authenticated() || self.ui.pending {
            return false;
        }
        match &proof {
            StepUpProof::Password { password } if password.is_empty() => {
                return self.reject(AuthErrorReason::InvalidPassword, None);
            }
            StepUpProof::Totp { code } if !is_totp_code_format(code) => {
                return self.reject(AuthErrorReason::InvalidCode, None);
            }
            StepUpProof::RecoveryCode { code } if code.trim().is_empty() => {
                return self.reject(AuthErrorReason::InvalidCode, None);
            }
            _ => {}
        }
        self.begin_command(ReplyKind::StepUp, Command::StepUp { proof })
    }

    pub(super) fn begin_passkey_assertion(&mut self, purpose: PasskeyPurpose) -> bool {
        if purpose == PasskeyPurpose::StepUp && !self.require_authenticated() {
            return false;
        }
        if self.webauthn.is_none() {
            return self.reject(AuthErrorReason::PasskeyUnsupported, None);
        }
        self.ui.passkey_purpose = purpose;
        self.begin_command(
            ReplyKind::BeginPasskeyAssertion,
            Command::BeginPasskeyAssertion {
                purpose,
                device_id: self.device_id.clone(),
                device_name: self.device_name.clone(),
            },
        )
    }

    pub(super) fn finish_passkey_assertion(&mut self, credential_json: String) -> bool {
        let Some(ceremony) = self.ui.passkey_assertion.clone() else {
            return self.reject(AuthErrorReason::InvalidCeremony, None);
        };
        let credential_json = if credential_json.trim().is_empty() {
            self.ui.credential_json.text.trim().to_owned()
        } else {
            credential_json
        };
        if credential_json.is_empty() {
            return self.reject(
                AuthErrorReason::InvalidRequest,
                Some(AuthField::CredentialJson),
            );
        }
        self.begin_command(
            ReplyKind::FinishPasskeyAssertion,
            Command::FinishPasskeyAssertion {
                ceremony_id: ceremony.ceremony_id,
                credential_json,
            },
        )
    }

    pub(super) fn begin_passkey_registration(&mut self, name: String) -> bool {
        if !self.require_authenticated() || self.ui.pending {
            return false;
        }
        if self.webauthn.is_none() {
            return self.reject(AuthErrorReason::PasskeyUnsupported, None);
        }
        let raw = if name.trim().is_empty() {
            if self.ui.passkey_name.text.trim().is_empty() {
                "Passkey".to_owned()
            } else {
                self.ui.passkey_name.text.clone()
            }
        } else {
            name
        };
        let name = match validate_passkey_name(&raw) {
            Ok(v) => v,
            Err(reason) => return self.reject(reason, Some(AuthField::PasskeyName)),
        };
        self.ui.passkey_name.replace_text(name.clone());
        self.begin_command(
            ReplyKind::BeginPasskeyRegistration,
            Command::BeginPasskeyRegistration { name },
        )
    }

    pub(super) fn finish_passkey_registration(&mut self, credential_json: String) -> bool {
        let Some(ceremony) = self.ui.passkey_registration.clone() else {
            return self.reject(AuthErrorReason::InvalidCeremony, None);
        };
        let credential_json = if credential_json.trim().is_empty() {
            self.ui.credential_json.text.trim().to_owned()
        } else {
            credential_json
        };
        if credential_json.is_empty() {
            return self.reject(
                AuthErrorReason::InvalidRequest,
                Some(AuthField::CredentialJson),
            );
        }
        let name = self.ui.passkey_name.text.trim().to_owned();
        let name = if name.is_empty() {
            "Passkey".to_owned()
        } else {
            match validate_passkey_name(&name) {
                Ok(v) => v,
                Err(reason) => return self.reject(reason, Some(AuthField::PasskeyName)),
            }
        };
        self.begin_command(
            ReplyKind::FinishPasskeyRegistration,
            Command::FinishPasskeyRegistration {
                ceremony_id: ceremony.ceremony_id,
                credential_json,
                name,
            },
        )
    }

    pub(super) fn delete_passkey(&mut self, passkey_id: String) -> bool {
        if !self.require_authenticated() || self.ui.pending {
            return false;
        }
        if passkey_id.trim().is_empty() {
            return self.reject(AuthErrorReason::InvalidRequest, None);
        }
        self.begin_command(
            ReplyKind::DeletePasskey,
            Command::DeletePasskey { passkey_id },
        )
    }

    pub(super) fn begin_oidc_login(&mut self, provider_id: String) -> bool {
        if self.ui.pending {
            return false;
        }
        if let Err(err) = validate_provider_id(&provider_id) {
            self.ui.error = Some(err.with_provider(provider_id));
            return false;
        }
        // Drop any previous waiting flow/listener.
        self.oidc_flow = None;
        let loopback = match CallbackListener::bind_default() {
            Ok(l) => l,
            Err(err) => {
                self.ui.error = Some(err);
                return false;
            }
        };
        let start = match oidc_login_start_url(&self.core_url, &provider_id, &loopback.redirect_uri)
        {
            Ok(url) => url,
            Err(err) => {
                self.ui.error = Some(err.with_provider(provider_id));
                return false;
            }
        };
        if let Err(err) = validate_start_url_str(&start) {
            self.ui.error = Some(err.with_provider(provider_id));
            return false;
        }
        if let Err(err) = self.browser.open_url(&start) {
            self.ui.error = Some(
                AuthError::new(AuthErrorReason::OidcFailed)
                    .with_message(err.to_string())
                    .with_provider(provider_id),
            );
            return false;
        }
        self.oidc_flow = Some(PendingOidcFlow {
            listener: loopback,
            link: false,
            deadline: Instant::now() + Duration::from_millis(OIDC_CALLBACK_TIMEOUT_MS),
        });
        self.ui.oidc_pending_provider = Some(provider_id);
        self.ui.notice = Some("Finish signing in with single sign-on in your browser.".into());
        self.ui.error = None;
        true
    }

    pub(super) fn oidc_callback(&mut self, target: String) -> bool {
        if let Err(err) = validate_deep_link_callback(&target) {
            self.ui.error = Some(err);
            return false;
        }
        let cb = match parse_oidc_callback(&target) {
            Ok(cb) => cb,
            Err(err) => {
                self.ui.error = Some(err);
                return false;
            }
        };
        // HTTPS app callbacks must stay on the configured app origin.
        if target.starts_with("https://") {
            if let Some(origin) = self.web_callback_origin.as_deref() {
                if let Err(err) = validate_callback_origin(&target, origin) {
                    self.ui.error = Some(err);
                    return false;
                }
            }
        }
        let Some(flow) = self.oidc_flow.as_ref() else {
            self.ui.error = Some(AuthError::new(AuthErrorReason::InvalidGrant));
            return false;
        };
        if target.starts_with("http://") && cb.state.as_deref() != Some(flow.listener.state_nonce())
        {
            self.ui.error = Some(AuthError::new(AuthErrorReason::InvalidGrant));
            return false;
        }
        let link = flow.link;
        self.oidc_flow = None;
        self.ui.oidc_pending_provider = None;
        self.handle_oidc_callback(cb, link)
    }

    pub(super) fn handle_oidc_callback(&mut self, cb: crate::oidc::OidcCallback, expect_link: bool) -> bool {
        if let Some(_error) = cb.error {
            self.ui.error = Some(AuthError::new(AuthErrorReason::OidcFailed));
            return false;
        }
        if expect_link {
            if !cb.linked {
                self.ui.error = Some(AuthError::new(AuthErrorReason::OidcFailed));
                return false;
            }
            self.ui.notice = Some("Single sign-on connected.".into());
            return self.refresh_security();
        }
        if cb.linked {
            self.ui.error = Some(AuthError::new(AuthErrorReason::InvalidGrant));
            return false;
        }
        let Some(code) = cb.code else {
            self.ui.error = Some(AuthError::new(AuthErrorReason::InvalidGrant));
            return false;
        };
        self.begin_command(
            ReplyKind::ExchangeAuthCode,
            Command::ExchangeAuthCode {
                code,
                device_id: self.device_id.clone(),
                device_name: self.device_name.clone(),
            },
        )
    }

    pub(super) fn begin_oidc_link(&mut self, provider_id: String) -> bool {
        if !self.require_authenticated() || self.ui.pending {
            return false;
        }
        if let Err(err) = validate_provider_id(&provider_id) {
            self.ui.error = Some(err.with_provider(provider_id));
            return false;
        }
        self.oidc_flow = None;
        let loopback = match CallbackListener::bind_default() {
            Ok(l) => l,
            Err(err) => {
                self.ui.error = Some(err.with_provider(provider_id));
                return false;
            }
        };
        self.ui.oidc_pending_provider = Some(provider_id.clone());
        self.begin_command(
            ReplyKind::BeginOidcLink,
            Command::BeginOidcLink {
                loopback,
                provider_id,
            },
        )
    }

    pub(super) fn unlink_oidc(&mut self, provider_id: String) -> bool {
        if !self.require_authenticated() || self.ui.pending {
            return false;
        }
        if let Err(err) = validate_provider_id(&provider_id) {
            self.ui.error = Some(err.with_provider(provider_id));
            return false;
        }
        self.begin_command(ReplyKind::UnlinkOidc, Command::UnlinkOidc { provider_id })
    }

    pub(super) fn refresh_security(&mut self) -> bool {
        if !self.require_authenticated() {
            return false;
        }
        if self.is_busy() {
            return false;
        }
        self.state.pending = true;
        self.ui.pending = true;
        self.ui.error = None;
        self.submit(Command::LoadSecurity);
        true
    }

    pub(super) fn revoke_session(&mut self, session_id: String) -> bool {
        if !self.require_authenticated() || self.ui.pending {
            return false;
        }
        if session_id.trim().is_empty() {
            return self.reject(AuthErrorReason::InvalidRequest, None);
        }
        self.begin_command(
            ReplyKind::RevokeSession,
            Command::RevokeSession { session_id },
        )
    }

    pub(super) fn confirm_totp(&mut self, ceremony_id: String, code: String) -> bool {
        if !self.require_authenticated() || self.ui.pending {
            return false;
        }
        let ceremony_id = if ceremony_id.trim().is_empty() {
            match self.ui.totp_enrollment.as_ref() {
                Some(e) => e.ceremony_id.clone(),
                None => return self.reject(AuthErrorReason::CeremonyExpired, None),
            }
        } else {
            ceremony_id
        };
        let code_source = if code.trim().is_empty() {
            self.ui.code.text.clone()
        } else {
            code
        };
        if !is_totp_code_format(&code_source) {
            return self.reject(AuthErrorReason::InvalidCode, Some(AuthField::Code));
        }
        self.begin_command(
            ReplyKind::ConfirmTotpEnrollment,
            Command::ConfirmTotpEnrollment {
                ceremony_id,
                code: digits_only(&code_source, TOTP_DIGITS),
            },
        )
    }

    pub(super) fn disable_totp(&mut self, method: MfaMethod, code: String) -> bool {
        if !self.require_authenticated() || self.ui.pending {
            return false;
        }
        let method = if method == MfaMethod::Unspecified {
            self.ui.mfa_method
        } else {
            method
        };
        let method = if matches!(method, MfaMethod::Totp | MfaMethod::RecoveryCode) {
            method
        } else {
            MfaMethod::Totp
        };
        let raw = if code.trim().is_empty() {
            self.ui.code.text.clone()
        } else {
            code
        };
        let code = match method {
            MfaMethod::Totp => {
                if !is_totp_code_format(&raw) {
                    return self.reject(AuthErrorReason::InvalidCode, Some(AuthField::Code));
                }
                digits_only(&raw, TOTP_DIGITS)
            }
            _ => {
                let v = raw.trim().to_owned();
                if v.is_empty() {
                    return self.reject(AuthErrorReason::InvalidCode, Some(AuthField::Code));
                }
                v
            }
        };
        self.begin_command(
            ReplyKind::DisableTotp,
            Command::DisableTotp { method, code },
        )
    }

    pub(super) fn regenerate_recovery(&mut self, method: MfaMethod, code: String) -> bool {
        if !self.require_authenticated() || self.ui.pending {
            return false;
        }
        let method = if matches!(method, MfaMethod::Totp | MfaMethod::RecoveryCode) {
            method
        } else if matches!(
            self.ui.mfa_method,
            MfaMethod::Totp | MfaMethod::RecoveryCode
        ) {
            self.ui.mfa_method
        } else {
            MfaMethod::Totp
        };
        let raw = if code.trim().is_empty() {
            self.ui.code.text.clone()
        } else {
            code
        };
        let code = match method {
            MfaMethod::Totp => {
                if !is_totp_code_format(&raw) {
                    return self.reject(AuthErrorReason::InvalidCode, Some(AuthField::Code));
                }
                digits_only(&raw, TOTP_DIGITS)
            }
            _ => {
                let v = raw.trim().to_owned();
                if v.is_empty() {
                    return self.reject(AuthErrorReason::InvalidCode, Some(AuthField::Code));
                }
                v
            }
        };
        self.begin_command(
            ReplyKind::RegenerateRecoveryCodes,
            Command::RegenerateRecoveryCodes { method, code },
        )
    }
}
