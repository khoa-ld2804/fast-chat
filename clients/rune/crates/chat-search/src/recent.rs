//! Recent search queries: pure normalization + JSON envelope helpers.
//!
//! Integration persists the JSON string under [`RECENT_SEARCHES_KEY`] using
//! its platform storage; state stays deterministic and SSR/platform-safe.

use serde::{Deserialize, Serialize};

pub const RECENT_SEARCHES_KEY: &str = "chat.search.recent.v1";
pub const RECENT_SEARCHES_VERSION: u32 = 1;
pub const RECENT_SEARCHES_LIMIT: usize = 8;
pub const RECENT_QUERY_MAX_CHARS: usize = 120;

#[derive(Debug, Serialize, Deserialize)]
struct RecentEnvelope {
    version: u32,
    items: Vec<String>,
}

/// Trims inner whitespace runs and caps the persisted query length (chars).
pub fn normalize_recent_query(query: &str) -> String {
    let collapsed = query.split_whitespace().collect::<Vec<_>>().join(" ");
    collapsed
        .chars()
        .take(RECENT_QUERY_MAX_CHARS)
        .collect::<String>()
        .trim()
        .to_owned()
}

/// Deduplicates case-insensitively and trims to the limit (newest first).
pub fn normalize_recent_list(items: &[String], limit: usize) -> Vec<String> {
    let mut out = Vec::<String>::new();
    for raw in items {
        let value = normalize_recent_query(raw);
        if value.is_empty() {
            continue;
        }
        let key = value.to_lowercase();
        if out.iter().any(|existing| existing.to_lowercase() == key) {
            continue;
        }
        out.push(value);
        if out.len() >= limit {
            break;
        }
    }
    out
}

/// Restore recent searches from the persisted JSON envelope (also tolerates
/// a bare array of strings); invalid or unknown versions return empty.
pub fn restore_recent_searches(raw: Option<&str>) -> Vec<String> {
    let Some(raw) = raw.filter(|s| !s.is_empty()) else {
        return Vec::new();
    };
    let Ok(value) = serde_json::from_str::<serde_json::Value>(raw) else {
        return Vec::new();
    };
    if let Some(items) = value.as_array() {
        let strings: Vec<String> = items
            .iter()
            .filter_map(|item| item.as_str().map(ToOwned::to_owned))
            .collect();
        return normalize_recent_list(&strings, RECENT_SEARCHES_LIMIT);
    }
    let Some(object) = value.as_object() else {
        return Vec::new();
    };
    if object.get("version").and_then(serde_json::Value::as_u64)
        != Some(RECENT_SEARCHES_VERSION as u64)
    {
        return Vec::new();
    }
    let Some(items) = object.get("items").and_then(serde_json::Value::as_array) else {
        return Vec::new();
    };
    let strings: Vec<String> = items
        .iter()
        .filter_map(|item| item.as_str().map(ToOwned::to_owned))
        .collect();
    normalize_recent_list(&strings, RECENT_SEARCHES_LIMIT)
}

/// Serialize recent searches to the persisted JSON envelope.
pub fn recent_searches_json(items: &[String]) -> String {
    let normalized = normalize_recent_list(items, RECENT_SEARCHES_LIMIT);
    serde_json::to_string(&RecentEnvelope {
        version: RECENT_SEARCHES_VERSION,
        items: normalized,
    })
    .unwrap_or_else(|_| format!("{{\"version\":{RECENT_SEARCHES_VERSION},\"items\":[]}}"))
}

/// Adds a query to the front (or promotes an existing match).
pub fn add_recent_search(items: &[String], query: &str, limit: usize) -> Vec<String> {
    let value = normalize_recent_query(query);
    if value.is_empty() {
        return normalize_recent_list(items, limit);
    }
    let key = value.to_lowercase();
    let mut next = vec![value];
    next.extend(
        items
            .iter()
            .filter(|item| normalize_recent_query(item).to_lowercase() != key)
            .cloned(),
    );
    normalize_recent_list(&next, limit)
}

/// Removes matching queries (case-insensitively after normalization).
pub fn remove_recent_search(items: &[String], query: &str) -> Vec<String> {
    let key = normalize_recent_query(query).to_lowercase();
    normalize_recent_list(
        &items
            .iter()
            .filter(|item| normalize_recent_query(item).to_lowercase() != key)
            .cloned()
            .collect::<Vec<_>>(),
        items.len().max(RECENT_SEARCHES_LIMIT),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_queries_and_lists() {
        assert_eq!(
            normalize_recent_query("  design   tokens \n"),
            "design tokens"
        );
        assert_eq!(
            normalize_recent_query(&"x".repeat(200)).chars().count(),
            120
        );
        let items = vec![
            "design tokens".to_owned(),
            "Design Tokens".to_owned(),
            "  ".to_owned(),
            "日本語 検索".to_owned(),
        ];
        assert_eq!(
            normalize_recent_list(&items, 8),
            vec!["design tokens", "日本語 検索"]
        );
    }

    #[test]
    fn add_promotes_and_limits() {
        let mut items = Vec::new();
        for i in 0..9 {
            items = add_recent_search(&items, &format!("q{i}"), RECENT_SEARCHES_LIMIT);
        }
        assert_eq!(items.len(), 8);
        assert_eq!(items[0], "q8");
        assert!(!items.iter().any(|q| q == "q0"));
        let promoted = add_recent_search(&items, "Q3", RECENT_SEARCHES_LIMIT);
        assert_eq!(promoted[0], "Q3");
        assert_eq!(promoted.len(), 8);
        assert_eq!(
            promoted
                .iter()
                .filter(|q| q.eq_ignore_ascii_case("q3"))
                .count(),
            1
        );
        let removed = remove_recent_search(&promoted, "q3");
        assert!(!removed.iter().any(|q| q.eq_ignore_ascii_case("q3")));
    }

    #[test]
    fn envelope_round_trips_and_rejects_corrupt_data() {
        let items = vec!["design tokens".to_owned()];
        let json = recent_searches_json(&items);
        assert_eq!(
            restore_recent_searches(Some(&json)),
            vec!["design tokens".to_owned()]
        );
        // Bare legacy array is tolerated.
        assert_eq!(
            restore_recent_searches(Some("[\"alpha\", 4, \"alpha\"]")),
            vec!["alpha".to_owned()]
        );
        assert!(restore_recent_searches(Some("{bad")).is_empty());
        assert!(restore_recent_searches(Some("{\"version\":2,\"items\":[\"x\"]}")).is_empty());
        assert!(restore_recent_searches(None).is_empty());
    }
}
