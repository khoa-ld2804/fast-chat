//! Pending external-link confirmation state shared by forum/docs views.
//!
//! Secure (`https`) links open immediately through `Tx::open_url`; insecure
//! (`http`) links stage here and require an explicit user confirmation.

use rune::Tx;

use crate::markdown::LinkSafety;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PendingLink {
    pub url: String,
    pub safety: LinkSafety,
}

impl PendingLink {
    pub fn new(url: impl Into<String>, safety: LinkSafety) -> Self {
        Self {
            url: url.into(),
            safety,
        }
    }
}

/// Handles a validated link press from markdown: secure links open via the
/// platform handler, insecure links are staged for explicit confirmation.
pub fn handle_link(pending: &mut Option<PendingLink>, href: &str, safety: LinkSafety, tx: &mut Tx) {
    match safety {
        LinkSafety::Secure => {
            let _ = tx.open_url(href);
            *pending = None;
        }
        LinkSafety::Insecure => {
            *pending = Some(PendingLink::new(href, safety));
        }
    }
}

/// Confirms a staged insecure link by opening it.
pub fn confirm_link(pending: &mut Option<PendingLink>, tx: &mut Tx) {
    if let Some(link) = pending.take() {
        let _ = tx.open_url(&link.url);
    }
}

/// Dismisses a staged insecure link without opening it.
pub fn dismiss_link(pending: &mut Option<PendingLink>) {
    *pending = None;
}
