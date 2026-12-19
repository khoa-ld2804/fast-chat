/* Global search data tests — Node's built-in test runner (native TS stripping). */

import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      context.parentURL &&
      !path.extname(specifier)
    ) {
      const base = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier);
      for (const candidate of [base + ".ts", base + ".tsx", path.join(base, "index.ts")]) {
        if (fs.existsSync(candidate)) return nextResolve(pathToFileURL(candidate).href, context);
      }
    }
    if (specifier.startsWith("~/")) {
      const base = path.join(ROOT, specifier.slice(2));
      const candidates = path.extname(base)
        ? [base]
        : [base + ".ts", base + ".tsx", path.join(base, "index.ts")];
      for (const candidate of candidates) {
        if (fs.existsSync(candidate)) return nextResolve(pathToFileURL(candidate).href, context);
      }
    }
    return nextResolve(specifier, context);
  },
});

const { buildSearchCorpusFromStorage } = await import("../corpus.ts");
const { searchIndex, filterByScope, scopeCounts } = await import("../../../core/search/index.ts");
const {
  RECENT_SEARCHES_KEY,
  addRecentSearch,
  clearRecentSearches,
  loadRecentSearches,
  normalizeRecentList,
  normalizeRecentQuery,
  removeRecentSearch,
  restoreRecentSearches,
  saveRecentSearches,
} = await import("../recent.ts");
const { mergeMessageHitResults, searchResultFromHit } = await import("../hit-results.ts");
const { highlightParts } = await import("../../../core/search/index.ts");

