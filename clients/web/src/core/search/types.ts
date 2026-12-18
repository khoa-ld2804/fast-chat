/* Global search domain types. Pure TS — no Qwik, DOM or storage. */

/** Searchable result categories across the workspace. */
export type SearchKind =
  | "message"
  | "forum-post"
  | "forum-comment"
  | "document"
  | "file"
  | "person"
  | "room";

/**
 * Search scopes shown as tabs. Keeps the legacy chat scopes (`all`,
 * `messages`, `files`) and adds the global slices (`people`, `rooms`).
 */
export type GlobalSearchScope = "all" | "messages" | "files" | "people" | "rooms";

export interface SearchScopeOption {
  id: GlobalSearchScope;
  label: string;
  hint: string;
}

export type ScopeCounts = Record<GlobalSearchScope, number>;

/** File subtype drives the tone/icon of attachment results. */
export type SearchFileKind = "image" | "file" | "voice";

/** Room subtype drives the leading glyph of room results. */
export type SearchRoomKind = "text" | "voice" | "dm" | "forum" | "document";

/** A searchable document before indexing. */
export interface SearchDocument {
  id: string;
  kind: SearchKind;
  /** Primary line (author, file name, room, person, post title). */
  title: string;
  /** Secondary text (message text, post/comment body, topic, role). */
  body: string;
  /** Optional explicit base for displayed snippets (defaults to body). */
  snippet?: string;
  tags?: readonly string[];
  /** Extra searchable words not shown (handle, old/current labels). */
  keywords?: readonly string[];
  /** Short secondary label shown next to the title (room, kind, handle). */
  meta?: string;
  roomId?: string;
  roomLabel?: string;
  authorId?: string;
  authorName?: string;
  time?: string;
  fileKind?: SearchFileKind;
  roomKind?: SearchRoomKind;
  /** Legacy-compatible message text. */
  text?: string;
}

/** Pre-folded document stored inside a search index. */
export interface IndexedSearchDocument {
  doc: SearchDocument;
  titleFolded: string;
  bodyFolded: string;
  snippetFolded: string;
  tagsFolded: string;
  keywordsFolded: string;
  metaFolded: string;
}

/**
 * Serializable search index. Plain arrays/objects only so it can live in a
 * Qwik signal/SSR payload without serialization hooks.
 */
export interface SearchIndex {
  documents: readonly IndexedSearchDocument[];
}

/**
 * Ranked global result. Always carries string `roomId`, `roomLabel`,
 * `authorId`, `text` and `time` so it stays assignable to the legacy
 * `ChatSearchResultView` shape for incremental Workspace wiring.
 */
export interface SearchResult {
  id: string;
  kind: SearchKind;
  title: string;
  snippet: string;
  meta: string;
  score: number;
  /** Normalized query tokens used for highlighting. */
  terms: readonly string[];
  roomId: string;
  roomLabel: string;
  authorId: string;
  text: string;
  time: string;
  authorName?: string;
  fileKind?: SearchFileKind;
  roomKind?: SearchRoomKind;
  tags?: readonly string[];
}

export interface SearchOptions {
  /** `all` requires every query token, `any` accepts partial matches. Default `all`. */
  mode?: "all" | "any";
  /** Restrict results to a scope while searching. */
  scope?: GlobalSearchScope;
  limit?: number;
}

export interface HighlightPart {
  text: string;
  match: boolean;
}
