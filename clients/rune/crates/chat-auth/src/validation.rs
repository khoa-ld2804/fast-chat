//! Pure auth field validation/normalization (docs/10 §3.1, docs/12).
//!
//! Mirrors `clients/web/src/core/auth/validation.ts` so client hints and
//! server rejections always agree.

use crate::constants::*;
use crate::error::AuthErrorReason;

pub type Validation<T> = Result<T, AuthErrorReason>;

/// Auth fields addressable from UI forms and headless tests.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AuthField {
    Email,
    Password,
    PasswordConfirm,
    Handle,
    DisplayName,
    VerifyToken,
    ResetToken,
    NewPassword,
    CurrentPassword,
    Code,
    RecoveryCode,
    PasskeyName,
    StepUpCode,
    CredentialJson,
}

impl AuthField {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Email => "email",
            Self::Password => "password",
            Self::PasswordConfirm => "password_confirm",
            Self::Handle => "handle",
            Self::DisplayName => "display_name",
            Self::VerifyToken => "verify_token",
            Self::ResetToken => "reset_token",
            Self::NewPassword => "new_password",
            Self::CurrentPassword => "current_password",
            Self::Code => "code",
            Self::RecoveryCode => "recovery_code",
            Self::PasskeyName => "passkey_name",
            Self::StepUpCode => "step_up_code",
            Self::CredentialJson => "credential_json",
        }
    }
}

/// True when `value` contains C0 control characters (U+0000..=U+001F, U+007F).
pub fn has_c0_control(value: &str) -> bool {
    value.chars().any(|c| (c as u32) < 0x20 || c as u32 == 0x7f)
}

/// True when `value` contains any Unicode whitespace.
pub fn has_whitespace(value: &str) -> bool {
    value.chars().any(char::is_whitespace)
}

pub fn normalize_email(input: &str) -> String {
    input.trim().to_lowercase()
}

/// Trimmed display label (no Unicode NFC without an extra dependency; server
/// accepts the trimmed value).
pub fn normalize_display_name(input: &str) -> String {
    input.trim().to_owned()
}

pub fn normalize_handle(input: &str) -> String {
    input.trim().to_lowercase()
}

pub fn validate_email(input: &str) -> Validation<String> {
    let value = normalize_email(input);
    if has_c0_control(&value) || has_whitespace(&value) {
        return Err(AuthErrorReason::InvalidEmail);
    }
    let bytes = value.len();
    if !(EMAIL_MIN_BYTES..=EMAIL_MAX_BYTES).contains(&bytes) {
        return Err(AuthErrorReason::InvalidEmail);
    }
    let mut parts = value.split('@');
    let Some(local) = parts.next() else {
        return Err(AuthErrorReason::InvalidEmail);
    };
    let Some(domain) = parts.next() else {
        return Err(AuthErrorReason::InvalidEmail);
    };
    if parts.next().is_some() {
        return Err(AuthErrorReason::InvalidEmail);
    }
    if local.is_empty() || local.len() > 64 || local.starts_with('.') || local.ends_with('.') {
        return Err(AuthErrorReason::InvalidEmail);
    }
    if domain.is_empty()
        || domain.len() > 253
        || !domain.contains('.')
        || domain.starts_with('.')
        || domain.ends_with('.')
        || domain.contains("..")
    {
        return Err(AuthErrorReason::InvalidEmail);
    }
    Ok(value)
}

/// Passwords are counted in UTF-8 bytes and never trimmed.
pub fn validate_password(input: &str) -> Validation<String> {
    let bytes = input.len();
    if !(PASSWORD_MIN_BYTES..=PASSWORD_MAX_BYTES).contains(&bytes) {
        return Err(AuthErrorReason::InvalidPassword);
    }
    Ok(input.to_owned())
}

pub fn validate_handle(input: &str) -> Validation<String> {
    let value = normalize_handle(input);
    let length = value.chars().count();
    if !(HANDLE_MIN..=HANDLE_MAX).contains(&length)
        || !value
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_')
        || is_reserved_handle(&value)
        || value.starts_with('_')
        || value.ends_with('_')
    {
        return Err(AuthErrorReason::InvalidHandle);
    }
    Ok(value)
}

