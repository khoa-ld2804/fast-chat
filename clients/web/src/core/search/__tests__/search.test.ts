/* Core global search tests — Node's built-in test runner (native TS stripping). */

import assert from "node:assert/strict";
import test from "node:test";
import {
  SEARCH_SCOPES,
  buildSearchIndex,
  filterByScope,
  foldText,
  highlightParts,
  isGlobalSearchScope,
  makeSnippet,
  plainTextFromMarkdown,
  scopeCounts,
  scopeIncludes,
  searchIndex,
  searchLegacyResults,
  searchScopeLabel,
  termVariants,
  tokenizeQuery,
} from "../index.ts";
import type { ChatSearchResultView, ChatUser } from "../../chat/types.ts";
import type { SearchDocument } from "../types.ts";

const DOCS: SearchDocument[] = [
  {
    id: "m-1",
    kind: "message",
    title: "Maya Chen",
    body: "The rail uses surface-0 now; hover stays quiet.",
    meta: "#design",
    roomId: "design",
    roomLabel: "#design",
    authorId: "maya",
    authorName: "Maya Chen",
    time: "Today · 09:02",
  },
  {
    id: "m-2",
    kind: "message",
    title: "Theo Lindqvist",
    body: "Split --surface-3 before we freeze; tokens should stay calm.",
    meta: "#design",
    roomId: "design",
    roomLabel: "#design",
    authorId: "theo",
    authorName: "Theo Lindqvist",
    time: "Today · 09:12",
  },
  {
    id: "post-1",
    kind: "forum-post",
    title: "Design tokens: one step deeper",
    body: "Secondary panels now share one deeper surface step.",
    meta: "#design-review",
    roomId: "design-review",
    roomLabel: "#design-review",
    authorId: "maya",
    authorName: "Maya Chen",
    time: "2h ago",
    tags: ["tokens", "type"],
  },
  {
    id: "post-2",
    kind: "forum-post",
    title: "Keyboard-first quick switcher",
    body: "How nested replies feel at 390px.",
    meta: "#design-review",
    roomId: "design-review",
    roomLabel: "#design-review",
    authorId: "jonas",
    authorName: "Jonas Berg",
    time: "45m ago",
  },
  {
    id: "fc-1",
    kind: "forum-comment",
    title: "Jonas Berg",
    body: "Reads much calmer at 1440. Does it hold up at 390?",
    meta: "#design-review · Comment",
    roomId: "design-review",
    roomLabel: "#design-review",
    authorId: "jonas",
    authorName: "Jonas Berg",
    time: "1h ago",
  },
  {
    id: "doc-1",
    kind: "document",
    title: "Design system notes",
    body: "One accent per view; compact density trims spacing.",
    meta: "#design-notes · Document",
    roomId: "design-notes",
    roomLabel: "#design-notes",
    authorId: "maya",
    authorName: "Maya Chen",
    time: "12m ago",
  },
  {
    id: "att-1",
    kind: "file",
    title: "contrast-audit.csv",
    body: "Shared in #design by Maya Chen",
    meta: "#design · File",
    roomId: "design",
    roomLabel: "#design",
    authorId: "maya",
    authorName: "Maya Chen",
    time: "09:20",
    fileKind: "file",
  },
  {
    id: "att-2",
    kind: "file",
    title: "badge-motion-study.png",
    body: "Shared in #design by Sofia Almeida",
    meta: "#design · Image",
    roomId: "design",
    roomLabel: "#design",
    authorId: "sofia",
    authorName: "Sofia Almeida",
    time: "09:23",
    fileKind: "image",
  },
  {
    id: "person-maya",
    kind: "person",
    title: "Maya Chen",
    body: "Design systems",
    meta: "@maya",
    roomId: "dm-maya",
    roomLabel: "#dm-maya",
    authorId: "maya",
    authorName: "Maya Chen",
    keywords: ["maya", "mc"],
  },
  {
    id: "person-inés",
    kind: "person",
    title: "Inés Duarte",
    body: "Research",
    meta: "@ines",
    roomId: "dm-ines",
    roomLabel: "#dm-ines",
    authorId: "ines",
    authorName: "Inés Duarte",
    keywords: ["ines"],
  },
  {
    id: "room-design",
    kind: "room",
    title: "design",
    body: "Design system, critique, and interface craft",
    meta: "Channel",
    roomId: "design",
    roomLabel: "#design",
    roomKind: "text",
  },
];

const INDEX = buildSearchIndex(DOCS);

test("tokenizeQuery folds case, accents, sigils and punctuation", () => {
  assert.deepEqual(tokenizeQuery("  #Design, TOKENS  tokens "), ["design", "tokens"]);
  assert.deepEqual(tokenizeQuery("@Inés"), ["ines"]);
  assert.deepEqual(tokenizeQuery("surface-3"), ["surface-3"]);
  assert.deepEqual(tokenizeQuery("   "), []);
  assert.deepEqual(tokenizeQuery("?!"), []);
});