function memoryStorage(initial: Record<string, string> = {}): Storage & { data: Map<string, string> } {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    data,
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => Array.from(data.keys())[index] ?? null,
    removeItem: (key) => {
      data.delete(key);
    },
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

test("recent searches normalize, dedupe, persist, remove and clear", () => {
  assert.equal(normalizeRecentQuery("  design   tokens \n"), "design tokens");
  assert.deepEqual(normalizeRecentList(["Design tokens", "design tokens", " ", "release"]), [
    "Design tokens",
    "release",
  ]);
  assert.deepEqual(restoreRecentSearches("{bad json"), []);
  assert.deepEqual(restoreRecentSearches(JSON.stringify({ version: 9, items: ["x"] })), []);
  assert.deepEqual(restoreRecentSearches(JSON.stringify({ version: 1, items: ["a", "b"] })), ["a", "b"]);

  const storage = memoryStorage();
  assert.deepEqual(loadRecentSearches(storage), []);
  let items = addRecentSearch([], "  design   tokens ", storage);
  assert.deepEqual(items, ["design tokens"]);
  const raw = storage.getItem(RECENT_SEARCHES_KEY);
  assert.ok(raw);
  assert.deepEqual(JSON.parse(raw), { version: 1, items: ["design tokens"] });
  items = addRecentSearch(items, "release", storage);
  assert.deepEqual(items, ["release", "design tokens"]);
  items = addRecentSearch(items, "DESIGN TOKENS", storage);
  assert.deepEqual(items, ["DESIGN TOKENS", "release"]);
  items = removeRecentSearch(items, "release", storage);
  assert.deepEqual(items, ["DESIGN TOKENS"]);
  assert.deepEqual(loadRecentSearches(storage), ["DESIGN TOKENS"]);
  saveRecentSearches(["a", "b"], storage);
  clearRecentSearches(storage);
  assert.equal(storage.getItem(RECENT_SEARCHES_KEY), null);
  // Null storage stays in-memory safe.
  assert.deepEqual(addRecentSearch([], "solo", null), ["solo"]);
});

test("seed corpus finds seeded messages, files, forum posts, docs, people and rooms", () => {
  const corpus = buildSearchCorpusFromStorage(null, Date.parse("2026-12-19T12:00:00Z"));
  const search = (query: string) => searchIndex(corpus.index, query);

  // Seeded forum post + nested reply copy.
  const forum = search("nested replies");
  assert.ok(forum.some((hit) => hit.kind === "forum-post"));
  assert.ok(forum.some((hit) => hit.kind === "forum-comment" || hit.kind === "forum-post"));

  // Seeded document page.
  const docs = search("Q4 launch brief");
  assert.ok(docs.some((hit) => hit.kind === "document"));

  // Seeded attachment file.
  const files = search("contrast audit");
  assert.ok(
    files.some((hit) => hit.kind === "file" && hit.title === "contrast-audit.csv"),
  );

  // Seeded message text.
  const messages = search("rail contrast");
  assert.ok(messages.some((hit) => hit.kind === "message"));

  // Seeded people.
  const people = filterByScope(search("maya chen"), "people");
  assert.equal(people.length, 1);
  assert.equal(people[0]?.title, "Maya Chen");

  // Seeded rooms.
  const rooms = filterByScope(search("design"), "rooms");
  const roomIds = rooms.map((hit) => hit.title);
  assert.ok(roomIds.includes("design"));
  assert.ok(roomIds.includes("design-review"));
  assert.ok(roomIds.includes("design-notes"));

  // Counts partition all hits.
  const counts = scopeCounts(search("design"));
  assert.equal(
    counts.messages + counts.files + counts.people + counts.rooms,
    counts.all,
  );
  assert.deepEqual(search("zzzz-not-found"), []);
});

test("browser mock snapshot overrides seeds without mutating storage", () => {
  const snapshot = {
    schema: 1,
    users: {
      alex: { id: "alex", handle: "alex", displayName: "Alex Kim", presence: "online" },
      rio: { id: "rio", handle: "rio", displayName: "Rio Custom", team: "Search QA", presence: "online" },
      mfa: { id: "mfa", handle: "mfa_demo", displayName: "MFA Demo", presence: "online" },
    },
    rooms: [
      {
        id: "design",
        kind: "group",
        name: "design",
        topic: "Persisted canvas topic",
        memberIds: ["alex", "rio"],
      },
      {
        id: "design-review",
        kind: "forum",
        name: "design-review",
        topic: "Forum room",
        memberIds: ["alex", "rio"],
      },
      {
        id: "design-notes",
        kind: "document",
        name: "design-notes",
        topic: "Doc room",
        memberIds: ["alex", "rio"],
      },
    ],
    messages: {
      design: [
        {
          id: "msg-custom",
          roomId: "design",
          senderId: "rio",
          text: "Persisted **quasar** update for the launch",
          attachments: [
            {
              id: "att-custom",
              filename: "quasar-report.pdf",
              contentType: "application/pdf",
              kind: "file",
            },
          ],
          createdAt: "2026-12-19T11:30:00.000Z",
        },
        {
          id: "msg-deleted",
          roomId: "design",
          senderId: "rio",
          text: "deleted zebra text",
          deletedAt: "2026-12-19T11:31:00.000Z",
          attachments: [],
          createdAt: "2026-12-19T11:31:00.000Z",
        },
      ],
    },
    forumPosts: {
      p1: {
        id: "p1",
        roomId: "design-review",
        authorId: "rio",
        title: "Quasar forum thread",
        body: "Thread body about tokens",
        tags: ["quasar"],
        createdAt: "2026-12-19T10:00:00.000Z",
      },
      p2: {
        id: "p2",
        roomId: "design-review",
        authorId: "rio",
        title: "Deleted thread",
        body: "quasar ghost",
        deletedAt: "2026-12-19T10:05:00.000Z",
        createdAt: "2026-12-19T10:00:00.000Z",
      },
    },
    forumComments: {
      c1: {
        id: "c1",
        roomId: "design-review",
        postId: "p1",
        authorId: "alex",
        body: "Quasar comment reply",
        createdAt: "2026-12-19T10:10:00.000Z",
      },
    },
    documents: {
      "custom-doc": {
        roomId: "custom-doc",
        title: "Quasar launch notes",
        bodyMarkdown: "# Notes\n\nQuasar rollout checklist",
        updatedBy: "Rio Custom",
        updatedAt: "2026-12-19T11:00:00.000Z",
      },
    },
  };
  const storage = memoryStorage({ "chat.mock.api.v1": JSON.stringify(snapshot) });
  const before = storage.getItem("chat.mock.api.v1");
  const corpus = buildSearchCorpusFromStorage(storage, Date.parse("2026-12-19T12:00:00Z"));
  assert.equal(storage.getItem("chat.mock.api.v1"), before);

  const hits = searchIndex(corpus.index, "quasar");
  assert.ok(hits.some((hit) => hit.kind === "message" && hit.text.includes("quasar")));
  assert.ok(hits.some((hit) => hit.kind === "file" && hit.title === "quasar-report.pdf"));
  assert.ok(hits.some((hit) => hit.kind === "forum-post" && hit.title === "Quasar forum thread"));
  assert.ok(hits.some((hit) => hit.kind === "forum-comment"));
  assert.ok(hits.some((hit) => hit.kind === "document" && hit.title === "Quasar launch notes"));
  assert.equal(hits.some((hit) => hit.id.includes("p2") || hit.id.includes("msg-deleted")), false);

  const person = filterByScope(searchIndex(corpus.index, "rio custom"), "people");
  assert.equal(person.length, 1);
  assert.equal(person[0]?.meta, "@rio");
  assert.equal(
    searchIndex(corpus.index, "MFA Demo").some((hit) => hit.kind === "person"),
    false,
  );
  const rooms = filterByScope(searchIndex(corpus.index, "custom-doc"), "rooms");
  assert.equal(rooms[0]?.title, "custom-doc");
});

test("corrupt storage falls back to deterministic seed corpus", () => {
  const storage = memoryStorage({
    "chat.mock.api.v1": "{corrupt",
    "chat.forum.v1.design-review": "[]",
    "chat.document.v1.design-notes": "{bad",
  });
  const corpus = buildSearchCorpusFromStorage(storage);
  assert.ok(searchIndex(corpus.index, "nested replies").some((hit) => hit.kind === "forum-post"));
  assert.ok(searchIndex(corpus.index, "Q4 launch brief").some((hit) => hit.kind === "document"));
});

test("backend message hits map to message SearchResults and merge with local results", () => {
  const users = {
    maya: { id: "maya", name: "Maya Chen", presence: "online" as const, tone: "accent" as const },
  };
  const nowMs = Date.parse("2026-12-19T12:00:00.000Z");
  const hit = {
    message: {
      id: "m-remote",
      roomId: "design",
      roomSeq: 4,
      senderId: "maya",
      clientMessageId: "c-1",
      kind: "text" as const,
      text: "The **蒼穹** surface token stays calm.",
      attachments: [],
      createdAt: "2026-12-19T11:55:00.000Z",
    },
    score: 3.5,
    roomName: "design",
    snippet: "The 蒼穹 surface token stays calm.",
  };
  const result = searchResultFromHit(hit, users, ["蒼穹"], nowMs);
  assert.equal(result.id, "message:m-remote");
  assert.equal(result.kind, "message");
  assert.equal(result.title, "Maya Chen");
  assert.equal(result.meta, "#design");
  assert.equal(result.roomLabel, "#design");
  assert.equal(result.roomId, "design");
  assert.equal(result.authorId, "maya");
  assert.equal(result.authorName, "Maya Chen");
  assert.equal(result.text, "The 蒼穹 surface token stays calm.");
  assert.equal(result.snippet, "The 蒼穹 surface token stays calm.");
  assert.equal(result.time, "5m ago");
  assert.equal(result.score, 3.5);
  assert.ok(highlightParts(result.snippet, result.terms).some((part) => part.match && part.text === "蒼穹"));

  // Empty backend snippet falls back to a local excerpt; DM rooms get @ labels.
  const dmResult = searchResultFromHit(
    {
      ...hit,
      message: { ...hit.message, id: "m-dm", roomId: "dm-maya", text: "quiet " + "x".repeat(400) },
      roomName: "Maya Chen",
      snippet: "",
    },
    { ...users, maya: { ...users.maya, name: "Maya Chen" } },
    ["quiet"],
    nowMs,
  );
  assert.equal(dmResult.roomLabel, "@Maya Chen");
  assert.equal(dmResult.meta, "@Maya Chen");
  assert.ok(dmResult.snippet.startsWith("quiet"));

  const local = [
    {
      id: "forum-post:fp-1",
      kind: "forum-post" as const,
      title: "Design tokens",
      snippet: "Tokens",
      meta: "#design-review",
      score: 2,
      terms: ["design"],
      roomId: "design-review",
      roomLabel: "#design-review",
      authorId: "maya",
      text: "Design tokens",
      time: "1h ago",
    },
    {
      id: "message:m-local",
      kind: "message" as const,
      title: "Old local",
      snippet: "Old local",
      meta: "#design",
      score: 1,
      terms: ["design"],
      roomId: "design",
      roomLabel: "#design",
      authorId: "maya",
      text: "Old local",
      time: "2h ago",
    },
  ];
  const merged = mergeMessageHitResults([hit], users, ["蒼穹"], local, nowMs);
  assert.deepEqual(merged.map((item) => item.id), ["message:m-remote", "forum-post:fp-1"]);
});
