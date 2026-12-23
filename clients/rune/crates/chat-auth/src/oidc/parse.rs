use std::collections::HashSet;

use url::Url;

use crate::error::{AuthError, AuthErrorReason};

use super::callback::{OidcCallback, validate_callback_url};

/// Strict parse of a browser callback target. Absolute loopback
/// `http://127.0.0.1:<port>/callback` or HTTPS `https://<host>/auth/callback`
/// only; duplicate/unknown parameters and custom schemes are rejected.
pub fn parse_oidc_callback(target: &str) -> Result<OidcCallback, AuthError> {
    if target.is_empty() || target.len() > 8192 || target.chars().any(|c| c.is_control()) {
        return Err(AuthError::new(AuthErrorReason::InvalidGrant));
    }
    let url = Url::parse(target).map_err(|_| AuthError::new(AuthErrorReason::InvalidGrant))?;
    validate_callback_url(&url)?;
    let query = match url.query() {
        Some(q) => parse_strict_pairs(q)?,
        None => Vec::new(),
    };
    let fragment = match url.fragment() {
        Some(f) if !f.is_empty() => parse_strict_pairs(f)?,
        _ => Vec::new(),
    };
    let cb = callback_from_pairs(query, fragment)?;
    // Loopback callbacks must carry state so local pages cannot race a flow.
    if url.scheme() == "http" && cb.state.is_none() {
        return Err(AuthError::new(AuthErrorReason::InvalidGrant));
    }
    Ok(cb)
}

/// True when `uri` is a syntactically valid auth callback URL.
pub fn is_auth_callback_uri(uri: &str) -> bool {
    match Url::parse(uri) {
        Ok(url) => validate_callback_url(&url).is_ok(),
        Err(_) => false,
    }
}

/// Validate callback URL shape (no query semantics): loopback HTTP or HTTPS
/// `/auth/callback`; custom schemes are rejected (v1).
pub fn validate_deep_link_callback(uri: &str) -> Result<(), AuthError> {
    if uri.is_empty() || uri.len() > 8192 || uri.chars().any(|c| c.is_control()) {
        return Err(AuthError::new(AuthErrorReason::InvalidGrant));
    }
    let url = Url::parse(uri).map_err(|_| AuthError::new(AuthErrorReason::InvalidGrant))?;
    validate_callback_url(&url)
}

/// Validate an HTTPS callback against the configured app origin
/// (`scheme://host[:port]`). Used for deep-link callbacks on the desktop app.
pub fn validate_callback_origin(uri: &str, allowed_origin: &str) -> Result<(), AuthError> {
    validate_deep_link_callback(uri)?;
    let url = Url::parse(uri).map_err(|_| AuthError::new(AuthErrorReason::InvalidGrant))?;
    if url.scheme() != "https" {
        return Err(AuthError::new(AuthErrorReason::InvalidGrant));
    }
    let origin =
        Url::parse(allowed_origin).map_err(|_| AuthError::new(AuthErrorReason::InvalidGrant))?;
    if origin.scheme() != "https"
        || origin.host_str().is_none()
        || origin.host_str() != url.host_str()
        || origin.port_or_known_default() != url.port_or_known_default()
    {
        return Err(AuthError::new(AuthErrorReason::InvalidGrant));
    }
    Ok(())
}

pub(super) fn parse_strict_pairs(raw: &str) -> Result<Vec<(String, String)>, AuthError> {
    let mut out = Vec::new();
    if raw.is_empty() {
        return Ok(out);
    }
    for pair in raw.split('&') {
        if pair.is_empty() {
            return Err(AuthError::new(AuthErrorReason::InvalidGrant));
        }
        let (key, value) = pair
            .split_once('=')
            .ok_or_else(|| AuthError::new(AuthErrorReason::InvalidGrant))?;
        let key = percent_decode_strict(key)?;
        let value = percent_decode_strict(value)?;
        if key.is_empty() {
            return Err(AuthError::new(AuthErrorReason::InvalidGrant));
        }
        out.push((key, value));
    }
    Ok(out)
}

fn percent_decode_strict(input: &str) -> Result<String, AuthError> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'%' => {
                if i + 2 >= bytes.len() {
                    return Err(AuthError::new(AuthErrorReason::InvalidGrant));
                }
                let hi = hex(bytes[i + 1])
                    .ok_or_else(|| AuthError::new(AuthErrorReason::InvalidGrant))?;
                let lo = hex(bytes[i + 2])
                    .ok_or_else(|| AuthError::new(AuthErrorReason::InvalidGrant))?;
                out.push((hi << 4) | lo);
                i += 3;
            }
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            b => {
                out.push(b);
                i += 1;
            }
        }
    }
    String::from_utf8(out).map_err(|_| AuthError::new(AuthErrorReason::InvalidGrant))
}

pub(super) fn callback_from_pairs(
    query: Vec<(String, String)>,
    fragment: Vec<(String, String)>,
) -> Result<OidcCallback, AuthError> {
    let mut seen = HashSet::new();
    let mut code = None;
    let mut state = None;
    let mut error = None;
    let mut linked_raw = None;
    for (key, value) in query.into_iter().chain(fragment.into_iter()) {
        if !seen.insert(key.clone()) {
            return Err(AuthError::new(AuthErrorReason::InvalidGrant));
        }
        match key.as_str() {
            "code" => code = Some(value),
            "state" => state = Some(value),
            "error" => error = Some(value),
            "linked" => linked_raw = Some(value),
            _ => return Err(AuthError::new(AuthErrorReason::InvalidGrant)),
        }
    }
    let state = match state {
        Some(v) => {
            if v.is_empty()
                || v.len() > 512
                || !v
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
            {
                return Err(AuthError::new(AuthErrorReason::InvalidGrant));
            }
            Some(v)
        }
        None => None,
    };
    let error = match error {
        Some(v) => {
            if v.is_empty()
                || v.len() > 128
                || !v
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-' || c == '.')
            {
                return Err(AuthError::new(AuthErrorReason::InvalidGrant));
            }
            Some(v)
        }
        None => None,
    };
    let linked = match linked_raw {
        Some(v) if v == "ok" => true,
        Some(_) => return Err(AuthError::new(AuthErrorReason::InvalidGrant)),
        None => false,
    };
    let code = match code {
        Some(v) => {
            let ok = v.starts_with("cta_")
                && v.len() <= 256
                && v.chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-');
            if !ok {
                return Err(AuthError::new(AuthErrorReason::InvalidGrant));
            }
            Some(v)
        }
        None => None,
    };
    if let Some(err) = error {
        if code.is_some() || linked {
            return Err(AuthError::new(AuthErrorReason::InvalidGrant));
        }
        return Ok(OidcCallback {
            code: None,
            state,
            error: Some(err),
            linked: false,
        });
    }
    if linked {
        if code.is_some() {
            return Err(AuthError::new(AuthErrorReason::InvalidGrant));
        }
        return Ok(OidcCallback {
            code: None,
            state,
            error: None,
            linked: true,
        });
    }
    match code {
        Some(code) => Ok(OidcCallback {
            code: Some(code),
            state,
            error: None,
            linked: false,
        }),
        None => Err(AuthError::new(AuthErrorReason::InvalidGrant)),
    }
}

fn hex(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}
