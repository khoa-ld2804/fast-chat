//! Accent/case folding with original byte offsets and highlight parts.

use unicode_normalization::UnicodeNormalization;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HighlightPart {
    pub text: String,
    pub matched: bool,
}

pub(super) struct Folded {
    pub(super) text: String,
    /// Folded byte offset -> original byte start.
    pub(super) starts: Vec<usize>,
    /// Folded byte offset -> original byte end.
    pub(super) ends: Vec<usize>,
}

fn fold_char(c: char) -> Vec<char> {
    // Lowercase first (never re-uppercase), then NFD-decompose and drop
    // combining marks so precomposed Latin letters outside Latin-1 fold too
    // (`CAFÉ` -> `cafe`, `Š` -> `s`, `Ż` -> `z`, `č` -> `c`).
    let mut out: Vec<char> = Vec::new();
    for lower in c.to_lowercase() {
        for decomposed in lower.nfd() {
            if unicode_normalization::char::is_combining_mark(decomposed) {
                continue;
            }
            match decomposed {
                // Letters whose diacritic/stroke is not a canonical NFD
                // decomposition (mirror common client search folding).
                'ø' => out.push('o'),
                'ł' => out.push('l'),
                'đ' | 'ð' => out.push('d'),
                'ħ' => out.push('h'),
                'ı' => out.push('i'),
                'ŋ' => out.push('n'),
                'ŧ' => out.push('t'),
                'æ' => {
                    out.push('a');
                    out.push('e');
                }
                'œ' => {
                    out.push('o');
                    out.push('e');
                }
                other => out.push(other),
            }
        }
    }
    out
}

pub(super) fn fold_with_offsets(input: &str) -> Folded {
    let mut text = String::with_capacity(input.len());
    let mut starts = Vec::with_capacity(input.len());
    let mut ends = Vec::with_capacity(input.len());
    for (offset, ch) in input.char_indices() {
        let end = offset + ch.len_utf8();
        for folded_char in fold_char(ch) {
            let before = text.len();
            text.push(folded_char);
            for _ in before..text.len() {
                starts.push(offset);
                ends.push(end);
            }
        }
    }
    Folded { text, starts, ends }
}

/// Case/accent-insensitive fold used for matching and highlighting.
pub fn fold_text(input: &str) -> String {
    fold_with_offsets(input).text
}
