/* Pure core/api contracts: auth state, validation, error shape, transport, selectors. */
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

const api = await import("../index.ts");
const {
  ChatApiError,
  apiErrors,
  authReducer,
  createInitialAuthState,
  createTransportClient,
  isChatApiError,
  toChatApiError,
  normalizeEmail,
  validateEmail,
  validatePassword,
  validateHandle,
  validateDisplayName,
  validateDeviceId,
  validateTotpCode,
  validateDocumentTitle,
  validateDocumentBody,
  validateForumTitle,
  validateForumBody,
  validateForumComment,
  roomUnreadCount,
  buildCommentChildrenIndex,
  canDeleteMessage,
  canEditMessage,
  sortForumPosts,
  findRoom,
} = api;

test("auth reducer covers anonymous/login/mfa/verify/step-up/logout states", () => {
  let state = createInitialAuthState();
  assert.equal(state.status, "anonymous");
  assert.equal(state.user, null);

  state = authReducer(state, { type: "loginStarted", email: "alex@example.com" });
  assert.equal(state.status, "authenticating");
  assert.equal(state.pendingEmail, "alex@example.com");

  const challenge = {
    challengeToken: "mfa_1",
    expiresAt: "2026-01-01T00:00:00.000Z",
    methods: ["totp"] as const,
  };
  state = authReducer(state, {
    type: "mfaRequired",
    challenge: { ...challenge, methods: [...challenge.methods] },
  });
  assert.equal(state.status, "mfa_required");
  assert.equal(state.mfaChallenge?.challengeToken, "mfa_1");

  const user = {
    id: "alex",
    handle: "alex",
    displayName: "Alex Kim",
    email: "alex@example.com",
    emailVerified: true,
  };
  const session = {
    token: "ct1_x",
    sessionId: "s1",
    expiresAt: "2026-01-08T00:00:00.000Z",
    user,
    authMethod: "password" as const,
    mfaVerified: true,
    emailVerified: true,
  };
  state = authReducer(state, { type: "loginSucceeded", session });
  assert.equal(state.status, "authenticated");
  assert.equal(state.user?.displayName, "Alex Kim");
  assert.equal(state.mfaChallenge, null);

  state = authReducer(state, { type: "stepUpGranted", stepUpExpiresAt: "2026-01-01T00:05:00.000Z" });
  assert.equal(state.stepUpExpiresAt, "2026-01-01T00:05:00.000Z");
  assert.equal(state.session?.stepUpExpiresAt, "2026-01-01T00:05:00.000Z");

  state = authReducer(state, {
    type: "loginFailed",
    error: apiErrors.invalidCredentials().toShape(),
  });
  assert.equal(state.status, "error");
  assert.equal(state.error?.reason, "invalid_credentials");
  const cleared = authReducer(state, { type: "clearError" });
  assert.equal(cleared.error, null);
  assert.equal(cleared.status, "anonymous");

  state = authReducer(state, { type: "registered", email: "new@example.com" });
  assert.equal(state.status, "email_verification_required");
  assert.equal(state.pendingEmail, "new@example.com");
  assert.equal(authReducer(state, { type: "emailVerified" }).status, "anonymous");
  assert.equal(authReducer(state, { type: "signedOut" }).session, null);

  // Clear error when no error is a reference-preserving no-op.
  const clean = createInitialAuthState();
  assert.equal(authReducer(clean, { type: "clearError" }), clean);
});

test("validation helpers mirror proto limits", () => {
  assert.equal(normalizeEmail("  Alex@Example.COM "), "alex@example.com");
  assert.equal(validateEmail("alex@example.com"), null);
  assert.ok(validateEmail("nope"));
  assert.ok(validateEmail("a@b.co" + "x".repeat(260)));
  assert.equal(validatePassword("123456789012"), null);
  assert.ok(validatePassword("short"));
  assert.ok(validatePassword("x".repeat(129)));
  assert.equal(validateHandle("alex_1"), null);
  assert.ok(validateHandle("ab"));
  assert.ok(validateHandle("Bad-Handle"));
  assert.equal(validateDisplayName("Alex Kim"), null);
  assert.ok(validateDisplayName("   "));
  assert.equal(validateDeviceId("device-1_A"), null);
  assert.ok(validateDeviceId("has space"));
  assert.equal(validateTotpCode("123456"), null);
  assert.ok(validateTotpCode("12345"));
  assert.equal(validateDocumentTitle("Design notes"), null);
  assert.ok(validateDocumentTitle("😀".repeat(161)));
  assert.equal(validateDocumentBody("x".repeat(100_000)), null);
  assert.ok(validateDocumentBody("x".repeat(100_001)));
  assert.ok(validateForumTitle("  "));
  assert.ok(validateForumTitle("x".repeat(201)));
  assert.ok(validateForumBody(" "));
  assert.ok(validateForumComment(" \n "));
  assert.equal(validateForumComment("hello"), null);
});

