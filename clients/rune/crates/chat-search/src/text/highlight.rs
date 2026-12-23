//! Highlight span computation over folded text.

use super::fold::{HighlightPart, fold_with_offsets};
use super::tokens::collect_variants;

fn folded_ranges(text: &str, terms: &[String]) -> Vec<(usize, usize)> {
    let folded = fold_with_offsets(text);
    let variants = collect_variants(terms);
    let mut ranges = Vec::<(usize, usize)>::new();
    for variant in variants {
        if variant.is_empty() || variant.len() > folded.text.len() {
            continue;
        }
        let mut from = 0usize;
        while let Some(rel) = folded.text[from..].find(&variant) {
            let start = from + rel;
            let end = start + variant.len();
            // Guard against slicing through a folded char mapping (should not
            // happen for valid UTF-8 substring matches, but keep it safe).
            if end > folded.starts.len() {
                break;
            }
            let orig_start = folded.starts[start];
            let orig_end = folded.ends[end - 1];
            if orig_start < orig_end
                && text.is_char_boundary(orig_start)
                && text.is_char_boundary(orig_end)
            {
                ranges.push((orig_start, orig_end));
            }
            from = start + variant.chars().next().map(char::len_utf8).unwrap_or(1);
            if from >= folded.text.len() {
                break;
            }
            while from < folded.text.len() && !folded.text.is_char_boundary(from) {
                from += 1;
            }
        }
    }
    merge_ranges(ranges)
}

fn merge_ranges(mut ranges: Vec<(usize, usize)>) -> Vec<(usize, usize)> {
    ranges.sort();
    let mut merged: Vec<(usize, usize)> = Vec::with_capacity(ranges.len());
    for (start, end) in ranges {
        if let Some(last) = merged.last_mut()
            && start <= last.1
        {
            last.1 = last.1.max(end);
            continue;
        }
        merged.push((start, end));
    }
    merged
}

/// Splits text into plain/marked parts for every query term. Matching is
/// case/accent-insensitive; overlaps and adjacent hits merge into one mark.
pub fn highlight_parts(text: &str, terms: &[String]) -> Vec<HighlightPart> {
    if text.is_empty() {
        return Vec::new();
    }
    let ranges = folded_ranges(text, terms);
    if ranges.is_empty() {
        return vec![HighlightPart {
            text: text.to_owned(),
            matched: false,
        }];
    }
    let mut parts = Vec::with_capacity(ranges.len() * 2 + 1);
    let mut cursor = 0usize;
    for (start, end) in ranges {
        if start > cursor {
            parts.push(HighlightPart {
                text: text[cursor..start].to_owned(),
                matched: false,
            });
        }
        parts.push(HighlightPart {
            text: text[start..end].to_owned(),
            matched: true,
        });
        cursor = end;
    }
    if cursor < text.len() {
        parts.push(HighlightPart {
            text: text[cursor..].to_owned(),
            matched: false,
        });
    }
    parts
}

/// Byte ranges in `text` that match any query term, merged and sorted.
/// Suitable for `El::highlight_texts` / `TextHighlight`.
pub fn highlight_ranges(text: &str, terms: &[String]) -> Vec<(usize, usize)> {
    folded_ranges(text, terms)
}
