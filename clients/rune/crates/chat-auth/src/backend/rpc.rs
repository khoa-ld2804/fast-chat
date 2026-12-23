use std::sync::Arc;
use std::time::Duration;

use chat_core::ChatRpc;
use chat_proto::v1 as pb;

use crate::error::{AuthError, AuthErrorReason, map_status};
use crate::model::*;

use super::contract::AuthBackend;

/// Real backend: tonic gRPC clients over one shared h2c channel.
///
/// Each synchronous call runs on a private Tokio multi-thread runtime, so it
/// is safe from Rune's worker pool / UI callbacks. Never construct inside an
/// async runtime context that cannot block (use `connect_lazy` at boot).
#[derive(Clone)]
pub struct RpcAuthBackend {
    rpc: ChatRpc,
    runtime: Arc<tokio::runtime::Runtime>,
}

impl RpcAuthBackend {
    pub fn new(rpc: ChatRpc) -> Result<Self, AuthError> {
        let runtime = tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .thread_name("chat-auth-rpc")
            .enable_all()
            .build()
            .map_err(|e| {
                AuthError::new(AuthErrorReason::Internal).with_message(format!("runtime: {e}"))
            })?;
        Ok(Self {
            rpc,
            runtime: Arc::new(runtime),
        })
    }

    pub fn from_config(config: &chat_core::AppConfig) -> Result<Self, AuthError> {
        let rpc = ChatRpc::connect_lazy(config).map_err(|e| {
            AuthError::new(AuthErrorReason::Unavailable).with_message(e.to_string())
        })?;
        Self::new(rpc)
    }

    pub fn rpc(&self) -> &ChatRpc {
        &self.rpc
    }

    /// Credential/auth-mutating calls use the contract's 5 s class deadline.
    fn block<F, T>(&self, fut: F) -> Result<T, AuthError>
    where
        F: std::future::Future<Output = Result<T, tonic::Status>>,
    {
        self.block_with(Duration::from_secs(5), fut)
    }

    /// Session/read calls use a 10 s deadline instead of the transport's
    /// global 20 s default.
    fn block_session<F, T>(&self, fut: F) -> Result<T, AuthError>
    where
        F: std::future::Future<Output = Result<T, tonic::Status>>,
    {
        self.block_with(Duration::from_secs(10), fut)
    }

    fn block_with<F, T>(&self, timeout: Duration, fut: F) -> Result<T, AuthError>
    where
        F: std::future::Future<Output = Result<T, tonic::Status>>,
    {
        self.runtime.block_on(async move {
            match tokio::time::timeout(timeout, fut).await {
                Ok(result) => result.map_err(map_status),
                Err(_) => Err(AuthError::new(AuthErrorReason::Unavailable)
                    .with_message("auth RPC deadline exceeded")),
            }
        })
    }

    fn session_outcome(result: pb::AuthResult, email: &str) -> Result<AuthOutcome, AuthError> {
        AuthOutcome::from_proto(result, email)
    }
}

impl AuthBackend for RpcAuthBackend {
    fn set_token(&self, token: Option<String>) {
        self.rpc.set_token(token);
    }

    fn register_email(
        &self,
        email: &str,
        password: &str,
        handle: &str,
        display_name: &str,
    ) -> Result<(), AuthError> {
        let mut client = self.rpc.auth();
        let request = pb::RegisterEmailRequest {
            email: email.to_owned(),
            password: password.to_owned(),
            handle: handle.to_owned(),
            display_name: display_name.to_owned(),
        };
        self.block(async move { client.register_email(request).await.map(|_| ()) })
    }

    fn login_email(
        &self,
        email: &str,
        password: &str,
        device_id: &str,
        device_name: &str,
    ) -> Result<AuthOutcome, AuthError> {
        let mut client = self.rpc.auth();
        let request = pb::LoginEmailRequest {
            email: email.to_owned(),
            password: password.to_owned(),
            device_id: device_id.to_owned(),
            device_name: device_name.to_owned(),
        };
        let result =
            self.block(async move { client.login_email(request).await.map(|r| r.into_inner()) })?;
        Self::session_outcome(result, email)
    }

    fn verify_email(&self, token: &str) -> Result<(), AuthError> {
        let mut client = self.rpc.auth();
        let request = pb::VerifyEmailRequest {
            token: token.to_owned(),
        };
        self.block(async move { client.verify_email(request).await.map(|_| ()) })
    }

