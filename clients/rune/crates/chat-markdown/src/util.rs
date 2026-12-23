/// Byte-slicing helpers that never panic on non-char-boundary indices.
pub(crate) fn tail_at(s: &str, at: usize) -> &str {
    s.get(at..).unwrap_or("")
}

pub(crate) fn head_at(s: &str, end: usize) -> &str {
    s.get(..end).unwrap_or("")
}

pub(crate) fn span_at(s: &str, start: usize, end: usize) -> &str {
    if start <= end {
        s.get(start..end).unwrap_or("")
    } else {
        ""
    }
}

/// Escape markdown metacharacters for literal text insertion (e.g. clipboard
/// paste into source mode). Keeps line breaks intact.
pub fn escape_markdown(source: &str) -> String {
    let mut out = String::with_capacity(source.len());
    for ch in source.chars() {
        if "\\`*_{}[]()#+-.!~|<>".contains(ch) {
            out.push('\\');
        }
        out.push(ch);
    }
    out
}

/// Minimal HTML escaping helper (parity with web `escapeHtml`); Rune output is
/// not HTML, but previews/tooltips/tests use this for plain-text safety.
pub fn escape_html(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for ch in raw.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(ch),
        }
    }
    out
}
