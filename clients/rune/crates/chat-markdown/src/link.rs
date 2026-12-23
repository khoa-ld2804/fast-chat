use crate::ast::{LinkClassification, LinkSafety};
use crate::util::{head_at, tail_at};

/// Fixed 25-entry emoji shortcode map (parity with `core/documents/markdown.ts`).
const EMOJI: &[(&str, &str)] = &[
    ("smile", "😄"),
    ("heart", "❤️"),
    ("fire", "🔥"),
    ("tada", "🎉"),
    ("rocket", "🚀"),
    ("thumbsup", "👍"),
    ("+1", "👍"),
    ("thumbsdown", "👎"),
    ("-1", "👎"),
    ("eyes", "👀"),
    ("thinking", "🤔"),
    ("cry", "😢"),
    ("laugh", "😂"),
    ("sob", "😭"),
    ("wink", "😉"),
    ("wave", "👋"),
    ("clap", "👏"),
    ("pray", "🙏"),
    ("100", "💯"),
    ("check", "✅"),
    ("x", "❌"),
    ("warning", "⚠️"),
    ("star", "⭐"),
    ("sparkles", "✨"),
    ("wave_hello", "👋"),
];

pub(crate) fn emoji_for(shortcode: &str) -> Option<&'static str> {
    EMOJI
        .iter()
        .find(|(code, _)| *code == shortcode)
        .map(|(_, emoji)| *emoji)
}
/// Classifies a markdown link target. `http` is allowed but flagged insecure;
/// all other schemes, relative URLs and embedded credentials are blocked.
pub fn classify_link(raw: &str) -> LinkClassification {
    let mut candidate = raw.trim();
    if candidate.len() >= 2 && candidate.starts_with('<') && candidate.ends_with('>') {
        if let Some(inner) = candidate
            .strip_prefix('<')
            .and_then(|s| s.strip_suffix('>'))
        {
            candidate = inner.trim();
        }
    }
    if candidate.is_empty() {
        return LinkClassification::Blocked {
            reason: "invalid_url",
        };
    }
    if candidate
        .chars()
        .any(|c| (c as u32) <= 0x20 || (c as u32) == 0x7f)
    {
        return LinkClassification::Blocked {
            reason: "whitespace",
        };
    }
    if candidate.starts_with("//") {
        return LinkClassification::Blocked {
            reason: "protocol_relative",
        };
    }
    let mut owned = candidate.to_owned();
    if owned
        .get(..4)
        .is_some_and(|prefix| prefix.eq_ignore_ascii_case("www."))
    {
        owned = format!("https://{owned}");
    }
    let Some(colon) = owned.find(':') else {
        return LinkClassification::Blocked { reason: "relative" };
    };
    let scheme = head_at(&owned, colon);
    let scheme_ok = scheme
        .as_bytes()
        .first()
        .is_some_and(|b| b.is_ascii_alphabetic())
        && scheme
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'-' | b'.'));
    if !scheme_ok {
        return LinkClassification::Blocked { reason: "relative" };
    }
    let protocol = scheme.to_ascii_lowercase();
    if protocol != "https" && protocol != "http" {
        return LinkClassification::Blocked {
            reason: "unsupported_scheme",
        };
    }
    let after_scheme = tail_at(&owned, colon + 1);
    let rest = after_scheme.strip_prefix("//").unwrap_or("");
    if rest.is_empty() {
        return LinkClassification::Blocked {
            reason: "invalid_authority",
        };
    }
    let authority_end = rest.find(['/', '?', '#']).unwrap_or(rest.len());
    let authority = head_at(rest, authority_end);
    if authority.is_empty() {
        return LinkClassification::Blocked {
            reason: "invalid_authority",
        };
    }
    if authority.contains('@') {
        return LinkClassification::Blocked {
            reason: "embedded_credentials",
        };
    }
    let (host, port, ipv6_literal) = if let Some(inner) = authority.strip_prefix('[') {
        let Some((host, tail)) = inner.split_once(']') else {
            return LinkClassification::Blocked {
                reason: "invalid_url",
            };
        };
        let port = if let Some(p) = tail.strip_prefix(':') {
            Some(p)
        } else if tail.is_empty() {
            None
        } else {
            return LinkClassification::Blocked {
                reason: "invalid_url",
            };
        };
        (host, port, true)
    } else if let Some((host, port)) = authority.rsplit_once(':') {
        if port.contains(':') {
            return LinkClassification::Blocked {
                reason: "invalid_url",
            };
        }
        (host, Some(port), false)
    } else {
        (authority, None, false)
    };
    if ipv6_literal {
        if host.parse::<std::net::Ipv6Addr>().is_err() {
            return LinkClassification::Blocked {
                reason: "invalid_authority",
            };
        }
    } else if host.is_empty()
        || host.starts_with('.')
        || host.ends_with('.')
        || host.contains("..")
        || !host
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'.'))
    {
        return LinkClassification::Blocked {
            reason: "invalid_authority",
        };
    }
    if let Some(port) = port {
        if port.is_empty()
            || !port.bytes().all(|b| b.is_ascii_digit())
            || port.parse::<u16>().is_err()
        {
            return LinkClassification::Blocked {
                reason: "invalid_url",
            };
        }
    }
    let href = format!("{protocol}://{rest}");
    let safety = if protocol == "https" {
        LinkSafety::Secure
    } else {
        LinkSafety::Insecure
    };
    LinkClassification::Link { href, safety }
}

/// Canonical safety predicate: only classified http/https links are safe.
pub fn is_safe_url(url: &str) -> bool {
    matches!(classify_link(url), LinkClassification::Link { .. })
}
