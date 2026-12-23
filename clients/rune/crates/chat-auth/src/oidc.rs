//! OIDC system-browser handoff: start URLs, loopback callback listener and
//! callback parsing (v1 accepts only loopback HTTP and HTTPS app callbacks;
//! no custom schemes — see `docs/12-auth-and-security.md`).

mod callback;
mod listener;
mod parse;
#[cfg(test)]
mod tests;

pub use callback::{
    OidcCallback, OidcIntent, oidc_login_start_url, validate_provider_id, validate_redirect_uri,
    validate_start_url_str, with_link_redirect,
};
pub use listener::{CallbackCancel, CallbackListener};
pub use parse::{
    is_auth_callback_uri, parse_oidc_callback, validate_callback_origin,
    validate_deep_link_callback,
};