    fn resend_verification_email(&self, email: &str) -> Result<(), AuthError> {
        let mut client = self.rpc.auth();
        let request = pb::ResendVerificationEmailRequest {
            email: email.to_owned(),
        };
        self.block(async move { client.resend_verification_email(request).await.map(|_| ()) })
    }

    fn request_password_reset(&self, email: &str) -> Result<(), AuthError> {
        let mut client = self.rpc.auth();
        let request = pb::RequestPasswordResetRequest {
            email: email.to_owned(),
        };
        self.block(async move { client.request_password_reset(request).await.map(|_| ()) })
    }

    fn reset_password(&self, token: &str, new_password: &str) -> Result<(), AuthError> {
        let mut client = self.rpc.auth();
        let request = pb::ResetPasswordRequest {
            token: token.to_owned(),
            new_password: new_password.to_owned(),
        };
        self.block(async move { client.reset_password(request).await.map(|_| ()) })
    }

    fn change_password(&self, current_password: &str, new_password: &str) -> Result<(), AuthError> {
        let mut client = self.rpc.auth();
        let request = pb::ChangePasswordRequest {
            current_password: current_password.to_owned(),
            new_password: new_password.to_owned(),
        };
        self.block(async move { client.change_password(request).await.map(|_| ()) })
    }

    fn begin_passkey_registration(&self, name: &str) -> Result<PasskeyCeremony, AuthError> {
        let mut client = self.rpc.auth();
        let request = pb::BeginPasskeyRegistrationRequest {
            name: name.to_owned(),
        };
        let res = self.block(async move {
            client
                .begin_passkey_registration(request)
                .await
                .map(|r| r.into_inner())
        })?;
        Ok(PasskeyCeremony {
            ceremony_id: res.ceremony_id,
            public_key_options_json: res.public_key_options_json,
            expires_at_ms: timestamp_ms(res.expires_at.as_ref()),
        })
    }

    fn finish_passkey_registration(
        &self,
        ceremony_id: &str,
        credential_json: &str,
        name: &str,
    ) -> Result<PasskeyInfo, AuthError> {
        let mut client = self.rpc.auth();
        let request = pb::FinishPasskeyRegistrationRequest {
            ceremony_id: ceremony_id.to_owned(),
            credential_json: credential_json.to_owned(),
            name: name.to_owned(),
        };
        let info = self.block(async move {
            client
                .finish_passkey_registration(request)
                .await
                .map(|r| r.into_inner())
        })?;
        Ok(PasskeyInfo::from(info))
    }

    fn begin_passkey_assertion(
        &self,
        purpose: PasskeyPurpose,
        device_id: &str,
        device_name: &str,
    ) -> Result<PasskeyAssertionCeremony, AuthError> {
        let mut client = self.rpc.auth();
        let request = pb::BeginPasskeyAssertionRequest {
            purpose: purpose.as_proto(),
            device_id: device_id.to_owned(),
            device_name: device_name.to_owned(),
        };
        let res = self.block(async move {
            client
                .begin_passkey_assertion(request)
                .await
                .map(|r| r.into_inner())
        })?;
        Ok(PasskeyAssertionCeremony {
            ceremony_id: res.ceremony_id,
            public_key_options_json: res.public_key_options_json,
            expires_at_ms: timestamp_ms(res.expires_at.as_ref()),
        })
    }

    fn finish_passkey_assertion(
        &self,
        ceremony_id: &str,
        credential_json: &str,
    ) -> Result<PasskeyAssertionOutcome, AuthError> {
        let mut client = self.rpc.auth();
        let request = pb::FinishPasskeyAssertionRequest {
            ceremony_id: ceremony_id.to_owned(),
            credential_json: credential_json.to_owned(),
        };
        let res = self.block(async move {
            client
                .finish_passkey_assertion(request)
                .await
                .map(|r| r.into_inner())
        })?;
        match res.outcome {
            Some(pb::passkey_assertion_result::Outcome::Auth(auth)) => Ok(
                PasskeyAssertionOutcome::Auth(AuthOutcome::from_proto(auth, "")?),
            ),
            Some(pb::passkey_assertion_result::Outcome::StepUp(grant)) => {
                Ok(PasskeyAssertionOutcome::StepUp {
                    step_up_expires_at_ms: timestamp_ms(grant.step_up_expires_at.as_ref()),
                })
            }
            None => Err(AuthError::new(AuthErrorReason::InvalidRequest)
                .with_message("passkey assertion had no outcome")),
        }
    }

