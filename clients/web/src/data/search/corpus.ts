/* Search corpus facade: re-exports corpus contract and builder for existing imports. */
export {
  SEARCH_DOCUMENT_ROOM_ID,
  SEARCH_DOCUMENT_STORAGE_PREFIX,
  SEARCH_FORUM_ROOM_ID,
  SEARCH_FORUM_STORAGE_PREFIX,
  SEARCH_MOCK_STORAGE_KEY,
  SEARCH_REMOTE_STORAGE_KEY,
  type SearchCorpus,
} from "./corpus-contract.ts";
export { buildSearchCorpusFromStorage } from "./corpus-builder.ts";