test("ChatApiError shape, helpers, and wire normalization", () => {
  const conflict = apiErrors.preferenceConflict(4);
  assert.equal(conflict.reason, "preference_version_conflict");
  assert.equal(conflict.currentRevision, 4);
  assert.equal(conflict.retryable, true);
  assert.equal(conflict.toShape().currentRevision, 4);
  assert.equal(conflict.toJSON().reason, "preference_version_conflict");
  assert.equal(conflict.code, "failed_precondition");

  const notImpl = apiErrors.notImplemented();
  assert.equal(notImpl.reason, "not_implemented");
  assert.equal(isChatApiError(notImpl), true);
  assert.equal(isChatApiError(new Error("x")), false);
  assert.equal(toChatApiError(notImpl), notImpl);

  const fromWire = toChatApiError({ reason: "unauthenticated", message: "Sign in" });
  assert.ok(fromWire instanceof ChatApiError);
  assert.equal(fromWire.reason, "unauthenticated");
  assert.equal(fromWire.message, "Sign in");

  const nested = toChatApiError({ error: { reason: "invalid_argument", field: "email" } });
  assert.equal(nested.reason, "invalid_argument");
  assert.equal(nested.field, "email");

  const stepUp = apiErrors.stepUpRequired();
  assert.equal(stepUp.reason, "step_up_required");
  assert.equal(stepUp.stepUpMaxAgeS, 300);
  assert.equal(apiErrors.unavailable("later", 500).retryAfterMs, 500);
  assert.equal(toChatApiError("boom").reason, "internal");
  assert.equal(toChatApiError(42).message, "Unexpected API failure");
});

test("createTransportClient maps nested methods, errors, and unsubscribe", async () => {
  const calls: Array<{ method: string; input: unknown }> = [];
  let unsubscribeCalls = 0;
  const transport = {
    async call(method: string, input?: unknown): Promise<unknown> {
      calls.push({ method, input });
      if (method === "auth.loginEmail") {
        if ((input as { password: string }).password === "bad") {
          throw { reason: "invalid_credentials", message: "Bad credentials" };
        }
        return { session: { token: "ct1_ok" } };
      }
      if (method === "session.getPreferences") return { version: 2 };
      return { ok: true };
    },
    subscribe(rooms: string[], onEvent: (event: never) => void) {
      onEvent({ kind: "ready", ready: { rooms, readyAtMs: 1 } } as never);
      return () => {
        unsubscribeCalls += 1;
      };
    },
  } as Parameters<typeof createTransportClient>[0];
  const client = createTransportClient(transport);
  const result = await client.auth.loginEmail({
    email: "alex@example.com",
    password: "ok",
    deviceId: "dev-1",
  });
  assert.equal(result.session?.token, "ct1_ok");
  assert.equal(calls[0]?.method, "auth.loginEmail");

  await assert.rejects(
    () =>
      client.auth.loginEmail({
        email: "alex@example.com",
        password: "bad",
        deviceId: "dev-1",
      }),
    (error: unknown) =>
      error instanceof ChatApiError && error.reason === "invalid_credentials",
  );

  const events: unknown[] = [];
  const unsubscribe = client.realtime.subscribe(["design"], (event) => events.push(event));
  assert.equal(events.length, 1);
  unsubscribe();
  assert.equal(unsubscribeCalls, 1);

  await client.rooms.markRead({ roomId: "design", upToSeq: 3 });
  assert.equal(calls.at(-1)?.method, "rooms.markRead");

  // Transport without push support fails clearly on subscribe.
  const unaryOnly = createTransportClient({ call: async () => ({}) });
  assert.throws(
    () => unaryOnly.realtime.subscribe(["design"], () => {}),
    (error: unknown) => error instanceof ChatApiError && error.reason === "not_implemented",
  );
});