    fn list_passkeys(&self) -> Result<Vec<PasskeyInfo>, AuthError> {
        let mut client = self.rpc.auth();
        let res = self.block(async move {
            client
                .list_passkeys(pb::ListPasskeysRequest {})
                .await
                .map(|r| r.into_inner())
        })?;
        Ok(res.passkeys.into_iter().map(PasskeyInfo::from).collect())
    }

    fn delete_passkey(&self, passkey_id: &str) -> Result<(), AuthError> {
        let mut client = self.rpc.auth();
        let request = pb::DeletePasskeyRequest {
            passkey_id: passkey_id.to_owned(),
        };
        self.block(async move { client.delete_passkey(request).await.map(|_| ()) })
    }

    fn list_oidc_providers(&self) -> Result<Vec<OidcProvider>, AuthError> {
        let mut client = self.rpc.auth();
        let res = self.block(async move {
            client
                .list_oidc_providers(pb::ListOidcProvidersRequest {})
                .await
                .map(|r| r.into_inner())
        })?;
        Ok(res.providers.into_iter().map(OidcProvider::from).collect())
    }

    fn exchange_auth_code(
        &self,
        code: &str,
        device_id: &str,
        device_name: &str,
    ) -> Result<AuthOutcome, AuthError> {
        let mut client = self.rpc.auth();
        let request = pb::ExchangeAuthCodeRequest {
            code: code.to_owned(),
            device_id: device_id.to_owned(),
            device_name: device_name.to_owned(),
        };
        let result = self.block_session(async move {
            client
                .exchange_auth_code(request)
                .await
                .map(|r| r.into_inner())
        })?;
        Self::session_outcome(result, "")
    }

    fn begin_oidc_link(&self, provider_id: &str) -> Result<String, AuthError> {
        let mut client = self.rpc.auth();
        let request = pb::BeginOidcLinkRequest {
            provider_id: provider_id.to_owned(),
        };
        let res = self.block(async move {
            client
                .begin_oidc_link(request)
                .await
                .map(|r| r.into_inner())
        })?;
        Ok(res.start_url)
    }

    fn unlink_oidc_identity(&self, provider_id: &str) -> Result<(), AuthError> {
        let mut client = self.rpc.auth();
        let request = pb::UnlinkOidcIdentityRequest {
            provider_id: provider_id.to_owned(),
        };
        self.block(async move { client.unlink_oidc_identity(request).await.map(|_| ()) })
    }

    fn list_identities(&self) -> Result<Vec<IdentityInfo>, AuthError> {
        let mut client = self.rpc.auth();
        let res = self.block(async move {
            client
                .list_identities(pb::ListIdentitiesRequest {})
                .await
                .map(|r| r.into_inner())
        })?;
        Ok(res.identities.into_iter().map(IdentityInfo::from).collect())
    }

    fn complete_mfa(
        &self,
        challenge_token: &str,
        method: MfaMethod,
        code: &str,
    ) -> Result<AuthOutcome, AuthError> {
        let mut client = self.rpc.auth();
        let request = pb::CompleteMfaRequest {
            challenge_token: challenge_token.to_owned(),
            method: method.as_proto(),
            code: code.to_owned(),
        };
        let result =
            self.block(async move { client.complete_mfa(request).await.map(|r| r.into_inner()) })?;
        Self::session_outcome(result, "")
    }

    fn get_mfa_status(&self) -> Result<MfaStatus, AuthError> {
        let mut client = self.rpc.auth();
        let res = self.block(async move {
            client
                .get_mfa_status(pb::GetMfaStatusRequest {})
                .await
                .map(|r| r.into_inner())
        })?;
        Ok(MfaStatus::from(res))
    }

    fn begin_totp_enrollment(&self) -> Result<TotpEnrollment, AuthError> {
        let mut client = self.rpc.auth();
        let res = self.block(async move {
            client
                .begin_totp_enrollment(pb::BeginTotpEnrollmentRequest {})
                .await
                .map(|r| r.into_inner())
        })?;
        Ok(TotpEnrollment::from(res))
    }

