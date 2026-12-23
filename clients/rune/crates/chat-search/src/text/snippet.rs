//! Rune-safe snippet extraction around the first query match.

use crate::model::LOCAL_SNIPPET_RUNES;

use super::fold::fold_with_offsets;
use super::tokens::collect_variants;

/// Builds a single-line snippet around the first query hit, collapsing
/// whitespace and adding ellipses only where text was cut. `max_runes` counts
/// Unicode scalar values, so Japanese/emoji are never split mid-character.
pub fn make_snippet(raw: &str, terms: &[String], max_runes: usize) -> String {
    let text: String = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    if text.is_empty() {
        return String::new();
    }
    let chars: Vec<char> = text.chars().collect();
    if chars.len() <= max_runes || max_runes == 0 {
        return text;
    }

    let folded = fold_with_offsets(&text);
    let variants = collect_variants(terms);
    let mut hit_byte: Option<(usize, usize)> = None;
    'variants: for variant in &variants {
        if variant.is_empty() {
            continue;
        }
        let mut from = 0usize;
        while let Some(rel) = folded.text[from..].find(variant) {
            let start = from + rel;
            let end = start + variant.len();
            if end <= folded.ends.len() {
                let orig_start = folded.starts[start];
                let orig_end = folded.ends[end - 1];
                let char_start = text[..orig_start].chars().count();
                let char_end = text[..orig_end].chars().count();
                hit_byte = Some((char_start, char_end));
                break 'variants;
            }
            from = start + 1;
            if from >= folded.text.len() {
                break;
            }
            while from < folded.text.len() && !folded.text.is_char_boundary(from) {
                from += 1;
            }
        }
    }
    let (hit_start, _hit_end) = hit_byte.unwrap_or((0, 0));

    // Window in runes around the hit (start of the hit lands at ~40%).
    let target = (max_runes * 2) / 5;
    let mut start = hit_start.saturating_sub(target);
    let mut end = (start + max_runes).min(chars.len());
    if end == chars.len() {
        start = end.saturating_sub(max_runes);
    }
    if start > 0 {
        // Snap start forward to the next word boundary when close.
        if let Some(pos) =
            (start..end.min(start + max_runes / 5)).find(|&i| chars[i].is_whitespace())
        {
            start = pos + 1;
        }
    }
    if end < chars.len() {
        let min_keep = start + (max_runes * 55) / 100;
        if let Some(pos) = (min_keep..end).rev().find(|&i| chars[i].is_whitespace()) {
            end = pos;
        }
    }
    while start < end && chars[start].is_whitespace() {
        start += 1;
    }
    while end > start && chars[end - 1].is_whitespace() {
        end -= 1;
    }
    let slice: String = chars[start..end].iter().collect();
    format!(
        "{}{}{}",
        if start > 0 { "…" } else { "" },
        slice,
        if end < chars.len() { "…" } else { "" }
    )
}

/// Convenience wrapper using the web-local 150-rune window.
pub fn make_local_snippet(raw: &str, terms: &[String]) -> String {
    make_snippet(raw, terms, LOCAL_SNIPPET_RUNES)
}
