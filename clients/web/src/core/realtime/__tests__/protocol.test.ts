/* Pure realtime protocol/channel/ordering tests (Node --test). */
import assert from "node:assert/strict";
import test from "node:test";
import type {
  Document,
  ForumComment,
  ForumPost,
  Message,
  Room,
  UserEvent,
  UserPreferences,
  Workspace,
  WorkspaceChannel,
} from "../../api/types.ts";
import { normalizeAppearancePreferences } from "../../appearance/preferences.ts";
import {
  advanceCursor,
  createPublication,
  eventChannel,
  eventRevision,
  eventSeq,
  fromProtoPresenceEvent,
  fromProtoRoomEvent,
  fromProtoTypingEvent,
  fromProtoUserEvent,
  isRealtimeEvent,
  isUserScopedEvent,
  isValidPublication,
  MAX_SUBSCRIBED_ROOMS,
  normalizeRoomIds,
  parseChannel,
  REALTIME_EVENT_KINDS,
  roomChannel,
  roomChannels,
  selectRecoverablePublications,
  sortPublicationsForRecovery,
  userChannel,
  type RealtimeEvent,
  type RealtimePublication,
} from "../index.ts";

function message(roomId: string, id: string, roomSeq = 1): Message {
  return {
    id,
    roomId,
    roomSeq,
    senderId: "u1",
    clientMessageId: `c-${id}`,
    kind: "text",
    text: `hello ${id}`,
    attachments: [],
    createdAt: "2026-12-19T00:00:00.000Z",
  };
}

function room(roomId: string): Room {
  return {
    id: roomId,
    kind: "group",
    name: "Design",
    topic: "",
    ownerId: "u1",
    lastSeq: 4,
    lastActivityAtMs: 100,
    createdAt: "2026-12-19T00:00:00.000Z",
  };
}

function forumPost(roomId: string): ForumPost {
  return {
    id: "p1",
    roomId,
    roomSeq: 1,
    authorId: "u1",
    clientPostId: "cp1",
    title: "Post",
    body: "Body",
    tags: [],
    score: 0,
    upvotes: 0,
    downvotes: 0,
    myVote: "none",
    commentCount: 0,
    pinned: false,
    createdAt: "2026-12-19T00:00:00.000Z",
  };
}

function forumComment(roomId: string): ForumComment {
  return {
    id: "c1",
    roomId,
    postId: "p1",
    roomSeq: 2,
    authorId: "u1",
    clientCommentId: "cc1",
    parentCommentId: "",
    depth: 0,
    body: "Comment",
    score: 0,
    upvotes: 0,
    downvotes: 0,
    myVote: "none",
    replyCount: 0,
    createdAt: "2026-12-19T00:00:00.000Z",
  };
}

function document(roomId: string, revision = 1): Document {
  return {
    roomId,
    title: "Doc",
    bodyMarkdown: "# Hi",
    revision,
    updatedBy: "u1",
    updatedAt: "2026-12-19T00:00:00.000Z",
    createdAt: "2026-12-19T00:00:00.000Z",
  };
}

function workspace(): Workspace {
  return {
    id: "w1",
    name: "Acme",
    initials: "A",
    tone: "accent",
    domain: "acme.test",
    inviteCode: "CODE",
    ownerId: "u1",
    createdAt: "2026-12-19T00:00:00.000Z",
  };
}

function workspaceChannel(): WorkspaceChannel {
  return {
    id: "g1",
    workspaceId: "w1",
    name: "general",
    kind: "text",
    topic: "",
    category: "General",
    memberIds: ["u1"],
    createdBy: "u1",
    createdAt: "2026-12-19T00:00:00.000Z",
  };
}

function preferences(): UserPreferences {
  return {
    appearance: normalizeAppearancePreferences({}),
    version: 3,
  };
}

function created(roomId: string, seq: number): RealtimeEvent {
  return {
    kind: "message.created",
    roomId,
    roomSeq: seq,
    atMs: seq,
    message: message(roomId, `m${seq}`, seq),
  };
}