test("foldText and plural variants", () => {
  assert.equal(foldText("Inés Café"), "ines cafe");
  assert.deepEqual(termVariants("tokens"), ["tokens", "token"]);
  assert.deepEqual(termVariants("replies"), ["replies", "replie", "reply", "repli"]);
  assert.deepEqual(termVariants("table"), ["table"]);
});

test("search scopes cover every category with counts", () => {
  assert.deepEqual(
    SEARCH_SCOPES.map((scope) => scope.id),
    ["all", "messages", "files", "people", "rooms"],
  );
  assert.equal(searchScopeLabel("files"), "Files");
  assert.equal(isGlobalSearchScope("people"), true);
  assert.equal(isGlobalSearchScope("bogus"), false);

  const results = searchIndex(INDEX, "maya");
  const counts = scopeCounts(results);
  assert.equal(counts.all, results.length);
  assert.equal(counts.people, 1);
  assert.equal(counts.people + counts.messages + counts.files + counts.rooms, counts.all);
  assert.equal(scopeIncludes("messages", "forum-comment"), true);
  assert.equal(scopeIncludes("files", "document"), true);
  assert.equal(scopeIncludes("files", "message"), false);
});

test("ranks title hits above body hits and stays deterministic", () => {
  const hits = searchIndex(INDEX, "design tokens");
  // Exact phrase title, then tag/body matches; every hit contains both tokens.
  assert.equal(hits[0]?.id, "post-1");
  assert.ok(hits.some((hit) => hit.id === "m-2"));
  // Non-matching or one-token docs are excluded in default `all` mode.
  assert.equal(hits.some((hit) => hit.id === "m-1"), false);
  const again = searchIndex(INDEX, "design tokens");
  assert.deepEqual(
    hits.map((hit) => hit.id),
    again.map((hit) => hit.id),
  );
  // Tied scores break by id for stable rendering.
  const tie = searchIndex(INDEX, "design");
  const stable = searchIndex(INDEX, "design");
  assert.deepEqual(tie.map((hit) => hit.id), stable.map((hit) => hit.id));
});

test("all mode requires every token; any mode tolerates partial matches", () => {
  assert.equal(searchIndex(INDEX, "maya keyboard").length, 0);
  const partial = searchIndex(INDEX, "maya keyboard", { mode: "any" });
  assert.ok(partial.some((hit) => hit.id === "m-1"));
  assert.ok(partial.some((hit) => hit.id === "person-maya"));
  assert.equal(searchIndex(INDEX, "design", { mode: "all" }).length > 0, true);
});

test("matches case, diacritics, plural stems and handles", () => {
  assert.equal(searchIndex(INDEX, "INES").some((hit) => hit.id === "person-inés"), true);
  assert.equal(searchIndex(INDEX, "token").some((hit) => hit.id === "post-1"), true);
  assert.equal(searchIndex(INDEX, "@maya").some((hit) => hit.id === "person-maya"), true);
  assert.equal(searchIndex(INDEX, "audit").some((hit) => hit.id === "att-1"), true);
});

test("scope filtering and limits", () => {
  const people = searchIndex(INDEX, "maya", { scope: "people" });
  assert.deepEqual(people.map((hit) => hit.id), ["person-maya"]);
  const files = searchIndex(INDEX, "design", { scope: "files" });
  assert.ok(files.every((hit) => hit.kind === "document" || hit.kind === "file"));
  const limited = searchIndex(INDEX, "design", { limit: 2 });
  assert.equal(limited.length, 2);
  assert.deepEqual(searchIndex(INDEX, "design", { limit: 0 }), []);
  const filtered = filterByScope(searchIndex(INDEX, "design"), "rooms");
  assert.ok(filtered.every((hit) => hit.kind === "room"));
});

test("empty, unknown, and punctuation-only queries return no matches", () => {
  assert.deepEqual(searchIndex(INDEX, ""), []);
  assert.deepEqual(searchIndex(INDEX, "   "), []);
  assert.deepEqual(searchIndex(INDEX, "zzzz-unfindable"), []);
  assert.deepEqual(searchIndex(INDEX, "?!"), []);
});

test("results expose legacy-compatible fields for workspace wiring", () => {
  const [hit] = searchIndex(INDEX, "contrast audit");
  assert.ok(hit);
  assert.equal(hit.kind, "file");
  assert.equal(hit.roomId, "design");
  assert.equal(hit.roomLabel, "#design");
  assert.equal(hit.authorId, "maya");
  assert.equal(hit.roomLabel, "#design");
  assert.equal(typeof hit.text, "string");
  assert.equal(hit.fileKind, "file");
  assert.equal(hit.meta, "#design · File");
  assert.equal(hit.snippet, "Shared in #design by Maya Chen");
  assert.ok(hit.terms.includes("contrast"));
});

