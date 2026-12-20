/* Forum comment loader tests: on-demand tree pagination + in-flight dedupe. */
import assert from "node:assert/strict";
import test from "node:test";
import {
  createForumCommentLoader,
  getForumCommentLoader,
  type ForumCommentSource,
} from "../comment-loader.ts";

interface RawComment {
  id: string;
  postId: string;
  parentCommentId: string;
  authorId: string;
  body: string;
  createdAt: string;
  score: number;
  depth: number;
  myVote: string;
  replyCount: number;
  deletedAt?: string;
}

interface ListCall {
  postId: string;
  parentCommentId: string;
  cursor: string;
  limit: number;
}

function comment(id: string, postId: string, parentCommentId: string, replyCount = 0): RawComment {
  return {
    id,
    postId,
    parentCommentId,
    authorId: "maya",
    body: id,
    createdAt: "2026-12-18T09:40:00.000Z",
    score: 1,
    depth: parentCommentId ? 2 : 1,
    myVote: "none",
    replyCount,
  };
}

function makeSource(
  threads: Record<string, RawComment[]>,
  calls: ListCall[],
): ForumCommentSource {
  return {
    async listForumComments(req) {
      calls.push({
        postId: req.postId,
        parentCommentId: req.parentCommentId ?? "",
        cursor: req.cursor ?? "",
        limit: req.limit ?? 0,
      });
      const all = threads[`${req.postId}:${req.parentCommentId ?? ""}`] ?? [];
      const offset = req.cursor ? Number.parseInt(req.cursor, 10) || 0 : 0;
      const limit = Math.min(100, Math.max(1, req.limit ?? 100));
      const page = all.slice(offset, offset + limit);
      const nextCursor = offset + page.length < all.length ? String(offset + page.length) : undefined;
      return {
        comments: page as never,
        ...(nextCursor ? { nextCursor } : {}),
      };
    },
  };
}

test("forum comment loader paginates roots (100/page) and replies, dedupes concurrent loads", async () => {
  const roots: RawComment[] = [];
  for (let i = 0; i < 150; i += 1) {
    roots.push(comment(`r${i}`, "p1", "", i === 0 ? 2 : 0));
  }
  const threads: Record<string, RawComment[]> = {
    "p1:": roots,
    "p1:r0": [
      comment("c1", "p1", "r0", 1),
      comment("c2", "p1", "r0", 0),
    ],
    "p1:c1": [comment("g1", "p1", "c1", 0)],
  };
  const calls: ListCall[] = [];
  const loader = createForumCommentLoader(makeSource(threads, calls));

  const [first, second] = await Promise.all([loader.load("p1"), loader.load("p1")]);
  assert.deepEqual(first, second);
  assert.equal(first.length, 153);
  assert.equal(first[0]!.id, "r0");
  assert.equal(calls.length, 4);
  assert.ok(calls.every((call) => call.limit === 100));
  assert.deepEqual(
    calls.map((call) => [call.parentCommentId, call.cursor]),
    [
      ["", ""],
      ["r0", ""],
      ["c1", ""],
      ["", "100"],
    ],
  );

  // Cached read: no extra RPC.
  assert.equal(await loader.load("p1"), first);
  assert.equal(calls.length, 4);

  // Invalidation forces a fresh cursor walk for that post only.
  loader.invalidate("p1");
  const reloaded = await loader.load("p1");
  assert.equal(reloaded.length, 153);
  assert.equal(calls.length, 8);

  loader.invalidate("other-post");
  assert.equal(await loader.load("p1"), reloaded);
  assert.equal(calls.length, 8);
});

test("forum comment loader isolates posts and retries after failures", async () => {
  const calls: ListCall[] = [];
  const threads: Record<string, RawComment[]> = {
    "p1:": [comment("a1", "p1", "")],
    "p2:": [comment("b1", "p2", "")],
    "p3:": [comment("c1", "p3", "")],
  };
  const base = makeSource(threads, calls);
  let failOnce = true;
  const source: ForumCommentSource = {
    async listForumComments(req) {
      if (req.postId === "p3" && failOnce) {
        failOnce = false;
        calls.push({
          postId: req.postId,
          parentCommentId: req.parentCommentId ?? "",
          cursor: req.cursor ?? "",
          limit: req.limit ?? 0,
        });
        throw new Error("offline");
      }
      return base.listForumComments(req);
    },
  };
  const loader = createForumCommentLoader(source);

  assert.equal((await loader.load("p1")).length, 1);
  assert.equal((await loader.load("p2")).length, 1);
  loader.invalidate("p2");
  assert.equal((await loader.load("p1")).length, 1);
  assert.equal(calls.filter((call) => call.postId === "p1").length, 1);

  await assert.rejects(() => loader.load("p3"));
  const retried = await loader.load("p3");
  assert.equal(retried.length, 1);
  assert.equal(calls.filter((call) => call.postId === "p3").length, 2);

  loader.invalidate();
  assert.equal((await loader.load("p1")).length, 1);
  assert.equal(calls.filter((call) => call.postId === "p1").length, 2);
});

test("getForumCommentLoader shares one loader per forum API", async () => {
  const calls: ListCall[] = [];
  const forum = makeSource({ "p1:": [comment("a1", "p1", "")] }, calls);
  const api = { forum };
  const a = getForumCommentLoader(api);
  const b = getForumCommentLoader(api);
  assert.equal(a, b);
  await a.load("p1");
  await b.load("p1");
  assert.equal(calls.length, 1);
});