const sampleEvents: RealtimeEvent[] = [
  { kind: "message.created", roomId: "r1", roomSeq: 1, atMs: 1, message: message("r1", "m1") },
  { kind: "message.edited", roomId: "r1", roomSeq: 2, atMs: 2, message: message("r1", "m1") },
  {
    kind: "message.deleted",
    roomId: "r1",
    roomSeq: 3,
    atMs: 3,
    messageId: "m1",
    deletedBy: "u1",
    deletedAtMs: 3,
  },
  {
    kind: "message.reaction",
    roomId: "r1",
    roomSeq: 4,
    atMs: 4,
    messageId: "m1",
    userId: "u2",
    emoji: "🔥",
    action: "add",
  },
  {
    kind: "message.pinned",
    roomId: "r1",
    roomSeq: 5,
    atMs: 5,
    messageId: "m1",
    pinned: true,
    actorId: "u2",
  },
  { kind: "forum.post", action: "created", roomId: "f1", roomSeq: 1, atMs: 6, post: forumPost("f1") },
  {
    kind: "forum.comment",
    action: "updated",
    roomId: "f1",
    roomSeq: 2,
    atMs: 7,
    comment: forumComment("f1"),
  },
  {
    kind: "forum.vote",
    roomId: "f1",
    roomSeq: 3,
    atMs: 8,
    vote: {
      targetType: "comment",
      targetId: "c1",
      postId: "p1",
      actorId: "u2",
      value: "up",
      score: 1,
      upvotes: 1,
      downvotes: 0,
    },
  },
  { kind: "document.updated", roomId: "d1", roomSeq: 1, atMs: 9, document: document("d1", 2) },
  { kind: "room.updated", roomId: "r1", roomSeq: 6, atMs: 10, room: room("r1") },
  { kind: "typing.updated", roomId: "r1", userId: "u2", typing: true, sentAtMs: 11 },
  { kind: "presence.updated", roomId: "r1", userIds: ["u2", "u1"], updatedAtMs: 12 },
  {
    kind: "workspace.updated",
    userId: "u1",
    workspaceId: "w1",
    atMs: 13,
    workspace: workspace(),
  },
  {
    kind: "channel.updated",
    userId: "u1",
    workspaceId: "w1",
    channelId: "g1",
    atMs: 14,
    channel: workspaceChannel(),
  },
  {
    kind: "preferences.updated",
    userId: "u1",
    version: 3,
    atMs: 15,
    preferences: preferences(),
  },
  {
    kind: "read_state.updated",
    userId: "u1",
    roomId: "r1",
    lastReadSeq: 6,
    updatedAt: "2026-12-19T00:00:00.000Z",
    atMs: 16,
  },
  { kind: "session.revoked", userId: "u1", sessionId: "s1", reason: "logout", atMs: 17 },
  {
    kind: "membership.changed",
    userId: "u1",
    roomId: "r1",
    change: "joined",
    memberId: "u2",
    atMs: 18,
  },
  {
    kind: "project.event",
    projectId: "prj_1",
    seq: 19,
    atMs: 19,
    event: { projectId: "prj_1", seq: 19, type: "task_updated" },
  },
  {
    kind: "notification.summary",
    userId: "u1",
    atMs: 20,
    unreadCount: 2,
  },
  {
    kind: "project.access",
    userId: "u1",
    atMs: 21,
    projectId: "prj_1",
    workspaceId: "chat",
    access: "revoked",
    reason: "membership",
  },
];

