import assert from "node:assert/strict";
import test from "node:test";
import {
  DEMO_EMAIL,
  DEMO_MFA_EMAIL,
  DEMO_MFA_PASSWORD,
  DEMO_PASSWORD,
  DEMO_TOTP_CODE,
  DOCUMENT_ROOM_ID,
  FORUM_ROOM_ID,
  createMockBackend,
  expectReason,
  loginDemo,
  makeBackend,
  memoryStorage,
} from "./helpers.ts";

test("SSR-safe fresh instances, deterministic seed, isolated storage persistence", async () => {
  const { backend: a } = makeBackend();
  const { backend: b } = makeBackend();
  assert.notEqual(a, b);
  assert.equal(a.latency, 0);
  assert.equal(a.getActiveToken(), null);
  await assert.rejects(() => a.getMe(), expectReason("unauthenticated"));

  // Mutating one instance does not touch another.
  const snapA = a.snapshot();
  assert.ok(
    snapA.rooms.some(
      (room) => room.id === FORUM_ROOM_ID && room.kind === "forum",
    ),
  );
  assert.ok(
    snapA.rooms.some(
      (room) => room.id === DOCUMENT_ROOM_ID && room.kind === "document",
    ),
  );
  const schema = a.snapshot();
  assert.equal(schema.rooms.length, b.snapshot().rooms.length);
  assert.equal(schema.seq, b.snapshot().seq);

  const storage = memoryStorage();
  const first = createMockBackend({
    latencyMs: 0,
    storage,
    now: () => 1_760_000_000_000,
  });
  const session = await loginDemo(first);
  assert.equal(storage.raw.size, 1);
  assert.equal(first.getActiveToken(), session.token);

  // New instance on the same storage restores auth state.
  const restored = createMockBackend({
    latencyMs: 0,
    storage,
    now: () => 1_760_000_000_000,
  });
  assert.equal(restored.getActiveToken(), session.token);
  const me = await restored.getMe();
  assert.equal(me.email, DEMO_EMAIL);

  // Separate storage gets fresh anonymous state.
  const other = createMockBackend({
    latencyMs: 0,
    storage: memoryStorage(),
    now: () => 1_760_000_000_000,
  });
  assert.equal(other.getActiveToken(), null);

  // Corrupt storage falls back to seeding.
  const corrupt = memoryStorage();
  corrupt.setItem("chat.mock.api.v1", "{not-json");
  const recovered = createMockBackend({ latencyMs: 0, storage: corrupt });
  assert.equal(recovered.getActiveToken(), null);
  await assert.rejects(
    () => recovered.getMe(),
    expectReason("unauthenticated"),
  );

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
    () =>
      backend.registerEmail({
        email: "new@example.com",
        password: "short",
        handle: "new_user",
      }),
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
  const token =
    registered.verificationToken ??
    backend.peekVerificationToken("new@example.com");
  assert.ok(token);

  // Unverified login returns stable action hint.
  await assert.rejects(
    () =>
      backend.loginEmail({
        email: "new@example.com",
        password: "long-enough-password",
        deviceId: "dev-1",
      }),
    expectReason("email_not_verified", (e) =>
      assert.equal(e.action, "verify_email"),
    ),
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
  const resetToken =
    resetReq.resetToken ?? backend.peekPasswordResetToken(DEMO_EMAIL);
  assert.ok(resetToken);
  await assert.rejects(
    () => backend.resetPassword({ token: resetToken, newPassword: "short" }),
    expectReason("invalid_argument"),
  );
  await assert.rejects(
    () =>
      backend.resetPassword({
        token: "nope",
        newPassword: "new-long-password",
      }),
    expectReason("invalid_argument"),
  );
  await backend.resetPassword({
    token: resetToken,
    newPassword: "new-long-password",
  });
  await assert.rejects(
    () =>
      backend.loginEmail({
        email: DEMO_EMAIL,
        password: DEMO_PASSWORD,
        deviceId: "dev-2",
      }),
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
    expectReason("invalid_argument", (e) =>
      assert.equal(e.field, "currentPassword"),
    ),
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
    () =>
      backend.confirmTotpEnrollment({
        ceremonyId: enroll.ceremonyId,
        code: "000000",
      }),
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
  const registration = await backend.beginPasskeyRegistration({
    name: "Test Key",
  });
  const registered = await backend.finishPasskeyRegistration({
    ceremonyId: registration.ceremonyId,
    credentialJson: JSON.stringify({ id: "cred-1", type: "public-key" }),
  });
  assert.equal(registered.name, "Test Key");
  assert.ok(
    (await backend.listPasskeys()).passkeys.some((p) => p.id === registered.id),
  );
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
  assert.ok(
    identities.identities.some((identity) => identity.provider === "github"),
  );
  const link = await backend.beginOidcLink({ providerId: "google" });
  assert.match(link.startUrl, /^https:\/\//);
  await assert.rejects(
    () => backend.unlinkOidcIdentity({ providerId: "missing" }),
    expectReason("not_found"),
  );
  await backend.unlinkOidcIdentity({ providerId: "github" });
  assert.equal(
    (await backend.listIdentities()).identities.some(
      (identity) => identity.provider === "github",
    ),
    false,
  );
});
