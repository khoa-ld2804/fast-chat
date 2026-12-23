import assert from "node:assert/strict";
import test from "node:test";
import {
  FORUM_ROOM_ID,
  expectReason,
  loginDemo,
  makeBackend,
} from "./helpers.ts";

test("rooms, read state, message edit/delete/pin and history semantics", async () => {
  const { backend } = makeBackend();
  const session = await loginDemo(backend);
  assert.equal(session.user.id, "alex");

  const listed = await backend.listRooms({ pageSize: 2 });
  assert.equal(listed.rooms.length, 2);
  assert.ok(listed.nextCursor);
  const all = await backend.listRooms();
  const design = all.rooms.find((room) => room.id === "design")!;
  assert.equal(design.kind, "group");
  assert.ok(design.memberIds?.includes("alex"));
  assert.ok((design.unread ?? 0) > 0);

  const created = await backend.createRoom({
    kind: "group",
    name: "Ops",
    topic: "Operations",
    memberIds: ["maya"],
    clientRequestId: "create-ops",
  });
  assert.equal(created.name, "Ops");
  const replay = await backend.createRoom({
    kind: "group",
    name: "Different name",
    clientRequestId: "create-ops",
  });
  assert.equal(replay.id, created.id);
  await assert.rejects(
    () => backend.createRoom({ kind: "unspecified", name: "Bad" }),
    expectReason("invalid_argument"),
  );

  const direct = await backend.createRoom({
    kind: "direct",
    name: "DM Maya",
    memberIds: ["maya"],
  });
  assert.equal(direct.kind, "direct");
  // New user joining/leaving rooms updates membership and publishes events.
  const joined = await backend.joinRoom({ roomId: created.id });
  assert.equal(joined.userId, "alex");
  await backend.joinRoom({ roomId: created.id });
  await backend.leaveRoom({ roomId: created.id });
  assert.equal(
    (await backend.listRooms()).rooms.some((room) => room.id === created.id),
    false,
  );

  // History + idempotent send.
  const history = await backend.getHistory({ roomId: "design", limit: 2 });
  assert.equal(history.messages.length, 2);
  assert.equal(history.hasMore, true);
  const fullHistory = await backend.getHistory({
    roomId: "design",
    limit: 200,
  });
  const lastSeq = fullHistory.lastSeq;
  const sent = await backend.sendMessage({
    roomId: "design",
    clientMessageId: "client-1",
    text: "Hello server",
    replyToMessageId: history.messages[0]?.id,
  });
  assert.equal(sent.roomSeq, lastSeq + 1);
  assert.equal(sent.editedAt, undefined);
  const duplicate = await backend.sendMessage({
    roomId: "design",
    clientMessageId: "client-1",
    text: "different",
  });
  assert.equal(duplicate.id, sent.id);
  await assert.rejects(
    () =>
      backend.sendMessage({
        roomId: "design",
        clientMessageId: "empty",
        text: "   ",
      }),
    expectReason("invalid_argument"),
  );
  await assert.rejects(
    () =>
      backend.sendMessage({
        roomId: "design",
        clientMessageId: "bad-reply",
        text: "x",
        replyToMessageId: "missing",
      }),
    expectReason("not_found"),
  );

  // Edit + delete tombstone.
  const edited = await backend.editMessage({
    messageId: sent.id,
    text: "Edited",
  });
  assert.equal(edited.text, "Edited");
  assert.ok(edited.editedAt);
  await assert.rejects(
    () => backend.editMessage({ messageId: sent.id, text: "   " }),
    expectReason("invalid_argument"),
  );
  const pinned = await backend.pinMessage({ messageId: sent.id, pinned: true });
  assert.equal(pinned.message.pinned, true);
  await backend.pinMessage({ messageId: sent.id, pinned: false });
  await backend.deleteMessage({ messageId: sent.id });
  const afterDelete = await backend.getHistory({
    roomId: "design",
    limit: 200,
  });
  const tomb = afterDelete.messages.find((message) => message.id === sent.id)!;
  assert.ok(tomb.deletedAt);
  assert.equal(tomb.text, "");
  await assert.rejects(
    () => backend.editMessage({ messageId: sent.id, text: "nope" }),
    expectReason("not_found"),
  );
  await backend.deleteMessage({ messageId: sent.id });

  // Another user cannot edit/delete alex's message.
  const other = await backend.registerEmail({
    email: "other@example.com",
    password: "other-long-password",
    handle: "other_user",
  });
  await backend.verifyEmail({ token: other.verificationToken! });
  await backend.loginEmail({
    email: "other@example.com",
    password: "other-long-password",
    deviceId: "other-device",
  });
  await backend.joinRoom({ roomId: "design" });
  const otherMessage = await backend.sendMessage({
    roomId: "design",
    clientMessageId: "other-1",
    text: "Mine",
  });
  // Switch back to alex and attempt edit.
  await loginDemo(backend);
  await assert.rejects(
    () => backend.editMessage({ messageId: otherMessage.id, text: "hijack" }),
    expectReason("permission_denied"),
  );

  // Mark read clamps and updates read states; unread derived on room view.
  const beforeRoom = await backend.getRoom({ roomId: "design" });
  const marked = await backend.markRead({
    roomId: "design",
    upToSeq: beforeRoom.lastSeq + 100,
  });
  assert.equal(marked.lastReadSeq, beforeRoom.lastSeq);
  const afterRoom = await backend.getRoom({ roomId: "design" });
  assert.equal(afterRoom.unread, 0);
  const readStates = await backend.getReadStates({
    roomIds: ["design", "missing"],
  });
  assert.equal(readStates.readStates.length, 1);
  assert.equal(readStates.readStates[0]?.lastReadSeq, beforeRoom.lastSeq);
});