test("channel naming, parsing, validation and limits", () => {
  assert.equal(roomChannel("design"), "room:design");
  assert.equal(userChannel("u1"), "user:u1");
  assert.deepEqual(parseChannel("room:design"), { scope: "room", id: "design" });
  assert.deepEqual(parseChannel("user:u1"), { scope: "user", id: "u1" });
  assert.deepEqual(roomChannels(["design", "design", "general"]), [
    "room:design",
    "room:general",
  ]);

  for (const bad of ["", " room", "room:", "room:both sides", "room:a\tb", "topic:x", 42]) {
    assert.equal(parseChannel(bad), null, `should reject ${JSON.stringify(bad)}`);
  }
  assert.throws(() => roomChannel(""));
  assert.throws(() => userChannel("bad id"));
  assert.throws(() => normalizeRoomIds([]));
  assert.deepEqual(normalizeRoomIds([], { allowEmpty: true }), []);
  assert.throws(() => normalizeRoomIds(["a", "bad id"]));
  const maxRooms = Array.from({ length: MAX_SUBSCRIBED_ROOMS }, (_, index) => `r${index}`);
  assert.equal(normalizeRoomIds(maxRooms).length, MAX_SUBSCRIBED_ROOMS);
  assert.throws(() => normalizeRoomIds([...maxRooms, "overflow"]), RangeError);
});

test("all 21 event kinds validate, derive channels/seq/revision, and build envelopes", () => {
  assert.equal(REALTIME_EVENT_KINDS.length, 21);
  assert.equal(sampleEvents.length, 21);
  const durableRoomSeqKinds = new Set([
    "message.created",
    "message.edited",
    "message.deleted",
    "message.reaction",
    "message.pinned",
    "forum.post",
    "forum.comment",
    "forum.vote",
    "document.updated",
    "room.updated",
  ]);
  const userScopedKinds = new Set([
    "workspace.updated",
    "channel.updated",
    "preferences.updated",
    "read_state.updated",
    "session.revoked",
    "membership.changed",
    "notification.summary",
    "project.access",
  ]);

  for (const event of sampleEvents) {
    assert.equal(isRealtimeEvent(event), true, event.kind);
    const publication = createPublication(event);
    assert.equal(isValidPublication(publication), true, event.kind);
    assert.equal(publication.channel, eventChannel(event));
    assert.equal(isUserScopedEvent(event), userScopedKinds.has(event.kind));
    if (userScopedKinds.has(event.kind)) {
      assert.equal(publication.channel, "user:u1");
      assert.equal(publication.seq, undefined);
    } else if (event.kind === "project.event") {
      assert.equal(publication.channel, "project:prj_1");
      assert.equal(typeof publication.seq, "number", event.kind);
      assert.equal(eventSeq(event), publication.seq);
    } else {
      assert.ok(publication.channel.startsWith("room:"));
    }
    if (durableRoomSeqKinds.has(event.kind)) {
      assert.equal(typeof publication.seq, "number", event.kind);
      assert.equal(eventSeq(event), publication.seq);
    } else if (event.kind === "project.event") {
      assert.equal(typeof publication.seq, "number", event.kind);
    } else {
      assert.equal(publication.seq, undefined, event.kind);
      assert.equal(eventSeq(event), undefined, event.kind);
    }
    if (event.kind === "document.updated") {
      assert.equal(publication.revision, 2);
      assert.equal(eventRevision(event), 2);
    } else {
      assert.equal(publication.revision, undefined);
    }
  }

  assert.equal(
    createPublication(sampleEvents[13]!).channel,
    "user:u1",
  );
  assert.equal(createPublication(sampleEvents[8]!).channel, "room:d1");
});

