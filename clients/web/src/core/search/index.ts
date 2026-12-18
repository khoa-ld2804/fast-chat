/* Pure global search index, ranking and scope helpers. No Qwik/DOM/storage. */

import type { ChatSearchResultView, ChatUser } from "../chat/types.ts";
import {
  foldText,
  makeSnippet,
  termVariants,
  tokenizeQuery,
} from "./text.ts";
import type {
  GlobalSearchScope,
  IndexedSearchDocument,
  ScopeCounts,
  SearchDocument,
  SearchIndex,
  SearchKind,
  SearchOptions,
  SearchResult,
  SearchScopeOption,
} from "./types.ts";

export * from "./types.ts";
export {
  foldText,
  highlightParts,
  makeSnippet,
  plainTextFromMarkdown,
  termVariants,
  tokenizeQuery,
} from "./text.ts";

export const SEARCH_SCOPES: readonly SearchScopeOption[] = [
  { id: "all", label: "Everything", hint: "Everything in the workspace" },
  { id: "messages", label: "Messages", hint: "Messages, forum posts and comments" },
  { id: "files", label: "Files", hint: "Attachments and documents" },
  { id: "people", label: "People", hint: "Members and their profiles" },
  { id: "rooms", label: "Rooms", hint: "Channels, DMs, forums and docs" },
];

export const SEARCH_SCOPE_IDS: readonly GlobalSearchScope[] = SEARCH_SCOPES.map(
  (scope) => scope.id,
);

const ALL_SCOPE_IDS: readonly GlobalSearchScope[] = ["all", "messages", "files", "people", "rooms"];

export function isGlobalSearchScope(value: unknown): value is GlobalSearchScope {
  return typeof value === "string" && (SEARCH_SCOPE_IDS as readonly string[]).includes(value);
}

export function searchScopeLabel(scope: GlobalSearchScope): string {
  return SEARCH_SCOPES.find((option) => option.id === scope)?.label ?? "Everything";
}

/** Which result kinds belong to a scope. */
export function scopeIncludes(scope: GlobalSearchScope, kind: SearchKind): boolean {
  switch (scope) {
    case "all":
      return true;
    case "messages":
      return kind === "message" || kind === "forum-post" || kind === "forum-comment";
    case "files":
      return kind === "file" || kind === "document";
    case "people":
      return kind === "person";
    case "rooms":
      return kind === "room";
  }
}

export function filterByScope<T extends { kind: SearchKind }>(
  results: readonly T[],
  scope: GlobalSearchScope,
): T[] {
  if (scope === "all") return [...results];
  return results.filter((result) => scopeIncludes(scope, result.kind));
}

/** Number of hits in each scope (computed from the unscoped match list). */
export function scopeCounts(results: readonly { kind: SearchKind }[]): ScopeCounts {
  const counts: ScopeCounts = { all: results.length, messages: 0, files: 0, people: 0, rooms: 0 };
  for (const result of results) {
    for (const scope of ALL_SCOPE_IDS) {
      if (scope !== "all" && scopeIncludes(scope, result.kind)) counts[scope] += 1;
    }
  }
  return counts;
}

function isWordChar(ch: string | undefined): boolean {
  return ch !== undefined && /[a-z0-9]/.test(ch);
}

function hasBoundary(field: string, term: string): boolean {
  let from = 0;
  while (from <= field.length - term.length) {
    const index = field.indexOf(term, from);
    if (index < 0) return false;
    const before = index > 0 ? field[index - 1] : undefined;
    const after = field[index + term.length];
    if (!isWordChar(before) && !isWordChar(after)) return true;
    from = index + 1;
  }
  return false;
}

function fieldScore(field: string, variants: readonly string[], base: number): number {
  if (!field) return 0;
  let best = 0;
  for (const variant of variants) {
    if (!variant || !field.includes(variant)) continue;
    let score = base;
    if (hasBoundary(field, variant)) score += Math.max(2, Math.round(base * 0.25));
    if (field.trim() === variant) score += base;
    if (score > best) best = score;
  }
  return best;
}

function foldDocument(doc: SearchDocument): IndexedSearchDocument {
  return {
    doc,
    titleFolded: foldText(doc.title),
    bodyFolded: foldText(doc.body),
    snippetFolded: foldText(doc.snippet ?? ""),
    tagsFolded: foldText((doc.tags ?? []).join(" ")),
    keywordsFolded: foldText((doc.keywords ?? []).join(" ")),
    metaFolded: foldText(
      [doc.meta ?? "", doc.roomLabel ?? "", doc.authorName ?? ""].filter(Boolean).join(" "),
    ),
  };
}

/** Builds a deterministic, serializable index from searchable documents. */
export function buildSearchIndex(documents: readonly SearchDocument[]): SearchIndex {
  const seen: Record<string, true> = {};
  const indexed: IndexedSearchDocument[] = [];
  for (const doc of documents) {
    if (!doc || typeof doc.id !== "string" || !doc.id || seen[doc.id]) continue;
    seen[doc.id] = true;
    indexed.push(foldDocument(doc));
  }
  return { documents: indexed };
}