pub fn validate_display_name(input: &str) -> Validation<String> {
    let value = normalize_display_name(input);
    let length = value.chars().count();
    if length == 0 || length > DISPLAY_NAME_MAX || has_c0_control(&value) {
        return Err(AuthErrorReason::InvalidDisplayName);
    }
    Ok(value)
}

pub fn validate_passkey_name(input: &str) -> Validation<String> {
    let value = normalize_display_name(input);
    let length = value.chars().count();
    if length == 0 || length > PASSKEY_NAME_MAX || has_c0_control(&value) {
        return Err(AuthErrorReason::InvalidPasskeyName);
    }
    Ok(value)
}

/// True when `input` is exactly 6 ASCII digits (whitespace ignored).
pub fn is_totp_code_format(input: &str) -> bool {
    let compact: String = input.chars().filter(|c| !c.is_whitespace()).collect();
    compact.len() == TOTP_DIGITS && compact.chars().all(|c| c.is_ascii_digit())
}

/// Keep digits only, up to `max`.
pub fn digits_only(input: &str, max: usize) -> String {
    input
        .chars()
        .filter(|c| c.is_ascii_digit())
        .take(max)
        .collect()
}

/// Suggest a valid handle from an email local part or display name.
pub fn suggest_handle(source: &str) -> String {
    let mut base: String = source
        .trim()
        .to_lowercase()
        .chars()
        .map(|c| {
            if c.is_ascii_lowercase() || c.is_ascii_digit() {
                c
            } else {
                '_'
            }
        })
        .collect();
    while base.contains("__") {
        base = base.replace("__", "_");
    }
    let mut base: String = base.trim_matches('_').chars().take(HANDLE_MAX).collect();
    if base.len() < HANDLE_MIN {
        base = format!("{base}_chat");
        base = base.trim_matches('_').chars().take(HANDLE_MAX).collect();
    }
    if base.len() < HANDLE_MIN {
        base = "member".to_owned();
    }
    if is_reserved_handle(&base) {
        base = format!("{base}_me").chars().take(HANDLE_MAX).collect();
    }
    base
}

pub fn validate_reset_token(input: &str) -> Validation<String> {
    let value = input.trim();
    if value.is_empty() || value.len() > 512 || has_whitespace(value) || has_c0_control(value) {
        return Err(AuthErrorReason::InvalidToken);
    }
    Ok(value.to_owned())
}

/// Device id `[A-Za-z0-9_-]{1,64}`.
pub fn validate_device_id(input: &str) -> Validation<String> {
    let value = input.trim();
    if value.is_empty()
        || value.len() > DEVICE_ID_MAX
        || !value
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Err(AuthErrorReason::InvalidRequest);
    }
    Ok(value.to_owned())
}

/// Generate a stable-format device id (`dev_` + 18 base64url-ish chars).
pub fn generate_device_id() -> String {
    let id = uuid::Uuid::new_v4().simple().to_string();
    format!("dev_{}", &id[..18])
}

/// Default display label for this device, max 64 code points.
pub fn default_device_name() -> String {
    let raw = std::env::var("FASTCHAT_DEVICE_NAME").unwrap_or_else(|_| {
        let os = std::env::consts::OS;
        let arch = std::env::consts::ARCH;
        format!("Fast Chat ({os} {arch})")
    });
    raw.chars().take(DISPLAY_NAME_MAX).collect()
}

/// Sanitize a label for `device_name` (trimmed, no controls, <= 64 code points).
pub fn normalize_device_name(input: &str) -> String {
    let cleaned: String = input
        .chars()
        .filter(|c| !((*c as u32) < 0x20 || *c as u32 == 0x7f))
        .collect();
    cleaned.trim().chars().take(DISPLAY_NAME_MAX).collect()
}

/// Calm password strength meter mirrored from the web client.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PasswordStrength {
    /// 0 = too short, 1 weak … 4 strong.
    pub score: u8,
    pub label: &'static str,
    pub hint: &'static str,
    pub length_ok: bool,
    pub percent: u32,
}