test("forum posts/comments CRUD, depth limit, idempotent votes + room events", async () => {
  const { backend } = makeBackend();
  await loginDemo(backend);
  const events: unknown[] = [];
  const unsubscribe = backend.subscribe(
    FORUM_ROOM_ID ? [FORUM_ROOM_ID] : [],
    (event) => {
      if (event.kind === "room") events.push(event.event);
    },
  );
  // flush ready/presence microtasks
  await Promise.resolve();

  const top = await backend.listForumPosts({
    roomId: FORUM_ROOM_ID,
    sort: "top",
  });
  assert.equal(top.posts[0]?.id, "fp-1");
  assert.equal(top.posts[0]?.pinned, true);
  const newest = await backend.listForumPosts({
    roomId: FORUM_ROOM_ID,
    sort: "new",
  });
  assert.ok(newest.posts.length >= 2);

  await assert.rejects(
    () => backend.listForumPosts({ roomId: "design" }),
    expectReason("invalid_argument"),
  );
  await assert.rejects(
    () =>
      backend.createForumPost({
        roomId: FORUM_ROOM_ID,
        clientPostId: "c-bad",
        title: " ",
        body: "body",
      }),
    expectReason("invalid_argument", (e) => assert.equal(e.field, "title")),
  );

  const created = await backend.createForumPost({
    roomId: FORUM_ROOM_ID,
    clientPostId: "client-post-1",
    title: "New proposal",
    body: "Body text",
    tags: ["a"],
  });
  assert.equal(created.post.authorId, "alex");
  const samePost = await backend.createForumPost({
    roomId: FORUM_ROOM_ID,
    clientPostId: "client-post-1",
    title: "Other",
    body: "Other",
  });
  assert.equal(samePost.post.id, created.post.id);

  const updated = await backend.updateForumPost({
    postId: created.post.id,
    title: "Updated proposal",
    body: "Updated body",
    tags: ["a", "b"],
  });
  assert.equal(updated.post.title, "Updated proposal");
  assert.ok(updated.post.editedAt);

  // Comments: root + reply + depth cap.
  const rootRes = await backend.createForumComment({
    postId: created.post.id,
    clientCommentId: "cc-root",
    body: "Root comment",
  });
  assert.equal(rootRes.comment.depth, 1);
  const rootDup = await backend.createForumComment({
    postId: created.post.id,
    clientCommentId: "cc-root",
    body: "ignored",
  });
  assert.equal(rootDup.comment.id, rootRes.comment.id);
  const replyRes = await backend.createForumComment({
    postId: created.post.id,
    parentCommentId: rootRes.comment.id,
    clientCommentId: "cc-reply",
    body: "Reply",
  });
  assert.equal(replyRes.comment.depth, 2);
  assert.equal(
    (await backend.listForumComments({ postId: created.post.id })).comments
      .length,
    1,
  );
  assert.equal(
    (
      await backend.listForumComments({
        postId: created.post.id,
        parentCommentId: rootRes.comment.id,
      })
    ).comments.length,
    1,
  );

  let parentId = replyRes.comment.id;
  for (let depth = 3; depth <= 8; depth++) {
    const res = await backend.createForumComment({
      postId: created.post.id,
      parentCommentId: parentId,
      clientCommentId: `cc-depth-${depth}`,
      body: `Depth ${depth}`,
    });
    assert.equal(res.comment.depth, depth);
    parentId = res.comment.id;
  }
  await assert.rejects(
    () =>
      backend.createForumComment({
        postId: created.post.id,
        parentCommentId: parentId,
        clientCommentId: "cc-depth-9",
        body: "Too deep",
      }),
    expectReason("invalid_argument", (e) =>
      assert.equal(e.field, "parentCommentId"),
    ),
  );

  // Votes: no-op emits no event/seq; changes emit absolute totals.
  const seqBeforeNoop = (await backend.getRoom({ roomId: FORUM_ROOM_ID }))
    .lastSeq;
  const eventsBeforeNoop = events.length;
  const noop = await backend.setForumVote({
    targetType: "post",
    targetId: created.post.id,
    value: "none",
  });
  assert.equal(noop.score, 0);
  assert.equal(
    (await backend.getRoom({ roomId: FORUM_ROOM_ID })).lastSeq,
    seqBeforeNoop,
  );
  assert.equal(events.length, eventsBeforeNoop);

  const up = await backend.setForumVote({
    targetType: "post",
    targetId: created.post.id,
    value: "up",
  });
  assert.deepEqual(up, { score: 1, upvotes: 1, downvotes: 0, myVote: "up" });
  const down = await backend.setForumVote({
    targetType: "post",
    targetId: created.post.id,
    value: "down",
  });
  assert.deepEqual(down, {
    score: -1,
    upvotes: 0,
    downvotes: 1,
    myVote: "down",
  });
  const cleared = await backend.setForumVote({
    targetType: "post",
    targetId: created.post.id,
    value: "none",
  });
  assert.deepEqual(cleared, {
    score: 0,
    upvotes: 0,
    downvotes: 0,
    myVote: "none",
  });
  const commentVote = await backend.setForumVote({
    targetType: "comment",
    targetId: rootRes.comment.id,
    value: "up",
  });
  assert.equal(commentVote.upvotes, 1);

  const eventTypes = events.map((event) => (event as { type: string }).type);
  assert.ok(eventTypes.includes("forum_post_created"));
  assert.ok(eventTypes.includes("forum_post_updated"));
  assert.ok(eventTypes.includes("forum_comment_created"));
  assert.ok(eventTypes.includes("forum_vote_updated"));
  const seqs = events.map((event) => (event as { roomSeq: number }).roomSeq);
  for (let index = 1; index < seqs.length; index++) {
    assert.equal(seqs[index], seqs[index - 1]! + 1);
  }

  // Delete post/comment tombstones + counts.
  await backend.deleteForumComment({ commentId: replyRes.comment.id });
  const tombComment = (
    await backend.listForumComments({
      postId: created.post.id,
      parentCommentId: rootRes.comment.id,
    })
  ).comments.find((comment) => comment.id === replyRes.comment.id)!;
  assert.ok(tombComment.deletedAt);
  assert.equal(tombComment.body, "");
  const afterDeletePost = await backend.deleteForumPost({
    postId: created.post.id,
  });
  assert.deepEqual(afterDeletePost, {});
  await backend.deleteForumPost({ postId: created.post.id });
  const deletedPost = (
    await backend.listForumPosts({ roomId: FORUM_ROOM_ID })
  ).posts.find((post) => post.id === created.post.id);
  assert.equal(deletedPost?.deletedAt !== undefined, true);
  assert.equal(deletedPost?.body, "");

  unsubscribe();
  const countAfterUnsub = events.length;
  await backend.createForumPost({
    roomId: FORUM_ROOM_ID,
    clientPostId: "after-unsub",
    title: "No listener",
    body: "Body",
  });
  assert.equal(events.length, countAfterUnsub);
});
