use url::Url;

use crate::constants::OIDC_LOOPBACK_PATH;
use crate::error::{AuthError, AuthErrorReason};

/// Intent for an OIDC browser flow.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OidcIntent {
    Login,
    Link,
}

impl OidcIntent {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Login => "login",
            Self::Link => "link",
        }
    }
}

/// Parsed browser callback delivered to the native loopback or a deep link.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OidcCallback {
    /// One-time `cta_...` auth code, or `None` for a completed link callback.
    pub code: Option<String>,
    /// Client-bound callback state (must match the loopback nonce when present).
    pub state: Option<String>,
    /// Provider-reported OAuth error string, if any.
    pub error: Option<String>,
    /// `linked=ok` from a link-intent redirect.
    pub linked: bool,
}

impl OidcCallback {
    pub fn is_linked(&self) -> bool {
        self.linked && self.error.is_none()
    }
}

/// Validate `provider_id` syntax (`1..=64` of `[A-Za-z0-9_-]`).
pub fn validate_provider_id(provider_id: &str) -> Result<(), AuthError> {
    if provider_id.is_empty()
        || provider_id.len() > 64
        || !provider_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Err(AuthError::new(AuthErrorReason::InvalidRequest).with_field("provider_id"));
    }
    Ok(())
}

/// Accept only HTTPS, or plain HTTP for explicit loopback hosts (dev core).
fn validate_http_base(raw: &str) -> Result<Url, AuthError> {
    let url = Url::parse(raw).map_err(|e| {
        AuthError::new(AuthErrorReason::InvalidRequest).with_message(format!("invalid url: {e}"))
    })?;
    if !url.username().is_empty() || url.password().is_some() || url.fragment().is_some() {
        return Err(AuthError::new(AuthErrorReason::InvalidRequest));
    }
    match url.scheme() {
        "https" => {
            if url.host_str().is_none() {
                return Err(AuthError::new(AuthErrorReason::InvalidRequest));
            }
        }
        "http" if is_loopback_host(url.host_str()) => {}
        _ => return Err(AuthError::new(AuthErrorReason::InvalidRequest)),
    }
    Ok(url)
}

fn is_loopback_host(host: Option<&str>) -> bool {
    matches!(host, Some("127.0.0.1" | "localhost" | "[::1]" | "::1"))
}

/// Build `{core_url}/auth/oidc/{provider}/start?intent=login&redirect_uri=...`.
pub fn oidc_login_start_url(
    core_url: &str,
    provider_id: &str,
    redirect_uri: &str,
) -> Result<String, AuthError> {
    validate_provider_id(provider_id)?;
    let base = validate_http_base(core_url.trim())?;
    validate_redirect_uri(redirect_uri)?;
    let mut url = base;
    {
        let mut path = url.path_segments_mut().map_err(|_| {
            AuthError::new(AuthErrorReason::InvalidRequest).with_message("invalid core url base")
        })?;
        path.pop_if_empty();
        path.extend(["auth", "oidc", provider_id, "start"]);
    }
    url.query_pairs_mut()
        .append_pair("intent", "login")
        .append_pair("redirect_uri", redirect_uri);
    Ok(url.into())
}

/// Force a native loopback `redirect_uri` on `BeginOidcLink.start_url`.
pub fn with_link_redirect(start_url: &str, redirect_uri: &str) -> Result<String, AuthError> {
    validate_redirect_uri(redirect_uri)?;
    let mut url = Url::parse(start_url).map_err(|e| {
        AuthError::new(AuthErrorReason::OidcFailed)
            .with_message(format!("invalid OIDC link start url: {e}"))
    })?;
    validate_start_url(&url)?;
    let existing: Vec<(String, String)> = url
        .query_pairs()
        .filter(|(k, _)| k != "redirect_uri")
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect();
    {
        let mut pairs = url.query_pairs_mut();
        pairs.clear();
        for (k, v) in existing {
            pairs.append_pair(&k, &v);
        }
        pairs.append_pair("redirect_uri", redirect_uri);
    }
    Ok(url.into())
}

/// Start URLs from the server must be HTTPS (or loopback HTTP in dev).
pub fn validate_start_url_str(start_url: &str) -> Result<(), AuthError> {
    let url = Url::parse(start_url).map_err(|e| {
        AuthError::new(AuthErrorReason::OidcFailed)
            .with_message(format!("invalid OIDC start url: {e}"))
    })?;
    validate_start_url(&url)
}

fn validate_start_url(url: &Url) -> Result<(), AuthError> {
    if !url.username().is_empty() || url.password().is_some() {
        return Err(AuthError::new(AuthErrorReason::OidcFailed));
    }
    match url.scheme() {
        "https" if url.host_str().is_some() => Ok(()),
        "http" if is_loopback_host(url.host_str()) => Ok(()),
        _ => Err(AuthError::new(AuthErrorReason::OidcFailed)
            .with_message("single sign-on start URL must use HTTPS")),
    }
}

/// Native redirect URI must be exactly `http://127.0.0.1:<port>/callback`
/// (optional query parameters only).
pub fn validate_redirect_uri(uri: &str) -> Result<(), AuthError> {
    let url = Url::parse(uri).map_err(|_| AuthError::new(AuthErrorReason::InvalidRequest))?;
    if url.scheme() != "http"
        || url.host_str() != Some("127.0.0.1")
        || url.port().is_none()
        || url.path() != OIDC_LOOPBACK_PATH
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
    {
        return Err(AuthError::new(AuthErrorReason::InvalidRequest)
            .with_message("redirect_uri must be http://127.0.0.1:<port>/callback"));
    }
    Ok(())
}

pub(super) fn validate_callback_url(url: &Url) -> Result<(), AuthError> {
    if !url.username().is_empty() || url.password().is_some() {
        return Err(AuthError::new(AuthErrorReason::InvalidGrant));
    }
    match url.scheme() {
        "http"
            if url.host_str() == Some("127.0.0.1")
                && url.port().is_some()
                && url.path() == OIDC_LOOPBACK_PATH =>
        {
            Ok(())
        }
        "https" if url.host_str().is_some() && url.path() == "/auth/callback" => Ok(()),
        _ => Err(AuthError::new(AuthErrorReason::InvalidGrant)),
    }
}
