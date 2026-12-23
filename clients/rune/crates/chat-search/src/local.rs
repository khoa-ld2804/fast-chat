//! Local corpus indexing, ranking, scoped filtering and store-derived docs.
//!
//! Mirrors `clients/web/src/core/search/index.ts` ranking weights and public
//! `SearchResult` shape without DOM/storage dependencies. The native corpus is
//! built from already-loaded rooms/messages/attachments plus directory users.

mod format;
mod index;
mod scoring;
mod search;
mod store;

pub use index::{LocalSearchOptions, SearchIndex, build_search_index};
pub use search::{filter_by_scope, scope_counts, search_index, search_index_with_fallback};
pub use store::{documents_from_store, search_store};

#[cfg(test)]
mod tests;
