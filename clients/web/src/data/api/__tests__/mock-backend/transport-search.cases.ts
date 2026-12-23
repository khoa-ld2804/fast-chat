import assert from "node:assert/strict";
import test from "node:test";
import {
  DEMO_EMAIL,
  DEMO_PASSWORD,
  DOCUMENT_ROOM_ID,
  FORUM_ROOM_ID,
  createMockTransport,
  createTransportClient,
  expectReason,
  loginDemo,
  makeBackend,
} from "./helpers.ts";

test("transport client over mock backend dispatches every nested service", async () => {
  const { backend } = makeBackend();
  const api = createTransportClient(createMockTransport(backend));
  const login = await api.auth.loginEmail({
    email: DEMO_EMAIL,
    password: DEMO_PASSWORD,
    deviceId: "transport-device",
  });
  assert.ok(login.session);
  assert.equal((await api.session.getMe()).id, "alex");
  assert.ok((await api.rooms.listRooms()).rooms.length >= 4);
  assert.ok(
    (await api.messages.getHistory({ roomId: "design" })).messages.length > 0,
  );
  assert.ok(
    (await api.forum.listForumPosts({ roomId: FORUM_ROOM_ID })).posts.length >
      0,
  );
  assert.equal(
    (await api.documents.getDocument({ roomId: DOCUMENT_ROOM_ID })).document
      .revision,
    1,
  );
  const upload = await api.attachments.createUpload({
    filename: "a.txt",
    contentType: "text/plain",
    size: 12,
  });
  assert.equal(
    (
      await api.attachments.completeUpload({
        attachmentId: upload.attachmentId,
      })
    ).status,
    "ready",
  );
  assert.ok((await api.session.getPreferences()).version >= 1);
  assert.ok(
    Array.isArray(
      (await api.realtime.getPresence({ roomId: "design" })).userIds,
    ),
  );
  const searched = await api.search.searchMessages({ query: "design" });
  assert.ok(Array.isArray(searched.hits));
  assert.equal(typeof searched.tookMs, "number");

  // Missing method errors are typed not_implemented.
  const broken = createTransportClient({
    async call() {
      throw { reason: "not_implemented", message: "no" };
    },
  });
  await assert.rejects(
    () => broken.session.getMe(),
    expectReason("not_implemented"),
  );
});

test("mock searchMessages: keyword, Japanese, paging, deleted skip, rooms and workspace scope", async () => {
  const { backend } = makeBackend();
  await assert.rejects(
    () => backend.searchMessages({ query: "anything" }),
    expectReason("unauthenticated"),
  );
  await loginDemo(backend);

  await assert.rejects(
    () => backend.searchMessages({ query: "   " }),
    expectReason("invalid_argument", (e) => assert.equal(e.field, "query")),
  );
  await assert.rejects(
    () => backend.searchMessages({ query: "ok", limit: 51 }),
    expectReason("invalid_argument", (e) => assert.equal(e.field, "limit")),
  );
  await assert.rejects(
    () => backend.searchMessages({ query: "ok", cursor: "bad-cursor" }),
    expectReason("invalid_argument", (e) => assert.equal(e.field, "cursor")),
  );

  const lab = await backend.createRoom({
    kind: "group",
    name: "search-lab",
    topic: "",
  });
  const send = (roomId: string, clientMessageId: string, text: string) =>
    backend.sendMessage({ roomId, clientMessageId, text });
  const m1 = await send(lab.id, "search-p1", "zzquasarwidget one");
  const m2 = await send(lab.id, "search-p2", "zzquasarwidget two");
  const m3 = await send(lab.id, "search-p3", "zzquasarwidget three");
  const jp = await send(lab.id, "search-p4", "蒼穹のデザイン検索テストです");
  const deleted = await send(lab.id, "search-p5", "zzquasarwidget deleted");
  await backend.deleteMessage({ messageId: deleted.id });

  const page1 = await backend.searchMessages({
    query: "  zzquasarwidget  ",
    limit: 2,
  });
  assert.equal(page1.hits.length, 2);
  assert.ok(page1.nextCursor);
  assert.equal(typeof page1.tookMs, "number");
  for (const hit of page1.hits) {
    assert.equal(hit.roomName, "search-lab");
    assert.equal(hit.message.roomId, lab.id);
    assert.ok(hit.score > 0);
    assert.ok(hit.snippet.includes("zzquasarwidget"));
    assert.equal(hit.message.deletedAt, undefined);
  }
  const page2 = await backend.searchMessages({
    query: "zzquasarwidget",
    limit: 2,
    cursor: page1.nextCursor,
  });
  assert.equal(page2.hits.length, 1);
  assert.equal(page2.nextCursor, undefined);
  const foundIds = [...page1.hits, ...page2.hits]
    .map((hit) => hit.message.id)
    .sort();
  assert.deepEqual(foundIds, [m1.id, m2.id, m3.id].sort());
  assert.ok(!foundIds.includes(deleted.id));

  const jpRes = await backend.searchMessages({ query: "蒼穹" });
  assert.ok(
    jpRes.hits.some(
      (hit) => hit.message.id === jp.id && hit.snippet.includes("蒼穹"),
    ),
  );
  const jpPhrase = await backend.searchMessages({ query: "デザイン検索" });
  assert.ok(jpPhrase.hits.some((hit) => hit.message.id === jp.id));

  // Workspace filter: only joined rooms in the requested workspace.
  const created = await backend.workspaces.createChannel({
    workspaceId: "atlas",
    name: "search-scope",
    kind: "text",
    topic: "",
  });
  const atlasChannelId = created.channel?.id;
  assert.ok(atlasChannelId);
  const atlasMsg = await send(
    atlasChannelId,
    "search-a1",
    "zzscopewidget atlas only",
  );
  const atlasHits = await backend.searchMessages({
    query: "zzscopewidget",
    workspaceId: "atlas",
  });
  assert.deepEqual(
    atlasHits.hits.map((hit) => hit.message.id),
    [atlasMsg.id],
  );
  const chatHits = await backend.searchMessages({
    query: "zzscopewidget",
    workspaceId: "chat",
  });
  assert.equal(chatHits.hits.length, 0);

  // Joined-room isolation: another user's room never leaks into the caller's hits.
  const registered = await backend.registerEmail({
    email: "other@example.com",
    password: "long-enough-password",
    handle: "other_user",
    displayName: "Other User",
  });
  await backend.verifyEmail({ token: registered.verificationToken! });
  await backend.loginEmail({
    email: "other@example.com",
    password: "long-enough-password",
    deviceId: "other-device",
  });
  const otherRoom = await backend.createRoom({
    kind: "group",
    name: "private-search",
    topic: "",
  });
  const otherMsg = await send(
    otherRoom.id,
    "search-o1",
    "zzsecretwidget private message",
  );
  const otherHits = await backend.searchMessages({ query: "zzsecretwidget" });
  assert.deepEqual(
    otherHits.hits.map((hit) => hit.message.id),
    [otherMsg.id],
  );

  await loginDemo(backend);
  const demoHidden = await backend.searchMessages({ query: "zzsecretwidget" });
  assert.equal(demoHidden.hits.length, 0);
});