function scoreDocument(document: IndexedSearchDocument, tokens: readonly string[], mode: "all" | "any"): number | null {
  const perTokenVariants = tokens.map((token) => termVariants(token));
  let matched = 0;
  let score = 0;

  for (const variants of perTokenVariants) {
    const title = fieldScore(document.titleFolded, variants, 34);
    const tags = fieldScore(document.tagsFolded, variants, 22);
    const keywords = fieldScore(document.keywordsFolded, variants, 16);
    const meta = fieldScore(document.metaFolded, variants, 14);
    const body = fieldScore(document.bodyFolded, variants, 10);
    const snippet = document.doc.snippet ? fieldScore(document.snippetFolded, variants, 10) : 0;
    const best = Math.max(title, tags, keywords, meta, body, snippet);
    if (best > 0) {
      matched += 1;
      score += best;
    }
  }

  if (mode === "all" ? matched < tokens.length : matched === 0) return null;

  const phrase = tokens.join(" ");
  if (document.titleFolded.trim() === phrase) score += 48;
  else if (tokens.length > 1) {
    if (document.tagsFolded.includes(phrase)) score += 34;
    if (document.bodyFolded.includes(phrase)) score += 22;
    if (document.titleFolded.includes(phrase)) score += 18;
    if (document.metaFolded.includes(phrase)) score += 14;
  }

  return Math.round(score * 100) / 100;
}

const FILE_KIND_LABELS: Record<string, string> = {
  image: "Image",
  file: "File",
  voice: "Voice note",
};

const ROOM_KIND_LABELS: Record<string, string> = {
  text: "Channel",
  voice: "Voice room",
  dm: "Direct message",
  forum: "Forum",
  document: "Document",
};

function defaultMeta(doc: SearchDocument): string {
  const room = doc.roomLabel ?? "";
  switch (doc.kind) {
    case "file":
      return [room, FILE_KIND_LABELS[doc.fileKind ?? "file"] ?? "File"].filter(Boolean).join(" · ");
    case "forum-comment":
      return [room, "Comment"].filter(Boolean).join(" · ");
    case "document":
      return [room, "Document"].filter(Boolean).join(" · ");
    case "person":
      return doc.roomLabel || doc.authorName || "Person";
    case "room":
      return ROOM_KIND_LABELS[doc.roomKind ?? "text"] ?? "Room";
    default:
      return room;
  }
}

function toResult(
  document: IndexedSearchDocument,
  tokens: readonly string[],
  score: number,
): SearchResult {
  const doc = document.doc;
  const baseSnippet = doc.snippet ?? doc.body ?? "";
  const snippet = baseSnippet ? makeSnippet(baseSnippet, tokens) : "";
  const result: SearchResult = {
    id: doc.id,
    kind: doc.kind,
    title: doc.title,
    snippet,
    meta: doc.meta ?? defaultMeta(doc),
    score,
    terms: tokens,
    roomId: doc.roomId ?? "",
    roomLabel: doc.roomLabel ?? "",
    authorId: doc.authorId ?? "",
    text: doc.text ?? (doc.kind === "message" ? doc.body : ""),
    time: doc.time ?? "",
  };
  if (doc.authorName) result.authorName = doc.authorName;
  if (doc.fileKind) result.fileKind = doc.fileKind;
  if (doc.roomKind) result.roomKind = doc.roomKind;
  if (doc.tags && doc.tags.length > 0) result.tags = [...doc.tags];
  return result;
}

/** Ranks matching documents for a query. Empty/whitespace queries return []. */
export function searchIndex(index: SearchIndex, query: string, options: SearchOptions = {}): SearchResult[] {
  const tokens = tokenizeQuery(query);
  if (tokens.length === 0) return [];
  const mode = options.mode ?? "all";
  const scope = options.scope ?? "all";
  const scored: Array<{ document: IndexedSearchDocument; score: number }> = [];
  for (const document of index.documents) {
    if (!scopeIncludes(scope, document.doc.kind)) continue;
    const score = scoreDocument(document, tokens, mode);
    if (score === null) continue;
    scored.push({ document, score });
  }
  scored.sort((a, b) => b.score - a.score || a.document.doc.id.localeCompare(b.document.doc.id));
  const limited =
    options.limit === undefined ? scored : scored.slice(0, Math.max(0, Math.floor(options.limit)));
  return limited.map(({ document, score }) => toResult(document, tokens, score));
}

/* ------------------------------------------------------------------ */
/* Legacy `ChatSearchResultView[]` adapter (for incremental wiring)    */
/* ------------------------------------------------------------------ */

export function buildLegacySearchIndex(
  results: readonly ChatSearchResultView[],
  users: Record<string, ChatUser>,
): SearchIndex {
  return buildSearchIndex(
    results.map((result): SearchDocument => {
      const author = users[result.authorId];
      return {
        id: result.id,
        kind: "message",
        title: author?.name ?? "Unknown member",
        body: result.text,
        text: result.text,
        meta: result.roomLabel,
        roomId: result.roomId,
        roomLabel: result.roomLabel,
        authorId: result.authorId,
        authorName: author?.name,
        time: result.time,
        keywords: [author?.handle ?? ""].filter(Boolean),
      };
    }),
  );
}

/**
 * Searches legacy message results: all query tokens first, then falls back to
 * any-token matches (preserving the old partial-match behavior) but returns []
 * when nothing actually matches, so the no-results state can render.
 */
export function searchLegacyResults(
  results: readonly ChatSearchResultView[],
  query: string,
  users: Record<string, ChatUser>,
  options: Pick<SearchOptions, "limit"> = {},
): SearchResult[] {
  if (tokenizeQuery(query).length === 0) return [];
  const index = buildLegacySearchIndex(results, users);
  const strict = searchIndex(index, query, { limit: options.limit });
  if (strict.length > 0) return strict;
  return searchIndex(index, query, { mode: "any", limit: options.limit });
}
