import assert from "node:assert/strict";
import test from "node:test";
import {
  DOCUMENT_ROOM_ID,
  createChatPreferencesTransport,
  expectReason,
  loginDemo,
  makeBackend,
} from "./helpers.ts";

test("documents optimistic concurrency + validation", async () => {
  const { backend } = makeBackend();
  await loginDemo(backend);
  const initial = await backend.getDocument({ roomId: DOCUMENT_ROOM_ID });
  assert.equal(initial.document.revision, 1);
  assert.match(initial.document.title, /Design system/);

  await assert.rejects(
    () => backend.getDocument({ roomId: "design" }),
    expectReason("invalid_argument"),
  );
  await assert.rejects(
    () =>
      backend.updateDocument({
        roomId: DOCUMENT_ROOM_ID,
        baseRevision: 0,
        title: "Stale",
        bodyMarkdown: "x",
      }),
    expectReason("failed_precondition", (e) => {
      assert.equal(e.currentRevision, 1);
      assert.equal(e.field, "baseRevision");
    }),
  );
  await assert.rejects(
    () =>
      backend.updateDocument({
        roomId: DOCUMENT_ROOM_ID,
        baseRevision: 1,
        title: "x".repeat(161),
        bodyMarkdown: "x",
      }),
    expectReason("invalid_argument", (e) => assert.equal(e.field, "title")),
  );
  await assert.rejects(
    () =>
      backend.updateDocument({
        roomId: DOCUMENT_ROOM_ID,
        baseRevision: 1,
        title: "ok",
        bodyMarkdown: "x".repeat(100_001),
      }),
    expectReason("invalid_argument", (e) =>
      assert.equal(e.field, "bodyMarkdown"),
    ),
  );

  const events: Array<{
    type: string;
    roomSeq: number;
    document?: { revision: number };
  }> = [];
  const unsubscribe = backend.subscribe([DOCUMENT_ROOM_ID], (event) => {
    if (event.kind === "room")
      events.push(event.event as (typeof events)[number]);
  });
  await Promise.resolve();
  const updated = await backend.updateDocument({
    roomId: DOCUMENT_ROOM_ID,
    baseRevision: 1,
    title: "Updated doc",
    bodyMarkdown: "# Hello",
  });
  assert.equal(updated.document.revision, 2);
  assert.equal(updated.document.title, "Updated doc");
  assert.equal(updated.document.updatedBy, "alex");
  const docEvent = events.find((event) => event.type === "document_updated");
  assert.equal(docEvent?.document?.revision, 2);

  await assert.rejects(
    () =>
      backend.updateDocument({
        roomId: DOCUMENT_ROOM_ID,
        baseRevision: 1,
        title: "Stale again",
        bodyMarkdown: "x",
      }),
    expectReason("failed_precondition", (e) =>
      assert.equal(e.currentRevision, 2),
    ),
  );
  unsubscribe();
});

