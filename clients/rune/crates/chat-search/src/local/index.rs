//! Local corpus index construction and search options.

use std::collections::HashMap;

use crate::model::{GlobalSearchScope, SearchDocument, SearchFilter, SearchKind, SearchMode};
use crate::text::fold_text;

#[derive(Debug, Clone, PartialEq)]
pub struct LocalSearchOptions {
    pub mode: SearchMode,
    pub scope: GlobalSearchScope,
    pub filter: SearchFilter,
    /// Maximum ranked rows returned; `None` = all matches (for scope counts).
    pub limit: Option<usize>,
    /// Reference clock used for relative time labels.
    pub now_ms: i64,
}

impl Default for LocalSearchOptions {
    fn default() -> Self {
        Self {
            mode: SearchMode::All,
            scope: GlobalSearchScope::All,
            filter: SearchFilter::default(),
            limit: None,
            now_ms: 0,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub(super) struct IndexedDoc {
    pub(super) doc: SearchDocument,
    pub(super) title: String,
    pub(super) body: String,
    pub(super) snippet: String,
    pub(super) tags: String,
    pub(super) keywords: String,
    pub(super) meta: String,
}

/// Pre-folded local corpus index (deterministic, serializable source docs).
#[derive(Debug, Clone, Default)]
pub struct SearchIndex {
    pub(super) docs: Vec<IndexedDoc>,
}

impl SearchIndex {
    pub fn from_documents(documents: impl IntoIterator<Item = SearchDocument>) -> Self {
        let mut seen = HashMap::<String, ()>::new();
        let mut docs = Vec::new();
        for doc in documents {
            if doc.id.is_empty() || seen.insert(doc.id.clone(), ()).is_some() {
                continue;
            }
            if doc.kind == SearchKind::Message && doc.body.trim().is_empty() && !doc.has_attachment
            {
                // Still indexable if title/room matters? Messages with empty
                // text have no content; keep them out like the web corpus.
                continue;
            }
            docs.push(IndexedDoc {
                title: fold_text(&doc.title),
                body: fold_text(&doc.body),
                snippet: fold_text(doc.snippet.as_deref().unwrap_or("")),
                tags: fold_text(&doc.tags.join(" ")),
                keywords: fold_text(doc.keyword.as_deref().unwrap_or("")),
                meta: fold_text(
                    [
                        doc.meta.as_deref().unwrap_or(""),
                        doc.room_label.as_deref().unwrap_or(""),
                        doc.author_name.as_deref().unwrap_or(""),
                    ]
                    .iter()
                    .filter(|part| !part.is_empty())
                    .copied()
                    .collect::<Vec<_>>()
                    .join(" ")
                    .as_str(),
                ),
                doc,
            });
        }
        Self { docs }
    }

    pub fn documents(&self) -> impl Iterator<Item = &SearchDocument> {
        self.docs.iter().map(|d| &d.doc)
    }

    pub fn len(&self) -> usize {
        self.docs.len()
    }

    pub fn is_empty(&self) -> bool {
        self.docs.is_empty()
    }
}

/// Build a deterministic index from searchable documents, deduping ids.
pub fn build_search_index(documents: impl IntoIterator<Item = SearchDocument>) -> SearchIndex {
    SearchIndex::from_documents(documents)
}