test("publication validation rejects malformed events, channel/seq/revision mismatches", () => {
  const valid = createPublication(sampleEvents[0]!);
  const clone = (patch: Record<string, unknown>): unknown => ({ ...valid, ...patch });

  assert.equal(isValidPublication(clone({ channel: "room:other" })), false);
  assert.equal(isValidPublication(clone({ channel: "topic:r1" })), false);
  assert.equal(isValidPublication(clone({ seq: 2 })), false);
  assert.equal(isValidPublication(clone({ revision: 1 })), false);
  assert.equal(isValidPublication(clone({ data: { ...valid.data, roomSeq: 9 } })), false);
  assert.equal(isValidPublication(clone({ data: { ...valid.data, kind: "unknown" } })), false);
  assert.equal(isValidPublication(clone({ data: { kind: "message.created" } })), false);
  assert.equal(isValidPublication(null), false);
  assert.equal(isValidPublication("nope"), false);

  const docPub = createPublication(sampleEvents[8]!);
  assert.equal(isValidPublication({ ...docPub, revision: 3 }), false);
  assert.equal(isValidPublication({ ...docPub, revision: undefined }), false);
  assert.equal(isValidPublication(docPub), true);

  const typing = createPublication(sampleEvents[10]!);
  assert.equal(typing.channel, "room:r1");
  assert.equal(typing.seq, undefined);
  assert.equal(isValidPublication({ ...typing, seq: 1 }), false);

  const deleted = sampleEvents[2]!;
  assert.equal(isRealtimeEvent({ ...deleted, messageId: "" }), false);
  assert.equal(
    isRealtimeEvent({ ...deleted, kind: "message.pinned", pinned: "yes" }),
    false,
  );
  assert.throws(() => createPublication({ ...deleted, roomSeq: 0 } as RealtimeEvent));
  assert.equal(isRealtimeEvent({ ...sampleEvents[12], deleted: true, workspace: undefined }), true);
  assert.equal(isRealtimeEvent({ ...sampleEvents[12], deleted: false, workspace: undefined }), false);
});

test("proto adapters map room, typing, presence and user events (malformed → null)", () => {
  const base = { version: 1, roomId: "r1", roomSeq: 7, createdAtMs: 100 };
  const created = fromProtoRoomEvent({
    ...base,
    type: "message_created",
    message: message("r1", "m1", 7),
  });
  assert.equal(created?.kind, "message.created");
  assert.equal(fromProtoRoomEvent({ ...base, type: "message_created" }), null);

  const edited = fromProtoRoomEvent({
    ...base,
    type: "message_updated",
    message: message("r1", "m1", 7),
  });
  assert.deepEqual(edited && edited.kind, "message.edited");

  const deleted = fromProtoRoomEvent({ ...base, type: "message_deleted", messageId: "m1" });
  assert.equal(deleted?.kind, "message.deleted");
  if (deleted?.kind === "message.deleted") {
    assert.equal(deleted.messageId, "m1");
    assert.equal(deleted.deletedAtMs, 100);
  }
  assert.equal(fromProtoRoomEvent({ ...base, type: "message_deleted" }), null);

  const roomUpdated = fromProtoRoomEvent({ ...base, type: "room_updated", room: room("r1") });
  assert.equal(roomUpdated?.kind, "room.updated");

  for (const [type, action] of [
    ["forum_post_created", "created"],
    ["forum_post_updated", "updated"],
    ["forum_post_deleted", "deleted"],
  ] as const) {
    const mapped = fromProtoRoomEvent({ ...base, type, post: forumPost("r1") });
    assert.equal(mapped?.kind, "forum.post");
    if (mapped?.kind === "forum.post") assert.equal(mapped.action, action);
  }
  for (const [type, action] of [
    ["forum_comment_created", "created"],
    ["forum_comment_updated", "updated"],
    ["forum_comment_deleted", "deleted"],
  ] as const) {
    const mapped = fromProtoRoomEvent({ ...base, type, comment: forumComment("r1") });
    assert.equal(mapped?.kind, "forum.comment");
    if (mapped?.kind === "forum.comment") assert.equal(mapped.action, action);
  }
  assert.equal(fromProtoRoomEvent({ ...base, type: "forum_post_created" }), null);
  assert.equal(fromProtoRoomEvent({ ...base, type: "forum_comment_created" }), null);

  const vote = fromProtoRoomEvent({
    ...base,
    type: "forum_vote_updated",
    postId: "p1",
    vote: {
      targetType: "comment",
      targetId: "c1",
      score: 2,
      upvotes: 2,
      downvotes: 0,
      myVote: "up",
    },
  });
  assert.equal(vote?.kind, "forum.vote");
  if (vote?.kind === "forum.vote") {
    assert.equal(vote.vote.postId, "p1");
    assert.equal(vote.vote.value, "up");
    assert.equal(vote.vote.targetType, "comment");
  }
  assert.equal(fromProtoRoomEvent({ ...base, type: "forum_vote_updated" }), null);
  assert.equal(fromProtoRoomEvent({ ...base, type: "document_updated" }), null);
  const doc = fromProtoRoomEvent({
    ...base,
    type: "document_updated",
    document: document("r1", 4),
  });
  assert.equal(doc?.kind, "document.updated");
  assert.equal(fromProtoRoomEvent({ ...base, type: "unspecified" as never }), null);

  assert.deepEqual(fromProtoTypingEvent({ roomId: "r1", userId: "u2", typing: true, sentAtMs: 5 }), {
    kind: "typing.updated",
    roomId: "r1",
    userId: "u2",
    typing: true,
    sentAtMs: 5,
  });
  assert.deepEqual(
    fromProtoPresenceEvent({ roomId: "r1", userIds: ["u2", "u1"], updatedAtMs: 6 }),
    { kind: "presence.updated", roomId: "r1", userIds: ["u2", "u1"], updatedAtMs: 6 },
  );

  const userBase: UserEvent = { version: 1, type: "read_state_updated", sentAtMs: 50 };
  assert.equal(fromProtoUserEvent("u1", userBase), null);
  const read = fromProtoUserEvent("u1", {
    ...userBase,
    readState: { roomId: "r1", userId: "u1", lastReadSeq: 4, updatedAt: "t" },
  });
  assert.equal(read?.kind, "read_state.updated");
  assert.equal(
    fromProtoUserEvent("u1", {
      ...userBase,
      type: "session_revoked",
      sessionRevoked: { sessionId: "s1", reason: "revoked" },
    })?.kind,
    "session.revoked",
  );
  const membership = fromProtoUserEvent("u1", {
    ...userBase,
    type: "membership_changed",
    membershipChanged: { roomId: "r1", roomEvent: "removed", userId: "u2" },
  });
  assert.equal(membership?.kind, "membership.changed");
  if (membership?.kind === "membership.changed") assert.equal(membership.memberId, "u2");
  assert.equal(
    fromProtoUserEvent("u1", { ...userBase, type: "session_revoked" }),
    null,
  );
});

