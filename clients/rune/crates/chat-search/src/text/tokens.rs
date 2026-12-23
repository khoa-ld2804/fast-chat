//! Query tokenization and plural term variants.

use super::fold::fold_text;

fn is_edge_punct(c: char) -> bool {
    matches!(
        c,
        '[' | '('
            | '{'
            | '"'
            | '\''
            | '“'
            | '”'
            | '‘'
            | '’'
            | '…'
            | '。'
            | '、'
            | '「'
            | '」'
            | '『'
            | '』'
            | '（'
            | '）'
            | '【'
            | '】'
    )
}

fn is_trailing_punct(c: char) -> bool {
    matches!(
        c,
        ']' | ')'
            | '}'
            | '"'
            | '\''
            | '“'
            | '”'
            | '‘'
            | '’'
            | ','
            | '.'
            | ';'
            | ':'
            | '!'
            | '?'
            | '…'
            | '。'
            | '、'
            | '！'
            | '？'
            | '）'
            | '】'
            | '」'
            | '』'
    )
}

/// Normalizes a raw query into unique folded tokens. Leading `#`/`@` routing
/// sigils and trailing punctuation are ignored so `#design` and `design,`
/// match the same content. CJK runs without spaces stay single tokens (the
/// backend tokenizes Japanese via Lindera; local matching uses substrings).
pub fn tokenize_query(query: &str) -> Vec<String> {
    if query.is_empty() {
        return Vec::new();
    }
    let folded = fold_text(query);
    let mut seen = Vec::<String>::new();
    for raw in folded.split_whitespace() {
        let token = raw
            .trim_start_matches(['#', '@'])
            .trim_matches(|c: char| is_edge_punct(c) || is_trailing_punct(c));
        if token.is_empty() || seen.iter().any(|existing| existing == token) {
            continue;
        }
        seen.push(token.to_owned());
    }
    seen
}

/// Base token plus light plural variants ("tokens" also matches "token").
pub fn term_variants(term: &str) -> Vec<String> {
    let base = fold_text(term).trim().to_owned();
    if base.is_empty() {
        return Vec::new();
    }
    let char_len = base.chars().count();
    let mut variants = vec![base.clone()];
    if char_len > 3
        && base.ends_with('s')
        && let Some(stripped) = base.strip_suffix('s')
    {
        variants.push(stripped.to_owned());
    }
    if char_len > 4
        && base.ends_with("ies")
        && let Some(stripped) = base.strip_suffix("ies")
    {
        variants.push(format!("{stripped}y"));
    }
    if char_len > 4
        && base.ends_with("es")
        && let Some(stripped) = base.strip_suffix("es")
    {
        variants.push(stripped.to_owned());
    }
    variants.retain(|v| !v.is_empty());
    variants.sort();
    variants.dedup();
    // Keep the base first for deterministic callers.
    if let Some(pos) = variants.iter().position(|v| v == &base) {
        variants.swap(0, pos);
    }
    variants
}

pub(super) fn collect_variants(terms: &[String]) -> Vec<String> {
    let mut out = Vec::<String>::new();
    for term in terms {
        for token in tokenize_query(term) {
            for variant in term_variants(&token) {
                if !out.iter().any(|existing| existing == &variant) {
                    out.push(variant);
                }
            }
        }
    }
    out
}
