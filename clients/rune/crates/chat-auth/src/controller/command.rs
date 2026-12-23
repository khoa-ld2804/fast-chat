use std::sync::Arc;

use chat_core::StoredSession;

use crate::backend::AuthBackend;
use crate::error::{AuthError, AuthErrorReason};
use crate::model::*;
use crate::oidc::*;
use crate::webauthn::{WebAuthnBridge, validate_credential_json, validate_public_key_options};

/// Commands submitted to the Rune worker pool.
pub(super) enum Command {
    Register {
        email: String,
        password: String,
        handle: String,
        display_name: String,
    },
    Login {
        email: String,
        password: String,
        device_id: String,
        device_name: String,
    },
    VerifyEmail {
        token: String,
    },
    ResendVerification {
        email: String,
    },
    RequestPasswordReset {
        email: String,
    },
    ResetPassword {
        token: String,
        new_password: String,
    },
    ChangePassword {
        current_password: String,
        new_password: String,
    },
    BeginPasskeyRegistration {
        name: String,
    },
    RunPasskeyRegistration {
        ceremony_id: String,
        options_json: String,
        name: String,
    },
    FinishPasskeyRegistration {
        ceremony_id: String,
        credential_json: String,
        name: String,
    },
    RunPasskeyAssertion {
        ceremony_id: String,
        options_json: String,
    },
    BeginPasskeyAssertion {
        purpose: PasskeyPurpose,
        device_id: String,
        device_name: String,
    },
    FinishPasskeyAssertion {
        ceremony_id: String,
        credential_json: String,
    },
    DeletePasskey {
        passkey_id: String,
    },
    LoadProviders,
    BeginOidcLink {
        loopback: CallbackListener,
        provider_id: String,
    },
    UnlinkOidc {
        provider_id: String,
    },
    ExchangeAuthCode {
        code: String,
        device_id: String,
        device_name: String,
    },
    CompleteMfa {
        challenge_token: String,
        method: MfaMethod,
        code: String,
    },
    BeginTotpEnrollment,
    ConfirmTotpEnrollment {
        ceremony_id: String,
        code: String,
    },
    DisableTotp {
        method: MfaMethod,
        code: String,
    },
    RegenerateRecoveryCodes {
        method: MfaMethod,
        code: String,
    },
    StepUp {
        proof: StepUpProof,
    },
    RefreshSession {
        generation: u64,
    },
    Resume,
    LoadSecurity,
    RevokeSession {
        session_id: String,
    },
    Logout,
    LogoutToken {
        token: String,
        attempt: u8,
    },
    LogoutAll,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum ReplyKind {
    Register,
    Login,
    VerifyEmail,
    ResendVerification,
    RequestPasswordReset,
    ResetPassword,
    ChangePassword,
    BeginPasskeyRegistration,
    FinishPasskeyRegistration,
    BeginPasskeyAssertion,
    FinishPasskeyAssertion,
    DeletePasskey,
    LoadProviders,
    BeginOidcLink,
    UnlinkOidc,
    ExchangeAuthCode,
    CompleteMfa,
    BeginTotpEnrollment,
    ConfirmTotpEnrollment,
    DisableTotp,
    RegenerateRecoveryCodes,
    StepUp,
    RefreshSession,
    RestoreSession,
    Resume,
    LoadSecurity,
    RevokeSession,
    Logout,
    LogoutRetry,
    LogoutAll,
}

pub(super) enum ReplyData {
    None,
    Restored(Option<StoredSession>),
    Auth(AuthOutcome),
    Codes(Vec<String>),
    StepUp(i64),
    Refresh {
        token: String,
        expires_at_ms: i64,
    },
    Ceremony(PasskeyCeremony),
    AssertionCeremony(PasskeyAssertionCeremony),
    Assertion(PasskeyAssertionOutcome),
    Security(SecurityData),
    Resume(ResumeData),
    Providers(Vec<OidcProvider>),
    LinkStarted {
        start_url: String,
        loopback: CallbackListener,
    },
    Totp(TotpEnrollment),
}

pub(super) struct Reply {
    pub(super) kind: ReplyKind,
    pub(super) refresh_generation: Option<u64>,
    pub(super) result: Result<ReplyData, AuthError>,
}

pub(super) struct SecurityData {
    pub(super) sessions: Vec<SessionInfo>,
    pub(super) mfa: MfaStatus,
    pub(super) passkeys: Vec<PasskeyInfo>,
    pub(super) identities: Vec<IdentityInfo>,
    pub(super) providers: Vec<OidcProvider>,
}

pub(super) struct ResumeData {
    pub(super) user: AuthUser,
    pub(super) session_id: Option<String>,
    pub(super) security: SecurityData,
}

pub(super) fn load_security(backend: &Arc<dyn AuthBackend>) -> Result<SecurityData, AuthError> {
    let sessions = backend.list_sessions()?;
    let mfa = backend.get_mfa_status()?;
    let passkeys = backend.list_passkeys()?;
    let identities = backend.list_identities()?;
    let providers = backend.list_oidc_providers()?;
    Ok(SecurityData {
        sessions,
        mfa,
        passkeys,
        identities,
        providers,
    })
}

pub(super) fn execute(
    backend: &Arc<dyn AuthBackend>,
    webauthn: Option<&Arc<dyn WebAuthnBridge>>,
    command: Command,
) -> Reply {
    let mut refresh_generation = None;
    let kind = match &command {
        Command::Register { .. } => ReplyKind::Register,
        Command::Login { .. } => ReplyKind::Login,
        Command::VerifyEmail { .. } => ReplyKind::VerifyEmail,
        Command::ResendVerification { .. } => ReplyKind::ResendVerification,
        Command::RequestPasswordReset { .. } => ReplyKind::RequestPasswordReset,
        Command::ResetPassword { .. } => ReplyKind::ResetPassword,
        Command::ChangePassword { .. } => ReplyKind::ChangePassword,
        Command::BeginPasskeyRegistration { .. } => ReplyKind::BeginPasskeyRegistration,
        Command::RunPasskeyRegistration { .. } => ReplyKind::FinishPasskeyRegistration,
        Command::FinishPasskeyRegistration { .. } => ReplyKind::FinishPasskeyRegistration,
        Command::BeginPasskeyAssertion { .. } => ReplyKind::BeginPasskeyAssertion,
        Command::RunPasskeyAssertion { .. } => ReplyKind::FinishPasskeyAssertion,
        Command::FinishPasskeyAssertion { .. } => ReplyKind::FinishPasskeyAssertion,
        Command::DeletePasskey { .. } => ReplyKind::DeletePasskey,
        Command::LoadProviders => ReplyKind::LoadProviders,
        Command::BeginOidcLink { .. } => ReplyKind::BeginOidcLink,
        Command::UnlinkOidc { .. } => ReplyKind::UnlinkOidc,
        Command::ExchangeAuthCode { .. } => ReplyKind::ExchangeAuthCode,
        Command::CompleteMfa { .. } => ReplyKind::CompleteMfa,
        Command::BeginTotpEnrollment => ReplyKind::BeginTotpEnrollment,
        Command::ConfirmTotpEnrollment { .. } => ReplyKind::ConfirmTotpEnrollment,
        Command::DisableTotp { .. } => ReplyKind::DisableTotp,
        Command::RegenerateRecoveryCodes { .. } => ReplyKind::RegenerateRecoveryCodes,
        Command::StepUp { .. } => ReplyKind::StepUp,
        Command::RefreshSession { generation } => {
            refresh_generation = Some(*generation);
            ReplyKind::RefreshSession
        }
        Command::Resume => ReplyKind::Resume,
        Command::LoadSecurity => ReplyKind::LoadSecurity,
        Command::RevokeSession { .. } => ReplyKind::RevokeSession,
        Command::Logout => ReplyKind::Logout,
        Command::LogoutToken { .. } => ReplyKind::LogoutRetry,
        Command::LogoutAll => ReplyKind::LogoutAll,
    };
    let result = match command {
        Command::Register {
            email,
            password,
            handle,
            display_name,
        } => backend
            .register_email(&email, &password, &handle, &display_name)
            .map(|_| ReplyData::None),
        Command::Login {
            email,
            password,
            device_id,
            device_name,
        } => backend
            .login_email(&email, &password, &device_id, &device_name)
            .map(ReplyData::Auth),
        Command::VerifyEmail { token } => backend.verify_email(&token).map(|_| ReplyData::None),
        Command::ResendVerification { email } => backend
            .resend_verification_email(&email)
            .map(|_| ReplyData::None),
        Command::RequestPasswordReset { email } => backend
            .request_password_reset(&email)
            .map(|_| ReplyData::None),
        Command::ResetPassword {
            token,
            new_password,
        } => backend
            .reset_password(&token, &new_password)
            .map(|_| ReplyData::None),
        Command::ChangePassword {
            current_password,
            new_password,
        } => backend
            .change_password(&current_password, &new_password)
            .map(|_| ReplyData::None),
        Command::BeginPasskeyRegistration { name } => backend
            .begin_passkey_registration(&name)
            .map(ReplyData::Ceremony),
        Command::RunPasskeyRegistration {
            ceremony_id,
            options_json,
            name,
        } => (|| {
            let bridge =
                webauthn.ok_or_else(|| AuthError::new(AuthErrorReason::PasskeyUnsupported))?;
            validate_public_key_options(&options_json)?;
            let credential_json = bridge.perform_ceremony(&ceremony_id, &options_json)?;
            validate_credential_json(&credential_json, true)?;
            backend
                .finish_passkey_registration(&ceremony_id, &credential_json, &name)
                .map(|_| ReplyData::None)
        })(),
        Command::FinishPasskeyRegistration {
            ceremony_id,
            credential_json,
            name,
        } => (|| {
            validate_credential_json(&credential_json, true)?;
            backend
                .finish_passkey_registration(&ceremony_id, &credential_json, &name)
                .map(|_| ReplyData::None)
        })(),
        Command::BeginPasskeyAssertion {
            purpose,
            device_id,
            device_name,
        } => backend
            .begin_passkey_assertion(purpose, &device_id, &device_name)
            .map(ReplyData::AssertionCeremony),
        Command::RunPasskeyAssertion {
            ceremony_id,
            options_json,
        } => (|| {
            let bridge =
                webauthn.ok_or_else(|| AuthError::new(AuthErrorReason::PasskeyUnsupported))?;
            validate_public_key_options(&options_json)?;
            let credential_json = bridge.perform_ceremony(&ceremony_id, &options_json)?;
            validate_credential_json(&credential_json, false)?;
            backend
                .finish_passkey_assertion(&ceremony_id, &credential_json)
                .map(ReplyData::Assertion)
        })(),
        Command::FinishPasskeyAssertion {
            ceremony_id,
            credential_json,
        } => (|| {
            validate_credential_json(&credential_json, false)?;
            backend
                .finish_passkey_assertion(&ceremony_id, &credential_json)
                .map(ReplyData::Assertion)
        })(),
        Command::DeletePasskey { passkey_id } => {
            backend.delete_passkey(&passkey_id).map(|_| ReplyData::None)
        }
        Command::LoadProviders => backend.list_oidc_providers().map(ReplyData::Providers),
        Command::BeginOidcLink {
            loopback,
            provider_id,
        } => backend.begin_oidc_link(&provider_id).and_then(|start_url| {
            let url = with_link_redirect(&start_url, &loopback.redirect_uri)?;
            Ok(ReplyData::LinkStarted {
                start_url: url,
                loopback,
            })
        }),
        Command::UnlinkOidc { provider_id } => backend
            .unlink_oidc_identity(&provider_id)
            .map(|_| ReplyData::None),
        Command::ExchangeAuthCode {
            code,
            device_id,
            device_name,
        } => backend
            .exchange_auth_code(&code, &device_id, &device_name)
            .map(ReplyData::Auth),
        Command::CompleteMfa {
            challenge_token,
            method,
            code,
        } => backend
            .complete_mfa(&challenge_token, method, &code)
            .map(ReplyData::Auth),
        Command::BeginTotpEnrollment => backend.begin_totp_enrollment().map(ReplyData::Totp),
        Command::ConfirmTotpEnrollment { ceremony_id, code } => backend
            .confirm_totp_enrollment(&ceremony_id, &code)
            .map(ReplyData::Codes),
        Command::DisableTotp { method, code } => {
            backend.disable_totp(method, &code).map(|_| ReplyData::None)
        }
        Command::RegenerateRecoveryCodes { method, code } => backend
            .regenerate_recovery_codes(method, &code)
            .map(ReplyData::Codes),
        Command::StepUp { proof } => backend.step_up(&proof).map(ReplyData::StepUp),
        Command::RefreshSession { .. } => {
            backend
                .refresh_session()
                .map(|(token, expires_at_ms)| ReplyData::Refresh {
                    token,
                    expires_at_ms,
                })
        }
        Command::Resume => (|| {
            let user = backend.get_me()?;
            let security = load_security(backend)?;
            let session_id = security
                .sessions
                .iter()
                .find(|s| s.current)
                .map(|s| s.id.clone());
            Ok(ReplyData::Resume(ResumeData {
                user,
                session_id,
                security,
            }))
        })(),
        Command::LoadSecurity => load_security(backend).map(ReplyData::Security),
        Command::RevokeSession { session_id } => {
            backend.revoke_session(&session_id).map(|_| ReplyData::None)
        }
        Command::Logout => backend.logout().map(|_| ReplyData::None),
        Command::LogoutToken { token, attempt } => {
            let _ = attempt;
            backend.logout_token(&token).map(|_| ReplyData::None)
        }
        Command::LogoutAll => backend.logout_all().map(|_| ReplyData::None),
    };
    Reply {
        kind,
        refresh_generation,
        result,
    }
}