test("API selectors: unread clamp, edit/delete permissions, forum sort + children", () => {
  const room = {
    id: "r1",
    kind: "group" as const,
    name: "general",
    topic: "",
    ownerId: "alex",
    lastSeq: 10,
    lastActivityAtMs: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
  };
  assert.equal(roomUnreadCount(room, null), 10);
  assert.equal(
    roomUnreadCount(room, {
      roomId: "r1",
      userId: "alex",
      lastReadSeq: 4,
      updatedAt: "2026-01-01T00:00:00.000Z",
    }),
    6,
  );
  assert.equal(
    roomUnreadCount(room, {
      roomId: "r1",
      userId: "alex",
      lastReadSeq: 99,
      updatedAt: "2026-01-01T00:00:00.000Z",
    }),
    0,
  );
  assert.equal(findRoom([room], "r1")?.id, "r1");
  assert.equal(findRoom([room], null), null);

  const message = {
    id: "m1",
    roomId: "r1",
    roomSeq: 1,
    senderId: "alex",
    clientMessageId: "c1",
    kind: "text" as const,
    text: "hello",
    attachments: [],
    createdAt: "2026-01-01T00:00:00.000Z",
  };
  assert.equal(canEditMessage(message, "alex"), true);
  assert.equal(canEditMessage(message, "maya"), false);
  assert.equal(canEditMessage({ ...message, kind: "system" }, "alex"), false);
  assert.equal(canEditMessage({ ...message, deletedAt: "now" }, "alex"), false);
  assert.equal(canDeleteMessage(message, "alex"), true);
  assert.equal(canDeleteMessage(message, "maya"), false);
  assert.equal(canDeleteMessage(message, "maya", "admin"), true);
  assert.equal(canDeleteMessage(message, null), false);

  const posts = [
    {
      id: "p1",
      roomId: "f",
      roomSeq: 1,
      authorId: "alex",
      clientPostId: "c1",
      title: "low",
      body: "b",
      score: 1,
      upvotes: 1,
      downvotes: 0,
      myVote: "none" as const,
      commentCount: 0,
      pinned: false,
      tags: [],
      createdAt: "2026-01-01T00:00:00.000Z",
    },
    {
      id: "p2",
      roomId: "f",
      roomSeq: 2,
      authorId: "alex",
      clientPostId: "c2",
      title: "pinned low",
      body: "b",
      score: 0,
      upvotes: 0,
      downvotes: 0,
      myVote: "none" as const,
      commentCount: 0,
      pinned: true,
      tags: [],
      createdAt: "2026-01-01T00:00:00.000Z",
    },
    {
      id: "p3",
      roomId: "f",
      roomSeq: 3,
      authorId: "alex",
      clientPostId: "c3",
      title: "deleted",
      body: "",
      score: 99,
      upvotes: 99,
      downvotes: 0,
      myVote: "none" as const,
      commentCount: 0,
      pinned: false,
      tags: [],
      createdAt: "2026-01-01T00:00:00.000Z",
      deletedAt: "2026-01-01T00:00:00.000Z",
    },
  ];
  assert.deepEqual(
    sortForumPosts(posts, "top").map((p) => p.id),
    ["p2", "p1"],
  );
  assert.deepEqual(
    sortForumPosts(posts, "new").map((p) => p.id),
    ["p2", "p1"],
  );

  const comments = [
    {
      id: "c1",
      parentCommentId: "",
      postId: "p1",
    },
    {
      id: "c2",
      parentCommentId: "c1",
      postId: "p1",
    },
    {
      id: "c3",
      parentCommentId: "c1",
      postId: "p1",
    },
  ] as unknown as Parameters<typeof buildCommentChildrenIndex>[0];
  const index = buildCommentChildrenIndex(comments);
  assert.equal(index.get("root")?.length, 1);
  assert.deepEqual(
    index.get("c1")?.map((c) => c.id),
    ["c2", "c3"],
  );
});
