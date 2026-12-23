//! Shared text/ID validation primitives matching `docs/10-limits-and-errors.md`
//! and the web reference (`core/forum/validation.ts`, `core/documents/validation.ts`).

/// Rejects NUL/C0 controls (and DEL) except tab, and newline when allowed.
///
/// Rust `&str` is always valid UTF-8 so the web's unpaired-surrogate check is
/// unnecessary here.
pub fn has_invalid_control(value: &str, allow_newline: bool) -> bool {
    value.chars().any(|c| {
        let code = c as u32;
        if code == 0x09 {
            return false;
        }
        if code == 0x0a && allow_newline {
            return false;
        }
        code <= 0x1f || code == 0x7f
    })
}

/// Unicode scalar count (not UTF-8 bytes).
pub fn code_point_len(value: &str) -> usize {
    value.chars().count()
}

pub fn utf8_byte_len(value: &str) -> usize {
    value.len()
}

/// Canonical lowercase UUIDv7 (36 chars) as required for forum idempotency keys.
pub fn is_uuid_v7(value: &str) -> bool {
    let bytes = value.as_bytes();
    if bytes.len() != 36 {
        return false;
    }
    for (index, &byte) in bytes.iter().enumerate() {
        let separator = matches!(index, 8 | 13 | 18 | 23);
        if separator {
            if byte != b'-' {
                return false;
            }
            continue;
        }
        if !byte.is_ascii_digit() && !(b'a'..=b'f').contains(&byte) {
            return false;
        }
    }
    bytes[14] == b'7' && matches!(bytes[19], b'8' | b'9' | b'a' | b'b')
}

/// Optional `client_request_id` (1–64 chars, `[A-Za-z0-9_-]`).
pub fn validate_client_request_id(
    value: &str,
    field: &str,
) -> Result<(), crate::error::DomainError> {
    if value.is_empty() {
        return Ok(());
    }
    const MAX: usize = 64;
    let valid = value.len() <= MAX
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-');
    if valid {
        Ok(())
    } else {
        Err(crate::error::invalid(field, "invalid_idempotency_key"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn uuid_v7_validation() {
        assert!(is_uuid_v7("0190a8f0-3333-7000-8000-000000000001"));
        assert!(!is_uuid_v7("0190a8f0-3333-4000-8000-000000000001"));
        assert!(!is_uuid_v7("0190A8F0-3333-7000-8000-000000000001"));
        assert!(!is_uuid_v7("0190a8f0-3333-7000-c000-000000000001"));
        assert!(!is_uuid_v7("not-a-uuid"));
    }

    #[test]
    fn control_rules() {
        assert!(!has_invalid_control("line\ntab\t", true));
        assert!(has_invalid_control("line\nno", false));
        assert!(has_invalid_control("nul\0", true));
        assert!(has_invalid_control("bell\u{7}", true));
    }

    #[test]
    fn request_id_charset() {
        assert!(validate_client_request_id("abc_DEF-09", "client_request_id").is_ok());
        assert!(validate_client_request_id("bad id", "client_request_id").is_err());
        assert!(validate_client_request_id(&"x".repeat(65), "client_request_id").is_err());
    }
}