pub fn password_strength(input: &str) -> PasswordStrength {
    let bytes = input.len();
    let length_ok = (PASSWORD_MIN_BYTES..=PASSWORD_MAX_BYTES).contains(&bytes);
    let mut score: i32 = 0;
    if bytes >= PASSWORD_MIN_BYTES {
        let long = bytes >= 16;
        let classes = [
            input.chars().any(|c| c.is_ascii_lowercase()),
            input.chars().any(|c| c.is_ascii_uppercase()),
            input.chars().any(|c| c.is_ascii_digit()),
            input.chars().any(|c| !c.is_ascii_alphanumeric()),
        ]
        .into_iter()
        .filter(|v| *v)
        .count();
        if bytes >= 12 {
            score += 1;
        }
        if long {
            score += 1;
        }
        if bytes >= 20 {
            score += 1;
        }
        if classes >= 3 || (classes >= 2 && bytes >= 14) {
            score += 1;
        }
        let lower = input.to_ascii_lowercase();
        let has_sequence = ["1234", "abcd", "qwerty", "password"]
            .iter()
            .any(|seq| lower.contains(seq));
        if has_sequence {
            score = score.min(2);
        }
        score = score.clamp(1, 4);
    }
    let score = score as u8;
    let (label, hint) = match score {
        0 => ("Too short", "Use at least 12 characters."),
        1 => ("Weak", "Longer is stronger — try a short passphrase."),
        2 => ("Fair", "A few more characters would make this solid."),
        3 => ("Good", "Good length. A longer phrase adds margin."),
        _ => ("Strong", "A strong, hard-to-guess passphrase."),
    };
    let percent = match score {
        0 => 12,
        1 => 32,
        2 => 56,
        3 => 80,
        _ => 100,
    };
    PasswordStrength {
        score,
        label,
        hint,
        length_ok,
        percent,
    }
}

