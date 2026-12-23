//! Minimal WebAuthn bridge contract for native Rune shells.
//!
//! The auth crate cannot invoke `navigator.credentials` itself. Hosts that embed
//! a webview/browser engine implement [`WebAuthnBridge`] and pass it through
//! [`crate::AuthController::with_webauthn`]; the controller validates the
//! server options JSON, invokes the bridge off the UI thread and validates the
//! returned `PublicKeyCredential` JSON before finishing the ceremony.
//! Shells without a bridge report [`AuthErrorReason::PasskeyUnsupported`]
//! instead of faking success.

use serde_json::Value;

use crate::error::{AuthError, AuthErrorReason};

/// Browser/platform WebAuthn ceremony runner.
pub trait WebAuthnBridge: Send + Sync {
    /// Run `navigator.credentials.create()` (registration) or `.get()`
    /// (assertion) with `options_json` from the server and return the
    /// credential as `PublicKeyCredential.toJSON()` JSON.
    fn perform_ceremony(&self, ceremony_id: &str, options_json: &str) -> Result<String, AuthError>;
}

/// Validate the server's `public_key_options_json` is a JSON object carrying
/// WebAuthn creation/request fields before handing it to the platform bridge.
pub fn validate_public_key_options(options_json: &str) -> Result<Value, AuthError> {
    if options_json.is_empty() || options_json.len() > 64 * 1024 {
        return Err(
            AuthError::new(AuthErrorReason::InvalidCeremony).with_field("public_key_options_json")
        );
    }
    let value: Value = serde_json::from_str(options_json).map_err(|_| {
        AuthError::new(AuthErrorReason::InvalidCeremony).with_field("public_key_options_json")
    })?;
    let obj = value.as_object().ok_or_else(|| {
        AuthError::new(AuthErrorReason::InvalidCeremony).with_field("public_key_options_json")
    })?;
    let challenge_ok = obj
        .get("challenge")
        .and_then(Value::as_str)
        .is_some_and(|v| !v.is_empty() && v.len() <= 2048);
    if !challenge_ok {
        return Err(
            AuthError::new(AuthErrorReason::InvalidCeremony).with_field("public_key_options_json")
        );
    }
    let relying_party_ok = obj.get("rp").and_then(Value::as_object).is_some_and(|rp| {
        rp.get("id")
            .and_then(Value::as_str)
            .is_some_and(|v| !v.is_empty())
    }) || obj
        .get("rpId")
        .and_then(Value::as_str)
        .is_some_and(|v| !v.is_empty());
    if !relying_party_ok {
        return Err(
            AuthError::new(AuthErrorReason::InvalidCeremony).with_field("public_key_options_json")
        );
    }
    Ok(value)
}

/// Validate `credential_json` produced by the WebAuthn bridge.
/// `registration = true` requires attestation fields; otherwise assertion
/// fields (authenticatorData/signature).
pub fn validate_credential_json(
    credential_json: &str,
    registration: bool,
) -> Result<(), AuthError> {
    let invalid = || AuthError::new(AuthErrorReason::InvalidRequest).with_field("credential_json");
    if credential_json.is_empty() || credential_json.len() > 64 * 1024 {
        return Err(invalid());
    }
    let value: Value = serde_json::from_str(credential_json).map_err(|_| invalid())?;
    let obj = value.as_object().ok_or_else(invalid)?;
    let id_ok = obj
        .get("id")
        .and_then(Value::as_str)
        .is_some_and(|v| !v.is_empty() && v.len() <= 2048);
    if !id_ok {
        return Err(invalid());
    }
    if let Some(ty) = obj.get("type").and_then(Value::as_str) {
        if ty != "public-key" {
            return Err(invalid());
        }
    }
    let response = obj
        .get("response")
        .and_then(Value::as_object)
        .ok_or_else(invalid)?;
    let has = |key: &str| {
        response
            .get(key)
            .and_then(Value::as_str)
            .is_some_and(|v| !v.is_empty())
    };
    if !has("clientDataJSON") {
        return Err(invalid());
    }
    if registration {
        if !has("attestationObject") {
            return Err(invalid());
        }
    } else if !has("authenticatorData") || !has("signature") {
        return Err(invalid());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_options_and_credentials() {
        let options = r#"{"challenge":"Y2hhbGxlbmdl","rp":{"id":"chat.example","name":"Chat"},"user":{"id":"dQ"}}"#;
        assert!(validate_public_key_options(options).is_ok());
        let get_options = r#"{"challenge":"Y2hhbGxlbmdl","rpId":"chat.example"}"#;
        assert!(validate_public_key_options(get_options).is_ok());
        assert!(validate_public_key_options("{}").is_err());
        assert!(validate_public_key_options("not json").is_err());
        assert!(validate_public_key_options(r#"{"challenge":"x","rp":{"id":""}}"#).is_err());

        let reg = r#"{"id":"cred","rawId":"Y3JlZA","type":"public-key","response":{"clientDataJSON":"Y2Q","attestationObject":"YXR0"}}"#;
        assert!(validate_credential_json(reg, true).is_ok());
        assert!(validate_credential_json(reg, false).is_err());
        let assertion = r#"{"id":"cred","type":"public-key","response":{"clientDataJSON":"Y2Q","authenticatorData":"YXV0","signature":"c2ln"}}"#;
        assert!(validate_credential_json(assertion, false).is_ok());
        assert!(validate_credential_json(r#"{"id":"cred"}"#, true).is_err());
    }
}