test("preferences version/idempotency/conflict and preferences transport", async () => {
  const { backend } = makeBackend();
  await loginDemo(backend);
  const initial = await backend.getPreferences();
  assert.equal(initial.version, 1);
  const transport = createChatPreferencesTransport(backend);
  const pulled = await transport.pull?.();
  assert.equal(pulled?.version, 1);

  const appearance = {
    ...initial.appearance,
    palette: "slack" as const,
    themeMode: "light" as const,
    textDensity: 130,
  };
  const pushed = await transport.push(appearance, {
    expectedVersion: 1,
    clientRequestId: "req-1",
  });
  assert.equal(pushed.version, 2);
  assert.equal(pushed.preferences?.palette, "slack");

  // Replaying the same request id is idempotent even with stale expectedVersion.
  const replay = await backend.updatePreferences({
    appearance,
    expectedVersion: 1,
    clientRequestId: "req-1",
  });
  assert.equal(replay.version, 2);

  // New request with stale version gets preference_version_conflict + currentRevision.
  await assert.rejects(
    () =>
      backend.updatePreferences({
        appearance,
        expectedVersion: 1,
        clientRequestId: "req-2",
      }),
    expectReason("preference_version_conflict", (e) => {
      assert.equal(e.currentRevision, 2);
      assert.equal(e.retryable, true);
    }),
  );
  await assert.rejects(
    () =>
      backend.updatePreferences({
        appearance,
        expectedVersion: 2,
        clientRequestId: "bad id!",
      }),
    expectReason("invalid_argument", (e) =>
      assert.equal(e.field, "clientRequestId"),
    ),
  );
  await assert.rejects(
    () =>
      backend.updatePreferences({
        appearance,
        expectedVersion: -1,
        clientRequestId: "req-3",
      }),
    expectReason("invalid_argument", (e) =>
      assert.equal(e.field, "expectedVersion"),
    ),
  );

  const next = await backend.updatePreferences({
    appearance: { ...appearance, palette: "not-a-palette" as never },
    expectedVersion: 2,
    clientRequestId: "req-4",
  });
  assert.equal(next.version, 3);
  assert.equal(next.appearance.palette, "discord");
});

test("attachments upload lifecycle + message binding", async () => {
  const { backend } = makeBackend();
  await loginDemo(backend);
  await assert.rejects(
    () =>
      backend.createUpload({
        filename: "big.zip",
        contentType: "application/zip",
        size: 26 * 1024 * 1024,
      }),
    expectReason("invalid_argument", (e) => {
      assert.equal(e.field, "size");
      assert.equal(e.limit, 25 * 1024 * 1024);
    }),
  );
  await assert.rejects(
    () =>
      backend.createUpload({
        filename: " ",
        contentType: "image/png",
        size: 10,
      }),
    expectReason("invalid_argument"),
  );
  const upload = await backend.createUpload({
    filename: "shot.png",
    contentType: "image/png",
    size: 2048,
    roomId: "design",
  });
  assert.equal(upload.method, "PUT");
  await assert.rejects(
    () =>
      backend.sendMessage({
        roomId: "design",
        clientMessageId: "pending-att",
        text: "look",
        attachmentIds: [upload.attachmentId],
      }),
    expectReason("invalid_argument", (e) =>
      assert.equal(e.field, "attachmentIds"),
    ),
  );
  const completed = await backend.completeUpload({
    attachmentId: upload.attachmentId,
  });
  assert.equal(completed.status, "ready");
  assert.equal(completed.kind, "image");
  assert.equal(completed.contentType, "image/png");
  assert.equal(
    (await backend.completeUpload({ attachmentId: upload.attachmentId }))
      .status,
    "ready",
  );
  await assert.rejects(
    () => backend.completeUpload({ attachmentId: "missing" }),
    expectReason("not_found"),
  );
  const sent = await backend.sendMessage({
    roomId: "design",
    clientMessageId: "att-msg",
    text: "",
    attachmentIds: [upload.attachmentId],
  });
  assert.equal(sent.attachments[0]?.id, upload.attachmentId);
  assert.equal(sent.attachments[0]?.status, "ready");
});