/// Mask an email for generic confirmation copy (keeps domain).
pub fn mask_email(email: &str) -> String {
    let Some(at) = email.find('@') else {
        return email.to_owned();
    };
    let local: Vec<char> = email[..at].chars().collect();
    let visible: String = local.iter().take(2).collect();
    let dots = (local.len().saturating_sub(visible.chars().count())).clamp(2, 6);
    format!("{}{}{}", visible, "•".repeat(dots), &email[at..])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn email_rules_match_web_boundaries() {
        assert_eq!(
            validate_email("  Foo@Example.COM ").unwrap(),
            "foo@example.com"
        );
        // 3 bytes min, 254 bytes max.
        assert_eq!(validate_email("a@b"), Err(AuthErrorReason::InvalidEmail));
        assert_eq!(validate_email("a@b.c").unwrap(), "a@b.c");
        let d63 = "d".repeat(63);
        let d57 = "d".repeat(57);
        let local64 = "a".repeat(64);
        let max_ok = format!("{local64}@{d63}.{d63}.{d57}.com");
        assert_eq!(max_ok.len(), 254);
        assert!(validate_email(&max_ok).is_ok());
        let d58 = "d".repeat(58);
        let too_long = format!("{local64}@{d63}.{d63}.{d58}.com");
        assert_eq!(too_long.len(), 255);
        assert_eq!(
            validate_email(&too_long),
            Err(AuthErrorReason::InvalidEmail)
        );
        let local65 = "a".repeat(65);
        assert_eq!(
            validate_email(&format!("{local65}@example.com")),
            Err(AuthErrorReason::InvalidEmail)
        );
        for bad in [
            "",
            "plain",
            "@example.com",
            "a@",
            "a@b",
            "a b@example.com",
            "a@example .com",
            "a@example..com",
            ".a@example.com",
            "a.@example.com",
            "a@.example.com",
            "a@example.com.",
            "a@@example.com",
            "a\n@example.com",
            "a@exam\u{7f}ple.com",
        ] {
            assert_eq!(
                validate_email(bad),
                Err(AuthErrorReason::InvalidEmail),
                "{bad:?}"
            );
        }
    }

    #[test]
    fn password_boundaries_are_utf8_bytes_and_untrimmed() {
        assert_eq!(
            validate_password("short"),
            Err(AuthErrorReason::InvalidPassword)
        );
        let eleven = "a".repeat(11);
        let twelve = "a".repeat(12);
        let max = "a".repeat(PASSWORD_MAX_BYTES);
        let too_long = "a".repeat(PASSWORD_MAX_BYTES + 1);
        assert!(validate_password(&eleven).is_err());
        assert_eq!(validate_password(&twelve).unwrap(), twelve);
        assert!(validate_password(&max).is_ok());
        assert!(validate_password(&too_long).is_err());
        // Multi-byte counts bytes, not chars: 4 × "é" = 8 bytes.
        assert!(validate_password("éééé").is_err());
        assert!(validate_password("éééééé").is_ok()); // 12 bytes
        // Whitespace is significant and kept.
        let spaced = "            ";
        assert_eq!(validate_password(spaced).unwrap(), spaced);
    }

    #[test]
    fn handles_rules() {
        assert_eq!(validate_handle("  Alice_01 ").unwrap(), "alice_01");
        assert_eq!(validate_handle("ab"), Err(AuthErrorReason::InvalidHandle));
        assert_eq!(validate_handle("abc").unwrap(), "abc");
        assert!(validate_handle(&"a".repeat(32)).is_ok());
        assert!(validate_handle(&"a".repeat(33)).is_err());
        for bad in [
            "admin", "settings", "Support", "_abc", "abc_", "a-b", "a.b", "a b", "ééé", "___",
        ] {
            assert_eq!(
                validate_handle(bad),
                Err(AuthErrorReason::InvalidHandle),
                "{bad:?}"
            );
        }
        let too_long = "123".repeat(11);
        assert_eq!(
            validate_handle(&too_long),
            Err(AuthErrorReason::InvalidHandle)
        );
        assert!(is_reserved_handle("support"));
    }

    #[test]
    fn display_and_passkey_names() {
        assert_eq!(
            validate_display_name("  Ada Lovelace  ").unwrap(),
            "Ada Lovelace"
        );
        assert_eq!(
            validate_display_name("   "),
            Err(AuthErrorReason::InvalidDisplayName)
        );
        assert!(validate_display_name(&"é".repeat(64)).is_ok());
        assert!(validate_display_name(&"é".repeat(65)).is_err());
        assert_eq!(
            validate_display_name("a\u{1}b"),
            Err(AuthErrorReason::InvalidDisplayName)
        );
        assert_eq!(
            validate_passkey_name("  MacBook Touch ID ").unwrap(),
            "MacBook Touch ID"
        );
        assert!(validate_passkey_name(&"x".repeat(48)).is_ok());
        assert_eq!(
            validate_passkey_name(&"x".repeat(49)),
            Err(AuthErrorReason::InvalidPasskeyName)
        );
    }

    #[test]
    fn totp_and_helpers() {
        assert!(is_totp_code_format("123456"));
        assert!(is_totp_code_format(" 123 456 "));
        assert!(!is_totp_code_format("12345"));
        assert!(!is_totp_code_format("1234567"));
        assert!(!is_totp_code_format("12a456"));
        assert_eq!(digits_only("12-34a56", 6), "123456");
        assert_eq!(mask_email("alice@example.com"), "al•••@example.com");
        assert!(validate_device_id("dev_ABC-123").is_ok());
        assert!(validate_device_id("bad id").is_err());
        assert!(validate_device_id(&"a".repeat(65)).is_err());
        let generated = generate_device_id();
        assert!(validate_device_id(&generated).is_ok());
        assert_eq!(suggest_handle("new.user+tag"), "new_user_tag");
        assert_eq!(suggest_handle("Ada Lovelace"), "ada_lovelace");
        assert_eq!(suggest_handle("a"), "a_chat");
        assert_eq!(suggest_handle("admin"), "admin_me");
        assert!(validate_handle(&suggest_handle("Ada Lovelace")).is_ok());
        assert!(validate_handle(&suggest_handle("admin")).is_ok());
    }

    #[test]
    fn strength_meter() {
        assert_eq!(password_strength("short").score, 0);
        assert_eq!(password_strength("correct horse battery staple").score, 4);
        assert!(password_strength("Password1234").score <= 2);
        let s = password_strength("abcdefghijkl");
        assert!(s.length_ok);
        assert!(s.percent >= 12);
    }
}
