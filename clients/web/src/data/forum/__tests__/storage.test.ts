/* Forum mock persistence + client id tests (Node test runner). */

import assert from "node:assert/strict";
import test from "node:test";
import { createUuidV7 } from "../id.ts";
import {
  FORUM_STORAGE_VERSION,
  clearForumState,
  forumStorageKey,
  loadForumState,
  restoreForumState,
  saveForumState,
} from "../storage.ts";
import type { ForumState } from "~/core/forum";

function memoryStorage(): Storage & { data: Map<string, string> } {
  const data = new Map<string, string>();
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

function seed(): ForumState {
  return {
    roomId: "design-review",
    sort: "top",
    postsById: {
      p1: {
        id: "p1",
        roomId: "design-review",
        authorId: "maya",
        authorName: "Maya Chen",
        title: "Hello",
        bodyMarkdown: "Body",
        tags: ["design"],
        createdAt: "2026-12-18T08:00:00.000Z",
        createdAtLabel: "2h ago",
        score: 4,
        pinned: true,
        deletedAt: null,
        reactions: [{ emoji: "👍", count: 2, mine: false }],
        commentCount: 1,
      },
    },
    commentsByPost: {
      p1: {
        byId: {
          c1: {
            id: "c1",
            postId: "p1",
            parentId: null,
            authorId: "alex",
            authorName: "Alex Kim",
            bodyMarkdown: "Root",
            createdAt: "2026-12-18T08:05:00.000Z",
            createdAtLabel: "1h ago",
            score: 1,
            depth: 1,
            deletedAt: null,
            reactions: [],
          },
        },
        rootIds: ["c1"],
        childrenByParentId: {},
      },
    },
    collapsedIds: ["c1"],
    myVotes: { "post:p1": "up" },
    pendingPosts: [],
    pendingComments: [],
    pendingVotes: {},
    error: null,
    viewerId: "alex",
    viewerName: "Alex Kim",
    canModerate: false,
  };
}

test("uuidv7 generator returns canonical distinct 36-char lowercase ids", () => {
  const a = createUuidV7(1_700_000_000_000);
  const b = createUuidV7(1_700_000_000_000);
  assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(a.length, 36);
  assert.notEqual(a, b);
  // Timestamp bits encode the supplied ms value.
  assert.equal(a.slice(0, 8), "018bcfe5");
});

test("forum state restores valid persisted envelopes and rejects corrupt ones", () => {
  const state = seed();
  const raw = JSON.stringify({ version: FORUM_STORAGE_VERSION, state });
  const restored = restoreForumState(raw, seed());
  assert.deepEqual(restored, state);

  assert.equal(restoreForumState(null, state), null);
  assert.equal(restoreForumState("{bad", state), null);
  assert.equal(
    restoreForumState(JSON.stringify({ version: 2, state }), state),
    null,
  );
  assert.equal(
    restoreForumState(
      JSON.stringify({ version: FORUM_STORAGE_VERSION, state: { ...state, roomId: "other" } }),
      state,
    ),
    null,
  );
  assert.equal(
    restoreForumState(
      JSON.stringify({ version: FORUM_STORAGE_VERSION, state: { ...state, sort: "best" } }),
      state,
    ),
    null,
  );
  assert.equal(
    restoreForumState(
      JSON.stringify({
        version: FORUM_STORAGE_VERSION,
        state: {
          ...state,
          postsById: { p1: { ...state.postsById.p1, title: 3 } },
        },
      }),
      state,
    ),
    null,
  );
  assert.equal(
    restoreForumState(
      JSON.stringify({
        version: FORUM_STORAGE_VERSION,
        state: {
          ...state,
          commentsByPost: {
            p1: { ...state.commentsByPost.p1, rootIds: "nope" },
          },
        },
      }),
      state,
    ),
    null,
  );
  // Missing viewer fields fall back safely instead of leaking junk into state.
  const repaired = restoreForumState(
    JSON.stringify({
      version: FORUM_STORAGE_VERSION,
      state: { ...state, viewerName: 5, error: { bogus: true } },
    }),
    state,
  );
  assert.equal(repaired?.viewerName, state.viewerName);
  assert.equal(repaired?.error, null);
});

test("forum storage keyed per room round-trips and clears", () => {
  const storage = memoryStorage();
  const state = seed();
  saveForumState("design-review", state, storage);
  assert.ok(storage.data.has(forumStorageKey("design-review")));
  assert.deepEqual(loadForumState("design-review", seed(), storage), state);
  assert.equal(loadForumState("other", seed(), storage), null);
  clearForumState("design-review", storage);
  assert.equal(loadForumState("design-review", seed(), storage), null);
  assert.equal(loadForumState("design-review", seed(), null), null);
});
