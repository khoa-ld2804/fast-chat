//! Local corpus query execution, scoping and scope counts.

use crate::model::{
    GlobalSearchScope, ScopeCounts, SearchDocument, SearchFilter, SearchKind, SearchMode,
    SearchResult,
};
use crate::query::parse_query;

use super::format::to_result;
use super::index::{LocalSearchOptions, SearchIndex};
use super::scoring::score_doc;

fn apply_filter(doc: &SearchDocument, filter: &SearchFilter) -> bool {
    filter.matches_values(
        doc.room_id.as_deref().unwrap_or(""),
        doc.author_id.as_deref().unwrap_or(""),
        doc.created_at_ms,
        doc.has_attachment,
        doc.workspace_id.as_deref(),
    )
}
/// Rank matching documents for a query. Empty/whitespace queries return [].
pub fn search_index(
    index: &SearchIndex,
    query: &str,
    options: &LocalSearchOptions,
) -> Vec<SearchResult> {
    let parsed = parse_query(query);
    if parsed.clauses.is_empty() || parsed.terms.is_empty() {
        return Vec::new();
    }
    let mut scored = Vec::<(usize, f64)>::new();
    for (idx, indexed) in index.docs.iter().enumerate() {
        let doc = &indexed.doc;
        if !options.scope.includes(doc.kind) || !apply_filter(doc, &options.filter) {
            continue;
        }
        if let Some(score) = score_doc(indexed, &parsed.clauses, options.mode) {
            scored.push((idx, score));
        }
    }
    scored.sort_by(|a, b| {
        b.1.partial_cmp(&a.1)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| index.docs[a.0].doc.id.cmp(&index.docs[b.0].doc.id))
    });
    let limited: &[(usize, f64)] = match options.limit {
        Some(limit) => &scored[..scored.len().min(limit)],
        None => &scored,
    };
    limited
        .iter()
        .map(|(idx, score)| to_result(&index.docs[*idx], &parsed.terms, *score, options.now_ms))
        .collect()
}

/// Local search with strict-all fallback to any-token matches, mirroring the
/// web `searchLegacyResults` behavior (returns [] when nothing matches).
pub fn search_index_with_fallback(
    index: &SearchIndex,
    query: &str,
    options: &LocalSearchOptions,
) -> Vec<SearchResult> {
    let strict = search_index(index, query, options);
    if !strict.is_empty() || options.mode == SearchMode::Any {
        return strict;
    }
    let mut any = options.clone();
    any.mode = SearchMode::Any;
    search_index(index, query, &any)
}

/// Filter already-built results by scope (All returns a clone).
pub fn filter_by_scope<T>(
    results: &[T],
    scope: GlobalSearchScope,
    kind: impl Fn(&T) -> SearchKind,
) -> Vec<T>
where
    T: Clone,
{
    if scope == GlobalSearchScope::All {
        return results.to_vec();
    }
    results
        .iter()
        .filter(|result| scope.includes(kind(result)))
        .cloned()
        .collect()
}

/// Per-scope counts derived from the unscoped local result list.
pub fn scope_counts(results: &[SearchResult]) -> ScopeCounts {
    ScopeCounts::from_results(results)
}