    fn confirm_totp_enrollment(
        &self,
        ceremony_id: &str,
        code: &str,
    ) -> Result<Vec<String>, AuthError> {
        let mut client = self.rpc.auth();
        let request = pb::ConfirmTotpEnrollmentRequest {
            ceremony_id: ceremony_id.to_owned(),
            code: code.to_owned(),
        };
        let res = self.block(async move {
            client
                .confirm_totp_enrollment(request)
                .await
                .map(|r| r.into_inner())
        })?;
        Ok(res.recovery_codes)
    }

    fn disable_totp(&self, method: MfaMethod, code: &str) -> Result<(), AuthError> {
        let mut client = self.rpc.auth();
        let request = pb::DisableTotpRequest {
            method: method.as_proto(),
            code: code.to_owned(),
        };
        self.block(async move { client.disable_totp(request).await.map(|_| ()) })
    }

    fn regenerate_recovery_codes(
        &self,
        method: MfaMethod,
        code: &str,
    ) -> Result<Vec<String>, AuthError> {
        let mut client = self.rpc.auth();
        let request = pb::RegenerateRecoveryCodesRequest {
            method: method.as_proto(),
            code: code.to_owned(),
        };
        let res = self.block(async move {
            client
                .regenerate_recovery_codes(request)
                .await
                .map(|r| r.into_inner())
        })?;
        Ok(res.recovery_codes)
    }

    fn step_up(&self, proof: &StepUpProof) -> Result<i64, AuthError> {
        let proof = match proof {
            StepUpProof::Password { password } => {
                pb::step_up_request::Proof::Password(pb::PasswordProof {
                    password: password.clone(),
                })
            }
            StepUpProof::Totp { code } => {
                pb::step_up_request::Proof::Totp(pb::TotpProof { code: code.clone() })
            }
            StepUpProof::RecoveryCode { code } => {
                pb::step_up_request::Proof::RecoveryCode(pb::RecoveryCodeProof {
                    code: code.clone(),
                })
            }
        };
        let mut client = self.rpc.auth();
        let request = pb::StepUpRequest { proof: Some(proof) };
        let res =
            self.block(async move { client.step_up(request).await.map(|r| r.into_inner()) })?;
        Ok(timestamp_ms(res.step_up_expires_at.as_ref()))
    }

    fn get_me(&self) -> Result<AuthUser, AuthError> {
        let mut client = self.rpc.session();
        let user = self.block_session(async move {
            client
                .get_me(pb::GetMeRequest {})
                .await
                .map(|r| r.into_inner())
        })?;
        Ok(AuthUser::from_proto(&user))
    }

    fn refresh_session(&self) -> Result<(String, i64), AuthError> {
        let mut client = self.rpc.session();
        let res = self.block_session(async move {
            client
                .refresh_session(pb::RefreshSessionRequest {})
                .await
                .map(|r| r.into_inner())
        })?;
        Ok((res.token, timestamp_ms(res.expires_at.as_ref())))
    }

    fn logout(&self) -> Result<(), AuthError> {
        let mut client = self.rpc.session();
        self.block_session(async move { client.logout(pb::LogoutRequest {}).await.map(|_| ()) })
    }

    fn logout_all(&self) -> Result<(), AuthError> {
        let mut client = self.rpc.session();
        self.block_session(
            async move { client.logout_all(pb::LogoutAllRequest {}).await.map(|_| ()) },
        )
    }

    fn logout_token(&self, token: &str) -> Result<(), AuthError> {
        let mut client = self.rpc.session();
        let token = token.to_owned();
        self.block_session(async move {
            let mut request = tonic::Request::new(pb::LogoutRequest {});
            let value = tonic::metadata::MetadataValue::try_from(format!("Bearer {token}"))
                .map_err(|_| tonic::Status::unauthenticated("invalid token"))?;
            request.metadata_mut().insert("authorization", value);
            client.logout(request).await.map(|_| ())
        })
    }

    fn list_sessions(&self) -> Result<Vec<SessionInfo>, AuthError> {
        let mut client = self.rpc.session();
        let res = self.block_session(async move {
            client
                .list_sessions(pb::ListSessionsRequest {})
                .await
                .map(|r| r.into_inner())
        })?;
        Ok(res.sessions.into_iter().map(SessionInfo::from).collect())
    }

    fn revoke_session(&self, session_id: &str) -> Result<(), AuthError> {
        let mut client = self.rpc.session();
        let request = pb::RevokeSessionRequest {
            session_id: session_id.to_owned(),
        };
        self.block_session(async move { client.revoke_session(request).await.map(|_| ()) })
    }
}
