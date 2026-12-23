//! Field and document scoring for local corpus ranking.

use crate::model::SearchMode;
use crate::query::QueryClause;
use crate::text::term_variants;

use super::index::IndexedDoc;

fn is_word_char(c: char) -> bool {
    c.is_alphanumeric() || c == '_'
}

fn has_boundary(field: &str, needle: &str) -> bool {
    if needle.is_empty() {
        return false;
    }
    let mut from = 0usize;
    while let Some(rel) = field[from..].find(needle) {
        let index = from + rel;
        let before = field[..index].chars().next_back();
        let after = field[index + needle.len()..].chars().next();
        if !before.is_some_and(is_word_char) && !after.is_some_and(is_word_char) {
            return true;
        }
        from = index + 1;
        while from < field.len() && !field.is_char_boundary(from) {
            from += 1;
        }
        if from >= field.len() {
            break;
        }
    }
    false
}

fn field_score(field: &str, variants: &[String], base: f64) -> f64 {
    if field.is_empty() {
        return 0.0;
    }
    let mut best = 0.0f64;
    for variant in variants {
        if variant.is_empty() || !field.contains(variant.as_str()) {
            continue;
        }
        let mut score = base;
        if has_boundary(field, variant) {
            score += (base * 0.25).round().max(2.0);
        }
        if field.trim() == variant {
            score += base;
        }
        if score > best {
            best = score;
        }
    }
    best
}

fn best_field(doc: &IndexedDoc, variants: &[String]) -> f64 {
    let title = field_score(&doc.title, variants, 34.0);
    let tags = field_score(&doc.tags, variants, 22.0);
    let keywords = field_score(&doc.keywords, variants, 16.0);
    let meta = field_score(&doc.meta, variants, 14.0);
    let body = field_score(&doc.body, variants, 10.0);
    let snippet = if doc.doc.snippet.is_some() {
        field_score(&doc.snippet, variants, 10.0)
    } else {
        0.0
    };
    title
        .max(tags)
        .max(keywords)
        .max(meta)
        .max(body)
        .max(snippet)
}

fn best_phrase_field(doc: &IndexedDoc, phrase: &str) -> f64 {
    let variants = [phrase.to_owned()];
    // Phrase matches must occur contiguously; the boundary/whole-field bonus
    // in `field_score` applies to the phrase as a unit.
    let mut best = field_score(&doc.title, &variants, 34.0);
    for (field, base) in [
        (&doc.tags, 22.0),
        (&doc.keywords, 16.0),
        (&doc.meta, 14.0),
        (&doc.body, 10.0),
    ] {
        best = best.max(field_score(field, &variants, base));
    }
    if doc.doc.snippet.is_some() {
        best = best.max(field_score(&doc.snippet, &variants, 10.0));
    }
    best
}

pub(super) fn score_doc(
    doc: &IndexedDoc,
    clauses: &[QueryClause],
    mode: SearchMode,
) -> Option<f64> {
    if clauses.is_empty() {
        return None;
    }
    let mut matched = 0usize;
    let mut score = 0.0f64;
    for clause in clauses {
        match clause {
            QueryClause::Keyword(token) => {
                let variants = term_variants(token);
                let best = best_field(doc, &variants);
                if best > 0.0 {
                    matched += 1;
                    score += best;
                }
            }
            QueryClause::Phrase(phrase) => {
                let best = best_phrase_field(doc, phrase);
                if best > 0.0 {
                    matched += 1;
                    score += best;
                }
            }
        }
    }
    let accepted = match mode {
        SearchMode::All => matched == clauses.len(),
        SearchMode::Any => matched > 0,
    };
    if !accepted {
        return None;
    }

    // Phrase bonus mirrors the web index (`tokens.join(" ")`).
    let phrase = clauses
        .iter()
        .filter_map(|c| match c {
            QueryClause::Keyword(t) => Some(t.as_str()),
            QueryClause::Phrase(_) => None,
        })
        .collect::<Vec<_>>()
        .join(" ");
    if !phrase.is_empty() {
        let token_count = clauses.len();
        if doc.title.trim() == phrase {
            score += 48.0;
        } else if token_count > 1 {
            if doc.tags.contains(&phrase) {
                score += 34.0;
            }
            if doc.body.contains(&phrase) {
                score += 22.0;
            }
            if doc.title.contains(&phrase) {
                score += 18.0;
            }
            if doc.meta.contains(&phrase) {
                score += 14.0;
            }
        }
    }
    Some(score)
}
