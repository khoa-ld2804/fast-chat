/* Search corpus contract: storage keys, output index shape, and raw snapshot records. */
import type { ChatUser } from "../../core/chat/types.ts";
import type { SearchDocument, SearchIndex } from "../../core/search/types.ts";

export const SEARCH_MOCK_STORAGE_KEY = "chat.mock.api.v1";
export const SEARCH_REMOTE_STORAGE_KEY = "chat.search.remote.v1";
export const SEARCH_FORUM_ROOM_ID = "design-review";
export const SEARCH_DOCUMENT_ROOM_ID = "design-notes";
export const SEARCH_FORUM_STORAGE_PREFIX = "chat.forum.v1.";
export const SEARCH_DOCUMENT_STORAGE_PREFIX = "chat.document.v1.";

export interface SearchCorpus {
  index: SearchIndex;
  users: Record<string, ChatUser>;
  documents: SearchDocument[];
}

export type RawRecord = Record<string, unknown>;

export interface MockSnapshot {
  users: RawRecord;
  rooms: RawRecord[] | null;
  messageList: RawRecord[];
  hasMessages: boolean;
  forumPosts: RawRecord[];
  forumComments: RawRecord[];
  hasForum: boolean;
  documents: RawRecord[];
}
