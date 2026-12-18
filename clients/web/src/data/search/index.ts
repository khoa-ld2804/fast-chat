export {
  useGlobalSearch,
  type GlobalSearchController,
  type UseGlobalSearchOptions,
} from "./qwik.ts";
export {
  buildSearchCorpusFromStorage,
  SEARCH_DOCUMENT_ROOM_ID,
  SEARCH_DOCUMENT_STORAGE_PREFIX,
  SEARCH_FORUM_ROOM_ID,
  SEARCH_FORUM_STORAGE_PREFIX,
  SEARCH_MOCK_STORAGE_KEY,
  SEARCH_REMOTE_STORAGE_KEY,
  type SearchCorpus,
} from "./corpus.ts";
export {
  RECENT_SEARCHES_KEY,
  RECENT_SEARCHES_LIMIT,
  RECENT_SEARCHES_VERSION,
  addRecentSearch,
  clearRecentSearches,
  loadRecentSearches,
  normalizeRecentList,
  normalizeRecentQuery,
  removeRecentSearch,
  restoreRecentSearches,
  saveRecentSearches,
} from "./recent.ts";