test("buildSearchIndex ignores duplicates and empty ids", () => {
  const index = buildSearchIndex([
    { id: "a", kind: "room", title: "alpha", body: "" },
    { id: "a", kind: "room", title: "overwrite attempt", body: "" },
    { id: "", kind: "room", title: "ignored", body: "" },
  ]);
  assert.equal(index.documents.length, 1);
  assert.equal(index.documents[0]?.doc.title, "alpha");
});

test("legacy results use strict match then partial fallback, never all results", () => {
  const users: Record<string, ChatUser> = {
    maya: { id: "maya", name: "Maya Chen", handle: "maya", presence: "online" },
    theo: { id: "theo", name: "Theo Lindqvist", handle: "theo", presence: "online" },
  };
  const legacy: ChatSearchResultView[] = [
    {
      id: "search-01",
      roomId: "design",
      roomLabel: "#design",
      authorId: "maya",
      text: "The rail uses surface-0 now; the main panel is surface-1.",
      time: "Today · 09:02",
    },
    {
      id: "search-02",
      roomId: "design",
      roomLabel: "#design",
      authorId: "theo",
      text: "Split --surface-3 before we freeze; tokens stay calm.",
      time: "Today · 09:12",
    },
  ];
  const strict = searchLegacyResults(legacy, "surface-0", users);
  assert.deepEqual(strict.map((hit) => hit.id), ["search-01"]);
  assert.equal(strict[0]?.text, legacy[0]?.text);
  // Second token only exists in another message: strict empty → any fallback.
  const any = searchLegacyResults(legacy, "rail tokens", users);
  assert.deepEqual(any.map((hit) => hit.id).sort(), ["search-01", "search-02"]);
  // Nothing matching returns [] (so "Nothing found" renders instead of all rows).
  assert.deepEqual(searchLegacyResults(legacy, "unfindable", users), []);
  assert.deepEqual(searchLegacyResults(legacy, "   ", users), []);
  assert.equal(searchLegacyResults(legacy, "surface", users, { limit: 1 }).length, 1);
});

test("highlightParts maps hits back to original casing/text and merges overlaps", () => {
  const parts = highlightParts("Design tokens: mobile & desktop", ["design", "tokens"]);
  assert.deepEqual(parts, [
    { text: "Design", match: true },
    { text: " ", match: false },
    { text: "tokens", match: true },
    { text: ": mobile & desktop", match: false },
  ]);
  assert.deepEqual(highlightParts("Inés Duarte", ["ines"]), [
    { text: "Inés", match: true },
    { text: " Duarte", match: false },
  ]);
  assert.deepEqual(highlightParts("tokens token", ["tokens"]), [
    { text: "tokens", match: true },
    { text: " ", match: false },
    { text: "token", match: true },
  ]);
  assert.deepEqual(highlightParts("hello", []), [{ text: "hello", match: false }]);
  assert.deepEqual(highlightParts("", ["x"]), []);
  // Regex metacharacters in terms stay literal.
  assert.deepEqual(highlightParts("split --surface-3 before", ["--surface-3"]), [
    { text: "split ", match: false },
    { text: "--surface-3", match: true },
    { text: " before", match: false },
  ]);
  // Overlapping variants merge into one mark.
  assert.deepEqual(highlightParts("tokens", ["tokens", "token"]), [
    { text: "tokens", match: true },
  ]);
});

test("makeSnippet prefers the match and truncates with ellipses", () => {
  assert.equal(makeSnippet("short text", ["short"]), "short text");
  const long = `${"alpha ".repeat(30)}tokens live in the rail surface at the end ${"omega ".repeat(20)}`;
  const snippet = makeSnippet(long, ["tokens"], 80);
  assert.ok(snippet.includes("tokens"));
  assert.ok(snippet.startsWith("…"));
  assert.ok(snippet.endsWith("…"));
  assert.ok(snippet.length <= 84);
  const tail = `${"lorem ipsum ".repeat(30)}needle near the middle ${"omega ".repeat(20)}`;
  const tailSnippet = makeSnippet(tail, ["needle"], 60);
  assert.ok(tailSnippet.includes("needle"));
  assert.ok(tailSnippet.startsWith("…"));
  assert.ok(tailSnippet.endsWith("…"));
  const collapsed = makeSnippet("one\n\n  two   three", ["two"]);
  assert.equal(collapsed, "one two three");
});

test("plainTextFromMarkdown flattens formatting for snippets", () => {
  const plain = plainTextFromMarkdown(
    "## Heading\n\n- **Bold** item\n- [link](https://example.com)\n\n```ts\nconst x = `y`;\n```\n\n> quote",
  );
  assert.ok(plain.includes("Heading"));
  assert.ok(plain.includes("Bold item"));
  assert.ok(plain.includes("link"));
  assert.ok(plain.includes("const x = y;"));
  assert.ok(plain.includes("quote"));
  assert.equal(plain.includes("#"), false);
  assert.equal(plain.includes("**"), false);
  assert.equal(plain.includes("https://"), false);
});