test("cursor advancement, recovery filtering, sorting and gap eligibility", () => {
  const p1 = createPublication(created("r1", 1));
  const p3 = createPublication(created("r1", 3));
  const p2 = createPublication(created("r1", 2));
  const doc1 = createPublication({
    kind: "document.updated",
    roomId: "d1",
    roomSeq: 1,
    atMs: 1,
    document: document("d1", 1),
  });
  const doc3 = createPublication({
    kind: "document.updated",
    roomId: "d1",
    roomSeq: 3,
    atMs: 3,
    document: document("d1", 3),
  });
  const typing = createPublication(sampleEvents[10]!);

  assert.deepEqual(advanceCursor(undefined, p1), { seq: 1 });
  assert.deepEqual(advanceCursor({ seq: 1 }, p3), { seq: 3 });
  assert.deepEqual(advanceCursor(undefined, doc3), { seq: 3, revision: 3 });
  assert.deepEqual(advanceCursor({ seq: 5, revision: 2 }, { ...doc1, revision: 1, seq: 6 }), {
    seq: 6,
    revision: 2,
  });

  assert.deepEqual(sortPublicationsForRecovery([p3, typing, p1, p2]).map((p) => p.seq), [
    1,
    2,
    3,
    undefined,
  ]);
  assert.deepEqual(
    selectRecoverablePublications([p3, p1, p2, doc1, doc3, typing], "room:r1", { seq: 1 }).map(
      (p) => p.seq,
    ),
    [2, 3],
  );
  assert.deepEqual(
    selectRecoverablePublications([doc3, doc1], "room:d1", { seq: 1 }).map((p) => p.revision),
    [3],
  );
  assert.deepEqual(
    selectRecoverablePublications([{ ...p1, channel: "room:other" }], "room:r1"),
    [],
  );
  assert.deepEqual(
    selectRecoverablePublications([{ ...p1, seq: 99 } as RealtimePublication], "room:r1"),
    [],
  );
  assert.deepEqual(selectRecoverablePublications([typing], "room:r1"), []);
});