test("realtime subscribe lifecycle, typing, presence, read-state user events", async () => {
  const { backend } = makeBackend();
  await loginDemo(backend);
  assert.throws(
    () => backend.subscribe([], () => {}),
    expectReason("invalid_argument"),
  );
  assert.throws(
    () => backend.subscribe(["missing-room"], () => {}),
    expectReason("not_found"),
  );

  const rawEvents: Array<Record<string, any>> = [];
  const unsubscribe = backend.subscribe(["design"], (event) =>
    rawEvents.push(event),
  );
  await Promise.resolve();
  const kinds = rawEvents.map((entry) => entry.kind);
  assert.deepEqual(kinds.slice(0, 2), ["ready", "presence"]);
  const ready = rawEvents[0] as { ready?: { rooms: string[] } };
  assert.deepEqual(ready.ready?.rooms, ["design"]);

  const presence = await backend.getPresence({ roomId: "design" });
  assert.ok(presence.userIds.includes("alex"));
  assert.ok(presence.userIds.includes("maya"));

  await backend.sendTyping({ roomId: "design", typing: true });
  const typingEvent = rawEvents.find((entry) => entry.kind === "typing")
    ?.event as { roomId: string; userId: string; typing: boolean } | undefined;
  assert.deepEqual(
    {
      roomId: typingEvent?.roomId,
      userId: typingEvent?.userId,
      typing: typingEvent?.typing,
    },
    { roomId: "design", userId: "alex", typing: true },
  );

  await backend.markRead({ roomId: "design", upToSeq: 999 });
  const userEvent = rawEvents.find((entry) => entry.kind === "user")?.event as
    | { type: string; readState?: { roomId: string; lastReadSeq: number } }
    | undefined;
  assert.equal(userEvent?.type, "read_state_updated");
  assert.equal(userEvent?.readState?.roomId, "design");
  assert.equal(
    userEvent?.readState?.lastReadSeq,
    (await backend.getRoom({ roomId: "design" })).lastSeq,
  );

  await backend.sendMessage({
    roomId: "design",
    clientMessageId: "rt-1",
    text: "broadcast me",
  });
  const roomEvent = rawEvents.find(
    (entry) =>
      entry.kind === "room" &&
      (entry.event as { type?: string } | undefined)?.type ===
        "message_created",
  )?.event as
    | { roomId: string; roomSeq: number; message?: { text: string } }
    | undefined;
  assert.equal(roomEvent?.message?.text, "broadcast me");
  assert.ok((roomEvent?.roomSeq ?? 0) > 0);

  unsubscribe();
  const count = rawEvents.length;
  await backend.sendTyping({ roomId: "design", typing: false });
  assert.equal(rawEvents.length, count);
});

test("message reactions toggle add/remove with mine; pin is desired-state", async () => {
  const { backend } = makeBackend();
  await loginDemo(backend);
  const history = await backend.getHistory({ roomId: "design", limit: 200 });
  const target = history.messages.find((message) => !message.deletedAt)!;
  const initial = target.reactions ?? [];
  const emoji = "🧪";
  const before = initial.find((reaction) => reaction.emoji === emoji);
  const added = await backend.toggleMessageReaction({
    messageId: target.id,
    emoji,
  });
  const afterAdd = added.message.reactions?.find(
    (reaction) => reaction.emoji === emoji,
  );
  assert.ok(afterAdd);
  assert.equal(afterAdd.mine, true);
  assert.equal(afterAdd.count, (before?.count ?? 0) + 1);

  const removed = await backend.toggleMessageReaction({
    messageId: target.id,
    emoji,
  });
  const afterRemove = removed.message.reactions?.find(
    (reaction) => reaction.emoji === emoji,
  );
  if (before) {
    assert.deepEqual(afterRemove, { ...before, mine: false });
  } else {
    assert.equal(afterRemove, undefined);
  }

  const pinned = await backend.pinMessage({
    messageId: target.id,
    pinned: true,
  });
  assert.equal(pinned.message.pinned, true);
  const pinnedAgain = await backend.pinMessage({
    messageId: target.id,
    pinned: true,
  });
  assert.equal(pinnedAgain.message.pinned, true);
  const unpinned = await backend.pinMessage({
    messageId: target.id,
    pinned: false,
  });
  assert.equal(unpinned.message.pinned, false);
  const reloaded = await backend.getHistory({ roomId: "design", limit: 200 });
  assert.equal(
    reloaded.messages.find((message) => message.id === target.id)?.pinned,
    false,
  );

  await assert.rejects(
    () => backend.toggleMessageReaction({ messageId: target.id, emoji: "   " }),
    expectReason("invalid_argument"),
  );
});
