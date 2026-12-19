/* Mock backend contract tests: deterministic, storage-injectable, pure Node. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      context.parentURL &&
      !path.extname(specifier)
    ) {
      const base = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier);
      for (const candidate of [base + ".ts", base + ".tsx", path.join(base, "index.ts")]) {
        if (fs.existsSync(candidate)) {
          return { url: pathToFileURL(candidate).href, shortCircuit: true };
        }
      }
    }
    return nextResolve(specifier, context);
  },
});

const { ChatApiError, createTransportClient } = await import("../../../core/api/index.ts");
const {
  createMockBackend,
  createMockTransport,
  DEMO_EMAIL,
  DEMO_MFA_EMAIL,
  DEMO_MFA_PASSWORD,
  DEMO_PASSWORD,
  DEMO_TOTP_CODE,
  DOCUMENT_ROOM_ID,
  FORUM_ROOM_ID,
} = await import("../mock-backend.ts");
const { createChatPreferencesTransport } = await import("../preferences-transport.ts");

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
    raw: map,
  };
}

function makeBackend(options: Record<string, unknown> = {}) {
  let now = 1_760_000_000_000;
  const backend = createMockBackend({
    latencyMs: 0,
    storage: null,
    now: () => now,
    ...options,
  });
  return {
    backend,
    advance(ms: number) {
      now += ms;
    },
  };
}

async function loginDemo(backend: ReturnType<typeof createMockBackend>) {
  const result = await backend.loginEmail({
    email: DEMO_EMAIL,
    password: DEMO_PASSWORD,
    deviceId: "test-device",
    deviceName: "Test device",
  });
  assert.ok(result.session, "demo login returns session");
  return result.session;
}

function expectReason(reason: string, extra?: (error: InstanceType<typeof ChatApiError>) => void) {
  return (error: unknown) => {
    assert.ok(error instanceof ChatApiError, `expected ChatApiError, got ${String(error)}`);
    assert.equal(error.reason, reason);
    extra?.(error);
    return true;
  };
}

test("SSR-safe fresh instances, deterministic seed, isolated storage persistence", async () => {
  const { backend: a } = makeBackend();
  const { backend: b } = makeBackend();
  assert.notEqual(a, b);
  assert.equal(a.latency, 0);
  assert.equal(a.getActiveToken(), null);
  await assert.rejects(() => a.getMe(), expectReason("unauthenticated"));

  // Mutating one instance does not touch another.
  const snapA = a.snapshot();
  assert.ok(snapA.rooms.some((room) => room.id === FORUM_ROOM_ID && room.kind === "forum"));
  assert.ok(snapA.rooms.some((room) => room.id === DOCUMENT_ROOM_ID && room.kind === "document"));
  const schema = a.snapshot();
  assert.equal(schema.rooms.length, b.snapshot().rooms.length);
  assert.equal(schema.seq, b.snapshot().seq);

  const storage = memoryStorage();
  const first = createMockBackend({ latencyMs: 0, storage, now: () => 1_760_000_000_000 });
  const session = await loginDemo(first);
  assert.equal(storage.raw.size, 1);
  assert.equal(first.getActiveToken(), session.token);

  // New instance on the same storage restores auth state.
  const restored = createMockBackend({ latencyMs: 0, storage, now: () => 1_760_000_000_000 });
  assert.equal(restored.getActiveToken(), session.token);
  const me = await restored.getMe();
  assert.equal(me.email, DEMO_EMAIL);

  // Separate storage gets fresh anonymous state.
  const other = createMockBackend({ latencyMs: 0, storage: memoryStorage(), now: () => 1_760_000_000_000 });
  assert.equal(other.getActiveToken(), null);

  // Corrupt storage falls back to seeding.
  const corrupt = memoryStorage();
  corrupt.setItem("chat.mock.api.v1", "{not-json");
  const recovered = createMockBackend({ latencyMs: 0, storage: corrupt });
  assert.equal(recovered.getActiveToken(), null);
  await assert.rejects(() => recovered.getMe(), expectReason("unauthenticated"));

  // Reset clears auth and mutations.
  restored.reset();
  assert.equal(restored.getActiveToken(), null);
});

test("register/login/verify/password validation and session lifecycle", async () => {
  const { backend } = makeBackend();

  await assert.rejects(
    () =>
      backend.registerEmail({
        email: "bad-email",
        password: "long-enough-password",
        handle: "new_user",
      }),
    expectReason("invalid_argument", (e) => assert.equal(e.field, "email")),
  );
  await assert.rejects(
    () => backend.registerEmail({ email: "new@example.com", password: "short", handle: "new_user" }),
    expectReason("invalid_argument", (e) => assert.equal(e.field, "password")),
  );
  await assert.rejects(
    () =>
      backend.registerEmail({
        email: "new@example.com",
        password: "long-enough-password",
        handle: "No-Hyphens",
      }),
    expectReason("invalid_argument", (e) => assert.equal(e.field, "handle")),
  );
  await assert.rejects(
    () =>
      backend.registerEmail({
        email: DEMO_EMAIL,
        password: "long-enough-password",
        handle: "new_user",
      }),
    expectReason("already_exists", (e) => assert.equal(e.field, "email")),
  );

  const registered = await backend.registerEmail({
    email: "New@Example.com ",
    password: "long-enough-password",
    handle: "new_user",
    displayName: "New User",
  });
  assert.ok(registered.userId);
  const token = registered.verificationToken ?? backend.peekVerificationToken("new@example.com");
  assert.ok(token);

  // Unverified login returns stable action hint.
  await assert.rejects(
    () =>
      backend.loginEmail({
        email: "new@example.com",
        password: "long-enough-password",
        deviceId: "dev-1",
      }),
    expectReason("email_not_verified", (e) => assert.equal(e.action, "verify_email")),
  );

  await assert.rejects(
    () => backend.verifyEmail({ token: "bad-token" }),
    expectReason("invalid_argument"),
  );
  const verified = await backend.verifyEmail({ token });
  assert.equal(verified.userId, registered.userId);
  // Single-use token.
  await assert.rejects(
    () => backend.verifyEmail({ token }),
    expectReason("invalid_argument"),
  );

  await assert.rejects(
    () =>
      backend.loginEmail({
        email: "new@example.com",
        password: "wrong-password",
        deviceId: "dev-1",
      }),
    expectReason("invalid_credentials"),
  );
  await assert.rejects(
    () =>
      backend.loginEmail({
        email: "new@example.com",
        password: "long-enough-password",
        deviceId: "bad device!",
      }),
    expectReason("invalid_argument", (e) => assert.equal(e.field, "deviceId")),
  );

  const result = await backend.loginEmail({
    email: "new@example.com",
    password: "long-enough-password",
    deviceId: "dev-1",
    deviceName: "Laptop",
  });
  assert.ok(result.session);
  assert.match(result.session.token, /^ct1_mock_/);
  assert.equal(result.session.user.displayName, "New User");
  assert.equal(result.session.emailVerified, true);
  assert.equal(result.session.mfaVerified, false);

  const me = await backend.getMe();
  assert.equal(me.email, "new@example.com");
  assert.equal(me.emailVerified, true);

  // Refresh rotates token and invalidates the old one.
  const refreshed = await backend.refreshSession();
  assert.notEqual(refreshed.token, result.session.token);
  assert.equal(backend.getActiveToken(), refreshed.token);

  const sessions = await backend.listSessions();
  assert.equal(sessions.sessions.length, 1);
  assert.equal(sessions.sessions[0]?.current, true);
  const sessionId = sessions.sessions[0]!.id;
  await backend.revokeSession({ sessionId });
  assert.equal(backend.getActiveToken(), null);
  await assert.rejects(() => backend.getMe(), expectReason("unauthenticated"));

  // Password reset + change password flows.
  const resetReq = await backend.requestPasswordReset({ email: DEMO_EMAIL });
  const resetToken = resetReq.resetToken ?? backend.peekPasswordResetToken(DEMO_EMAIL);
  assert.ok(resetToken);
  await assert.rejects(
    () => backend.resetPassword({ token: resetToken, newPassword: "short" }),
    expectReason("invalid_argument"),
  );
  await assert.rejects(
    () => backend.resetPassword({ token: "nope", newPassword: "new-long-password" }),
    expectReason("invalid_argument"),
  );
  await backend.resetPassword({ token: resetToken, newPassword: "new-long-password" });
  await assert.rejects(
    () =>
      backend.loginEmail({ email: DEMO_EMAIL, password: DEMO_PASSWORD, deviceId: "dev-2" }),
    expectReason("invalid_credentials"),
  );
  const relog = await backend.loginEmail({
    email: DEMO_EMAIL,
    password: "new-long-password",
    deviceId: "dev-2",
  });
  assert.ok(relog.session);
  await assert.rejects(
    () =>
      backend.changePassword({
        currentPassword: "wrong",
        newPassword: "another-long-password",
      }),
    expectReason("invalid_argument", (e) => assert.equal(e.field, "currentPassword")),
  );
  await backend.changePassword({
    currentPassword: "new-long-password",
    newPassword: "another-long-password",
  });
  await backend.logoutAll();
  await assert.rejects(() => backend.getMe(), expectReason("unauthenticated"));
});

test("MFA challenge/TOTP/recovery, passkey, OIDC, identities, step-up", async () => {
  const { backend } = makeBackend();

  // MFA login returns challenge (no session yet).
  const mfaLogin = await backend.loginEmail({
    email: DEMO_MFA_EMAIL,
    password: DEMO_MFA_PASSWORD,
    deviceId: "mfa-device",
  });
  assert.equal(mfaLogin.session, undefined);
  const challenge = mfaLogin.mfa!;
  assert.ok(challenge.challengeToken);
  assert.deepEqual(challenge.methods, ["totp", "recovery_code"]);

  await assert.rejects(
    () =>
      backend.completeMfa({
        challengeToken: challenge.challengeToken,
        method: "totp",
        code: "000000",
      }),
    expectReason("invalid_code", (e) => assert.equal(e.field, "code")),
  );
  const completed = await backend.completeMfa({
    challengeToken: challenge.challengeToken,
    method: "totp",
    code: DEMO_TOTP_CODE,
  });
  assert.ok(completed.session);
  assert.equal(completed.session.mfaVerified, true);
  const mfaStatus = await backend.getMfaStatus();
  assert.equal(mfaStatus.totpEnabled, true);
  assert.equal(mfaStatus.recoveryCodesRemaining, 10);

  // Recovery code is single-use.
  const secondLogin = await backend.loginEmail({
    email: DEMO_MFA_EMAIL,
    password: DEMO_MFA_PASSWORD,
    deviceId: "mfa-device-2",
  });
  const recoveryChallenge = secondLogin.mfa!;
  const recovery = (await backend.getMfaStatus()).recoveryCodesRemaining;
  assert.equal(recovery, 10);
  // Use first seeded recovery code (seed values are recovery-1000? read from codes via error attempts not exposed; regenerate returns known codes after step-up).
  const stepUp = await backend.stepUp({
    proof: { kind: "totp", code: DEMO_TOTP_CODE },
  });
  assert.ok(stepUp.stepUpExpiresAt);
  await assert.rejects(
    () => backend.stepUp({ proof: { kind: "password", password: "wrong" } }),
    expectReason("invalid_code"),
  );
  const regenerated = await backend.regenerateRecoveryCodes({
    method: "totp",
    code: DEMO_TOTP_CODE,
  });
  const firstCode = regenerated.recoveryCodes[0]!;
  const done = await backend.completeMfa({
    challengeToken: recoveryChallenge.challengeToken,
    method: "recovery_code",
    code: firstCode,
  });
  assert.ok(done.session);
  assert.equal((await backend.getMfaStatus()).recoveryCodesRemaining, 9);
  await assert.rejects(
    () =>
      backend.completeMfa({
        challengeToken: recoveryChallenge.challengeToken,
        method: "recovery_code",
        code: firstCode,
      }),
    expectReason("invalid_code"),
  );

  // Disable TOTP via recovery, then enroll again with demo code.
  await assert.rejects(
    () =>
      backend.disableTotp({
        method: "totp",
        code: "bad",
      }),
    expectReason("invalid_code"),
  );
  await backend.disableTotp({ method: "totp", code: DEMO_TOTP_CODE });
  assert.equal((await backend.getMfaStatus()).totpEnabled, false);
  const enroll = await backend.beginTotpEnrollment();
  assert.match(enroll.otpauthUri, /^otpauth:\/\/totp\//);
  await assert.rejects(
    () => backend.confirmTotpEnrollment({ ceremonyId: enroll.ceremonyId, code: "000000" }),
    expectReason("invalid_code"),
  );
  const confirmed = await backend.confirmTotpEnrollment({
    ceremonyId: enroll.ceremonyId,
    code: DEMO_TOTP_CODE,
  });
  assert.equal(confirmed.recoveryCodes.length, 10);

  // Passkey registration + assertion login.
  await loginDemo(backend);
  const passkeys = await backend.listPasskeys();
  assert.ok(passkeys.passkeys.length >= 1);
  const registration = await backend.beginPasskeyRegistration({ name: "Test Key" });
  const registered = await backend.finishPasskeyRegistration({
    ceremonyId: registration.ceremonyId,
    credentialJson: JSON.stringify({ id: "cred-1", type: "public-key" }),
  });
  assert.equal(registered.name, "Test Key");
  assert.ok((await backend.listPasskeys()).passkeys.some((p) => p.id === registered.id));
  await assert.rejects(
    () => backend.deletePasskey({ passkeyId: "missing" }),
    expectReason("not_found"),
  );
  await backend.deletePasskey({ passkeyId: registered.id });

  const assertion = await backend.beginPasskeyAssertion({
    purpose: "login",
    deviceId: "passkey-device",
    deviceName: "Passkey Laptop",
  });
  const asserted = await backend.finishPasskeyAssertion({
    ceremonyId: assertion.ceremonyId,
    credentialJson: JSON.stringify({ id: "cred-1" }),
  });
  assert.equal(asserted.auth?.session?.authMethod, "passkey");
  assert.equal(asserted.auth?.session?.mfaVerified, true);
  assert.match(asserted.auth?.session?.token ?? "", /^ct1_mock_/);

  // OIDC providers + code exchange + identity link/unlink.
  const providers = await backend.listOidcProviders();
  assert.deepEqual(
    providers.providers.map((p) => p.id),
    ["github", "google"],
  );
  await assert.rejects(
    () => backend.exchangeAuthCode({ code: "bad", deviceId: "dev-oidc" }),
    expectReason("invalid_argument"),
  );
  const oidcLogin = await backend.exchangeAuthCode({
    code: "cta_demo_code",
    deviceId: "dev-oidc",
    deviceName: "Browser",
  });
  assert.equal(oidcLogin.session?.authMethod, "oidc");
  const identities = await backend.listIdentities();
  assert.ok(identities.identities.some((identity) => identity.provider === "github"));
  const link = await backend.beginOidcLink({ providerId: "google" });
  assert.match(link.startUrl, /^https:\/\//);
  await assert.rejects(
    () => backend.unlinkOidcIdentity({ providerId: "missing" }),
    expectReason("not_found"),
  );
  await backend.unlinkOidcIdentity({ providerId: "github" });
  assert.equal(
    (await backend.listIdentities()).identities.some((identity) => identity.provider === "github"),
    false,
  );
});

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
  assert.equal((await backend.listRooms()).rooms.some((room) => room.id === created.id), false);

  // History + idempotent send.
  const history = await backend.getHistory({ roomId: "design", limit: 2 });
  assert.equal(history.messages.length, 2);
  assert.equal(history.hasMore, true);
  const fullHistory = await backend.getHistory({ roomId: "design", limit: 200 });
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
    () => backend.sendMessage({ roomId: "design", clientMessageId: "empty", text: "   " }),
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
  const edited = await backend.editMessage({ messageId: sent.id, text: "Edited" });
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
  const afterDelete = await backend.getHistory({ roomId: "design", limit: 200 });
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
  const marked = await backend.markRead({ roomId: "design", upToSeq: beforeRoom.lastSeq + 100 });
  assert.equal(marked.lastReadSeq, beforeRoom.lastSeq);
  const afterRoom = await backend.getRoom({ roomId: "design" });
  assert.equal(afterRoom.unread, 0);
  const readStates = await backend.getReadStates({ roomIds: ["design", "missing"] });
  assert.equal(readStates.readStates.length, 1);
  assert.equal(readStates.readStates[0]?.lastReadSeq, beforeRoom.lastSeq);
});

test("forum posts/comments CRUD, depth limit, idempotent votes + room events", async () => {
  const { backend } = makeBackend();
  await loginDemo(backend);
  const events: unknown[] = [];
  const unsubscribe = backend.subscribe(FORUM_ROOM_ID ? [FORUM_ROOM_ID] : [], (event) => {
    if (event.kind === "room") events.push(event.event);
  });
  // flush ready/presence microtasks
  await Promise.resolve();

  const top = await backend.listForumPosts({ roomId: FORUM_ROOM_ID, sort: "top" });
  assert.equal(top.posts[0]?.id, "fp-1");
  assert.equal(top.posts[0]?.pinned, true);
  const newest = await backend.listForumPosts({ roomId: FORUM_ROOM_ID, sort: "new" });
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
    (await backend.listForumComments({ postId: created.post.id })).comments.length,
    1,
  );
  assert.equal(
    (await backend.listForumComments({
      postId: created.post.id,
      parentCommentId: rootRes.comment.id,
    })).comments.length,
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
    expectReason("invalid_argument", (e) => assert.equal(e.field, "parentCommentId")),
  );

  // Votes: no-op emits no event/seq; changes emit absolute totals.
  const seqBeforeNoop = (await backend.getRoom({ roomId: FORUM_ROOM_ID })).lastSeq;
  const eventsBeforeNoop = events.length;
  const noop = await backend.setForumVote({
    targetType: "post",
    targetId: created.post.id,
    value: "none",
  });
  assert.equal(noop.score, 0);
  assert.equal((await backend.getRoom({ roomId: FORUM_ROOM_ID })).lastSeq, seqBeforeNoop);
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
  assert.deepEqual(down, { score: -1, upvotes: 0, downvotes: 1, myVote: "down" });
  const cleared = await backend.setForumVote({
    targetType: "post",
    targetId: created.post.id,
    value: "none",
  });
  assert.deepEqual(cleared, { score: 0, upvotes: 0, downvotes: 0, myVote: "none" });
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
    await backend.listForumComments({ postId: created.post.id, parentCommentId: rootRes.comment.id })
  ).comments.find((comment) => comment.id === replyRes.comment.id)!;
  assert.ok(tombComment.deletedAt);
  assert.equal(tombComment.body, "");
  const afterDeletePost = await backend.deleteForumPost({ postId: created.post.id });
  assert.deepEqual(afterDeletePost, {});
  await backend.deleteForumPost({ postId: created.post.id });
  const deletedPost = (await backend.listForumPosts({ roomId: FORUM_ROOM_ID })).posts.find(
    (post) => post.id === created.post.id,
  );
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
    expectReason("invalid_argument", (e) => assert.equal(e.field, "bodyMarkdown")),
  );

  const events: Array<{ type: string; roomSeq: number; document?: { revision: number } }> = [];
  const unsubscribe = backend.subscribe([DOCUMENT_ROOM_ID], (event) => {
    if (event.kind === "room") events.push(event.event as (typeof events)[number]);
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
    expectReason("failed_precondition", (e) => assert.equal(e.currentRevision, 2)),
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
    expectReason("invalid_argument", (e) => assert.equal(e.field, "clientRequestId")),
  );
  await assert.rejects(
    () =>
      backend.updatePreferences({
        appearance,
        expectedVersion: -1,
        clientRequestId: "req-3",
      }),
    expectReason("invalid_argument", (e) => assert.equal(e.field, "expectedVersion")),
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
    () => backend.createUpload({ filename: " ", contentType: "image/png", size: 10 }),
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
    expectReason("invalid_argument", (e) => assert.equal(e.field, "attachmentIds")),
  );
  const completed = await backend.completeUpload({ attachmentId: upload.attachmentId });
  assert.equal(completed.status, "ready");
  assert.equal(completed.kind, "image");
  assert.equal(completed.contentType, "image/png");
  assert.equal((await backend.completeUpload({ attachmentId: upload.attachmentId })).status, "ready");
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
  const unsubscribe = backend.subscribe(["design"], (event) => rawEvents.push(event));
  await Promise.resolve();
  const kinds = rawEvents.map((entry) => entry.kind);
  assert.deepEqual(kinds.slice(0, 2), ["ready", "presence"]);
  const ready = rawEvents[0] as { ready?: { rooms: string[] } };
  assert.deepEqual(ready.ready?.rooms, ["design"]);

  const presence = await backend.getPresence({ roomId: "design" });
  assert.ok(presence.userIds.includes("alex"));
  assert.ok(presence.userIds.includes("maya"));

  await backend.sendTyping({ roomId: "design", typing: true });
  const typingEvent = rawEvents.find((entry) => entry.kind === "typing")?.event as
    | { roomId: string; userId: string; typing: boolean }
    | undefined;
  assert.deepEqual(
    { roomId: typingEvent?.roomId, userId: typingEvent?.userId, typing: typingEvent?.typing },
    { roomId: "design", userId: "alex", typing: true },
  );

  await backend.markRead({ roomId: "design", upToSeq: 999 });
  const userEvent = rawEvents.find((entry) => entry.kind === "user")?.event as
    | { type: string; readState?: { roomId: string; lastReadSeq: number } }
    | undefined;
  assert.equal(userEvent?.type, "read_state_updated");
  assert.equal(userEvent?.readState?.roomId, "design");
  assert.equal(userEvent?.readState?.lastReadSeq, (await backend.getRoom({ roomId: "design" })).lastSeq);

  await backend.sendMessage({
    roomId: "design",
    clientMessageId: "rt-1",
    text: "broadcast me",
  });
  const roomEvent = rawEvents.find(
    (entry) =>
      entry.kind === "room" &&
      (entry.event as { type?: string } | undefined)?.type === "message_created",
  )?.event as { roomId: string; roomSeq: number; message?: { text: string } } | undefined;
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
  const added = await backend.toggleMessageReaction({ messageId: target.id, emoji });
  const afterAdd = added.message.reactions?.find((reaction) => reaction.emoji === emoji);
  assert.ok(afterAdd);
  assert.equal(afterAdd.mine, true);
  assert.equal(afterAdd.count, (before?.count ?? 0) + 1);

  const removed = await backend.toggleMessageReaction({ messageId: target.id, emoji });
  const afterRemove = removed.message.reactions?.find((reaction) => reaction.emoji === emoji);
  if (before) {
    assert.deepEqual(afterRemove, { ...before, mine: false });
  } else {
    assert.equal(afterRemove, undefined);
  }

  const pinned = await backend.pinMessage({ messageId: target.id, pinned: true });
  assert.equal(pinned.message.pinned, true);
  const pinnedAgain = await backend.pinMessage({ messageId: target.id, pinned: true });
  assert.equal(pinnedAgain.message.pinned, true);
  const unpinned = await backend.pinMessage({ messageId: target.id, pinned: false });
  assert.equal(unpinned.message.pinned, false);
  const reloaded = await backend.getHistory({ roomId: "design", limit: 200 });
  assert.equal(reloaded.messages.find((message) => message.id === target.id)?.pinned, false);

  await assert.rejects(
    () => backend.toggleMessageReaction({ messageId: target.id, emoji: "   " }),
    expectReason("invalid_argument"),
  );
});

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
  assert.ok((await api.messages.getHistory({ roomId: "design" })).messages.length > 0);
  assert.ok((await api.forum.listForumPosts({ roomId: FORUM_ROOM_ID })).posts.length > 0);
  assert.equal((await api.documents.getDocument({ roomId: DOCUMENT_ROOM_ID })).document.revision, 1);
  const upload = await api.attachments.createUpload({
    filename: "a.txt",
    contentType: "text/plain",
    size: 12,
  });
  assert.equal((await api.attachments.completeUpload({ attachmentId: upload.attachmentId })).status, "ready");
  assert.ok((await api.session.getPreferences()).version >= 1);
  assert.ok(Array.isArray((await api.realtime.getPresence({ roomId: "design" })).userIds));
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

  const lab = await backend.createRoom({ kind: "group", name: "search-lab", topic: "" });
  const send = (roomId: string, clientMessageId: string, text: string) =>
    backend.sendMessage({ roomId, clientMessageId, text });
  const m1 = await send(lab.id, "search-p1", "zzquasarwidget one");
  const m2 = await send(lab.id, "search-p2", "zzquasarwidget two");
  const m3 = await send(lab.id, "search-p3", "zzquasarwidget three");
  const jp = await send(lab.id, "search-p4", "蒼穹のデザイン検索テストです");
  const deleted = await send(lab.id, "search-p5", "zzquasarwidget deleted");
  await backend.deleteMessage({ messageId: deleted.id });

  const page1 = await backend.searchMessages({ query: "  zzquasarwidget  ", limit: 2 });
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
  const foundIds = [...page1.hits, ...page2.hits].map((hit) => hit.message.id).sort();
  assert.deepEqual(foundIds, [m1.id, m2.id, m3.id].sort());
  assert.ok(!foundIds.includes(deleted.id));

  const jpRes = await backend.searchMessages({ query: "蒼穹" });
  assert.ok(jpRes.hits.some((hit) => hit.message.id === jp.id && hit.snippet.includes("蒼穹")));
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
  const atlasMsg = await send(atlasChannelId, "search-a1", "zzscopewidget atlas only");
  const atlasHits = await backend.searchMessages({ query: "zzscopewidget", workspaceId: "atlas" });
  assert.deepEqual(atlasHits.hits.map((hit) => hit.message.id), [atlasMsg.id]);
  const chatHits = await backend.searchMessages({ query: "zzscopewidget", workspaceId: "chat" });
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
  const otherRoom = await backend.createRoom({ kind: "group", name: "private-search", topic: "" });
  const otherMsg = await send(otherRoom.id, "search-o1", "zzsecretwidget private message");
  const otherHits = await backend.searchMessages({ query: "zzsecretwidget" });
  assert.deepEqual(otherHits.hits.map((hit) => hit.message.id), [otherMsg.id]);

  await loginDemo(backend);
  const demoHidden = await backend.searchMessages({ query: "zzsecretwidget" });
  assert.equal(demoHidden.hits.length, 0);
});
