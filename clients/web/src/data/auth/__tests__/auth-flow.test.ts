/* End-to-end mock auth backend + controller tests (Node, no network).
 * Run with: node --test src/data/auth/__tests__/auth-flow.test.ts */

import assert from "node:assert/strict";
import test from "node:test";
import { totpCode } from "../../../core/auth/totp.ts";
import {
  AUTH_STORAGE_KEY,
  createMemoryStorage,
  type StorageLike,
} from "../backend.ts";
import {
  AUTH_TOKEN_KEY,
  createAuthController,
  type AuthController,
} from "../controller.ts";
import type {
  AuthErrorReason,
  AuthResult,
  SecurityOverview,
  SessionOutcome,
} from "../../../core/auth/types.ts";

const MIN = 60_000;
const DAY = 24 * 60 * MIN;

function deterministicRandom(seedStart = 7) {
  let seed = seedStart >>> 0;
  return (length: number): Uint8Array => {
    const bytes = new Uint8Array(length);
    for (let i = 0; i < length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      bytes[i] = (seed >>> 24) & 0xff;
    }
    return bytes;
  };
}

interface Harness {
  storage: StorageLike;
  clock: { t: number };
  client: AuthController;
  newClient: () => AuthController;
}

function harness(
  storage = createMemoryStorage(),
  start = 1_760_000_000_000,
): Harness {
  const clock = { t: start };
  const make = () =>
    createAuthController({
      storage,
      now: () => clock.t,
      randomBytes: deterministicRandom(start % 100000),
      getUserAgent: () =>
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/140.0 Safari/537.36",
    });
  const client = make();
  client.hydrate();
  return { storage, clock, client, newClient: make };
}

function expectOk<T>(result: AuthResult<T>): T {
  assert.equal(
    result.ok,
    true,
    result.ok ? "" : `unexpected error: ${JSON.stringify(result.error)}`,
  );
  return (result as { ok: true; value: T }).value;
}

function expectError<T>(result: AuthResult<T>, reason: AuthErrorReason): void {
  assert.equal(result.ok, false, `expected ${reason}`);
  if (!result.ok) assert.equal(result.error.reason, reason);
}

function stateDoc(storage: StorageLike): any {
  const raw = storage.getItem(AUTH_STORAGE_KEY);
  assert.ok(raw, "auth document should be persisted");
  return JSON.parse(raw);
}

/** Preview-inspection helper: read the seeded TOTP secret from the mock document. */
function totpSecretForPrimaryUser(storage: StorageLike): string {
  const doc = stateDoc(storage);
  return doc.totp[doc.users[0].id].secretBase32;
}

function linkToken(link: string): string {
  const hash = link.split("#")[1] ?? "";
  const params = new URLSearchParams(hash);
  return params.get("token") ?? "";
}

function verifyMailLink(client: AuthController, email: string): string {
  const mail = client.backend
    .previewOutbox(email)
    .find((entry) => entry.kind === "verify_email");
  assert.ok(mail?.link, "verification mail should exist");
  return linkToken(mail.link);
}

function resetMailLink(client: AuthController, email: string): string {
  const mail = client.backend
    .previewOutbox(email)
    .find((entry) => entry.kind === "reset_password");
  assert.ok(mail?.link, "reset mail should exist");
  return mail.link;
}

function createVerifiedUser(
  h: Harness,
  email = "ada@example.com",
  password = "correct horse battery staple",
  handle = "ada_lovelace",
) {
  expectOk(
    h.client.register({ email, password, handle, displayName: "Ada Lovelace" }),
  );
  const token = verifyMailLink(h.client, email);
  expectOk(h.client.verifyEmail(token));
  return password;
}

function loginSession(
  h: Harness,
  email = "ada@example.com",
  password = "correct horse battery staple",
) {
  const outcome = expectOk(h.client.login(email, password));
  assert.equal(outcome.kind, "session");
  if (outcome.kind !== "session") throw new Error("expected session");
  return outcome.grant;
}

test("registration is enumeration-safe and verification tokens rotate", () => {
  const h = harness();
  expectError(
    h.client.register({
      email: "not-an-email",
      password: "long enough password",
      handle: "valid_handle",
      displayName: "A",
    }),
    "invalid_email",
  );
  expectError(
    h.client.register({
      email: "ada@example.com",
      password: "short",
      handle: "valid_handle",
      displayName: "A",
    }),
    "invalid_password",
  );
  expectError(
    h.client.register({
      email: "ada@example.com",
      password: "long enough password",
      handle: "admin",
      displayName: "A",
    }),
    "invalid_handle",
  );

  expectOk(
    h.client.register({
      email: "  Ada@Example.COM ",
      password: "correct horse battery staple",
      handle: "ada_lovelace",
      displayName: "",
    }),
  );
  const users = stateDoc(h.storage).users;
  assert.equal(users.length, 1);
  assert.equal(users[0].email, "ada@example.com");
  assert.equal(
    users[0].displayName,
    "ada_lovelace",
    "display name defaults to handle",
  );
  assert.equal(users[0].emailVerified, false);
  assert.equal(
    h.client.getSnapshot().status,
    "anonymous",
    "registration never signs in",
  );
  assert.equal(h.storage.getItem(AUTH_TOKEN_KEY), null);

  // Duplicate email/handle still returns the same empty success and adds no record.
  expectOk(
    h.client.register({
      email: "ada@example.com",
      password: "another long password",
      handle: "other_handle",
      displayName: "Other",
    }),
  );
  expectOk(
    h.client.register({
      email: "other@example.com",
      password: "another long password",
      handle: "ada_lovelace",
      displayName: "Other",
    }),
  );
  assert.equal(stateDoc(h.storage).users.length, 1);
  assert.equal(
    stateDoc(h.storage).outbox.length,
    1,
    "no mail for enumeration-safe retries",
  );

  // Login blocked until verification, but only after a valid password.
  const unverified = h.client.login(
    "ada@example.com",
    "correct horse battery staple",
  );
  expectError(unverified, "email_not_verified");
  expectError(
    h.client.login("ada@example.com", "wrong password 123456"),
    "invalid_credentials",
  );
  expectError(
    h.client.login("nobody@example.com", "correct horse battery staple"),
    "invalid_credentials",
  );

  const firstToken = verifyMailLink(h.client, "ada@example.com");
  expectOk(h.client.resendVerificationEmail("ada@example.com"));
  expectError(h.client.verifyEmail(firstToken), "invalid_token");
  expectError(
    h.client.verifyEmail("ctv1_totally_invalid_token_value"),
    "invalid_token",
  );
  const secondToken = verifyMailLink(h.client, "ada@example.com");
  assert.notEqual(firstToken, secondToken);
  const verified = expectOk(h.client.verifyEmail(secondToken));
  assert.equal(verified.emailVerified, true);
  expectError(h.client.verifyEmail(secondToken), "invalid_token");
  // Unknown resend is still a generic success.
  expectOk(h.client.resendVerificationEmail("ghost@example.com"));
});

test("login failures lock out exponentially, then succeed and persist across reload", () => {
  const h = harness();
  createVerifiedUser(h);
  for (let i = 0; i < 5; i++) {
    expectError(
      h.client.login("ada@example.com", "wrong password 123456"),
      "invalid_credentials",
    );
  }
  // Sixth attempt inside the delay is rejected without checking the password.
  const limited = h.client.login(
    "ada@example.com",
    "correct horse battery staple",
  );
  assert.equal(limited.ok, false);
  if (!limited.ok) {
    assert.equal(limited.error.reason, "rate_limited");
    assert.equal(limited.error.retryAfterMs, 1000);
  }
  h.clock.t += 1000;
  // After waiting, a wrong password counts as failure 6 and doubles the delay.
  expectError(
    h.client.login("ada@example.com", "wrong password 123456"),
    "invalid_credentials",
  );
  const limitedAgain = h.client.login(
    "ada@example.com",
    "correct horse battery staple",
  );
  assert.equal(limitedAgain.ok, false);
  if (!limitedAgain.ok) {
    assert.equal(limitedAgain.error.reason, "rate_limited");
    assert.equal(limitedAgain.error.retryAfterMs, 2000);
  }
  h.clock.t += 2000;

  const grant = loginSession(h);
  assert.equal(grant.user.email, "ada@example.com");
  assert.equal(grant.mfaVerified, false);
  assert.equal(grant.emailVerified, true);
  assert.equal(grant.authMethod, "password");
  assert.match(grant.token, /^ct1_/);
  assert.ok(
    h.storage.getItem(AUTH_TOKEN_KEY),
    "session token persisted separately",
  );
  assert.equal(h.client.getSnapshot().status, "authenticated");
  assert.equal(h.client.getSnapshot().user?.email, "ada@example.com");
  assert.ok(grant.stepUpExpiresAt > h.clock.t);

  // New tab/controller resumes from localStorage.
  const resumed = h.newClient();
  assert.equal(resumed.getSnapshot().status, "loading");
  resumed.hydrate();
  assert.equal(resumed.getSnapshot().status, "authenticated");
  assert.equal(resumed.getSnapshot().user?.handle, "ada_lovelace");
  expectOk(resumed.getSecurityOverview());

  // Signed-out controller can't see anything.
  resumed.logout();
  assert.equal(resumed.getSnapshot().status, "anonymous");
  assert.equal(h.storage.getItem(AUTH_TOKEN_KEY), null);
  expectError(resumed.getSecurityOverview(), "unauthenticated");
});

test("change password requires freshness, current password and policy", () => {
  const h = harness();
  createVerifiedUser(h);
  loginSession(h);
  const overview = expectOk(h.client.getSecurityOverview()) as SecurityOverview;
  assert.equal(overview.hasPassword, true);

  expectError(
    h.client.changePassword(
      "wrong current password",
      "new correct horse battery",
    ),
    "invalid_credentials",
  );
  expectError(
    h.client.changePassword("correct horse battery staple", "too short"),
    "invalid_password",
  );
  expectOk(
    h.client.changePassword(
      "correct horse battery staple",
      "brand new correct horse battery",
    ),
  );

  h.client.logout();
  expectError(
    h.client.login("ada@example.com", "correct horse battery staple"),
    "invalid_credentials",
  );
  loginSession(h, "ada@example.com", "brand new correct horse battery");

  // Step-up window expires after five minutes.
  h.clock.t += 5 * MIN + 1;
  expectError(
    h.client.changePassword(
      "brand new correct horse battery",
      "third correct horse battery",
    ),
    "step_up_required",
  );
  expectOk(
    h.client.stepUp({
      method: "password",
      code: "brand new correct horse battery",
    }),
  );
  const fresh = h.client.getSnapshot();
  assert.ok((fresh.stepUpExpiresAt ?? 0) > h.clock.t);
  expectOk(
    h.client.changePassword(
      "brand new correct horse battery",
      "third correct horse battery",
    ),
  );
});

function enableTotp(h: Harness): string[] {
  const enrollment = expectOk(h.client.beginTotpEnrollment());
  assert.match(
    enrollment.otpauthUri,
    /^otpauth:\/\/totp\/Chat%3A|^otpauth:\/\/totp\/Chat:/,
  );
  assert.equal(enrollment.secretBase32.length, 32);

  const wrong = h.client.confirmTotpEnrollment(enrollment.ceremonyId, "000000");
  assert.equal(wrong.ok, false);
  if (!wrong.ok) {
    assert.equal(wrong.error.reason, "invalid_code");
    assert.equal(wrong.error.attemptsRemaining, 4);
  }
  const code = totpCode(enrollment.secretBase32, h.clock.t);
  const confirmed = expectOk(
    h.client.confirmTotpEnrollment(enrollment.ceremonyId, code),
  );
  assert.equal(confirmed.recoveryCodes.length, 10);
  for (const recoveryCode of confirmed.recoveryCodes) {
    assert.match(recoveryCode, /^ctr1_[A-Z2-7]{4}(-[A-Z2-7]{4}){3}$/);
  }
  // Ceremony is single-use.
  expectError(
    h.client.confirmTotpEnrollment(enrollment.ceremonyId, code),
    "invalid_ceremony",
  );
  return confirmed.recoveryCodes;
}

test("TOTP enrollment yields recovery codes and gates login with one-time codes", () => {
  const h = harness();
  createVerifiedUser(h);
  loginSession(h);

  // Create a second active session to confirm enabling TOTP revokes others.
  const second = expectOk(
    h.client.backend.loginEmail(
      "ada@example.com",
      "correct horse battery staple",
      { deviceId: "web_second", deviceName: "Second browser" },
    ),
  );
  assert.equal(second.kind, "session");

  const recoveryCodes = enableTotp(h);
  let overview = expectOk(h.client.getSecurityOverview());
  assert.equal(overview.mfa.totpEnabled, true);
  assert.equal(overview.mfa.recoveryCodesRemaining, 10);
  assert.equal(
    overview.sessions.length,
    1,
    "other sessions revoked when TOTP turns on",
  );

  // New login now returns an MFA challenge and no session/token.
  h.client.logout();
  const pending = h.client.login(
    "ada@example.com",
    "correct horse battery staple",
  );
  const outcome = expectOk(pending);
  assert.equal(outcome.kind, "mfa");
  if (outcome.kind !== "mfa") throw new Error("expected mfa");
  assert.deepEqual(outcome.challenge.methods, ["totp", "recovery_code"]);
  assert.equal(h.client.getSnapshot().status, "anonymous");
  assert.equal(h.storage.getItem(AUTH_TOKEN_KEY), null);
  assert.equal(outcome.challenge.email, "ada@example.com");

  // Wrong TOTP counts down attempts without consuming the challenge.
  const failed = h.client.completeMfa(
    outcome.challenge.challengeToken,
    "totp",
    "000000",
  );
  assert.equal(failed.ok, false);
  if (!failed.ok) {
    assert.equal(failed.error.reason, "invalid_code");
    assert.equal(failed.error.attemptsRemaining, 4);
  }

  h.clock.t += 30_000;
  const okSession = expectOk(
    h.client.completeMfa(
      outcome.challenge.challengeToken,
      "totp",
      totpCode(totpSecretForPrimaryUser(h.storage), h.clock.t),
    ),
  ) as SessionOutcome;
  assert.equal(okSession.grant.mfaVerified, true);
  assert.equal(okSession.grant.authMethod, "password");
  assert.equal(h.client.getSnapshot().status, "authenticated");

  // Challenge token is single-use.
  expectError(
    h.client.completeMfa(outcome.challenge.challengeToken, "totp", "123456"),
    "mfa_challenge_expired",
  );

  // Recovery code login works once; reuse fails.
  h.client.logout();
  h.clock.t += 30_000;
  const mfa2 = expectOk(
    h.client.login("ada@example.com", "correct horse battery staple"),
  );
  assert.equal(mfa2.kind, "mfa");
  if (mfa2.kind !== "mfa") throw new Error("expected mfa");
  expectError(
    h.client.completeMfa(
      mfa2.challenge.challengeToken,
      "recovery_code",
      "ctr1_AAAA-BBBB-CCCC-DDDD",
    ),
    "invalid_code",
  );
  const used = expectOk(
    h.client.completeMfa(
      mfa2.challenge.challengeToken,
      "recovery_code",
      recoveryCodes[0].toLowerCase(),
    ),
  );
  assert.equal(used.kind, "session");

  overview = expectOk(h.client.getSecurityOverview());
  assert.equal(overview.mfa.recoveryCodesRemaining, 9);

  h.client.logout();
  const mfa3 = expectOk(
    h.client.login("ada@example.com", "correct horse battery staple"),
  );
  assert.equal(mfa3.kind, "mfa");
  if (mfa3.kind !== "mfa") throw new Error("expected mfa");
  expectError(
    h.client.completeMfa(
      mfa3.challenge.challengeToken,
      "recovery_code",
      recoveryCodes[0],
    ),
    "invalid_code",
  );

  // A used TOTP code cannot be replayed within the ±1 window, even for step-up.
  const totpSecret = totpSecretForPrimaryUser(h.storage);
  const mfa3Code = totpCode(totpSecret, h.clock.t);
  expectOk(
    h.client.completeMfa(mfa3.challenge.challengeToken, "totp", mfa3Code),
  );
  h.clock.t += 30_000;
  expectError(
    h.client.stepUp({ method: "totp", code: mfa3Code }),
    "invalid_code",
  );
  h.clock.t += 30_000;
  expectOk(
    h.client.stepUp({ method: "totp", code: totpCode(totpSecret, h.clock.t) }),
  );
});

test("disable and regenerate require proof; recovery codes invalidate together", () => {
  const h = harness();
  createVerifiedUser(h);
  loginSession(h);
  const codes = enableTotp(h);

  // Advance to expire step-up; sensitive calls ask for it first.
  h.clock.t += 6 * MIN;
  expectError(
    h.client.disableTotp(
      "totp",
      totpCode(totpSecretForPrimaryUser(h.storage), h.clock.t),
    ),
    "step_up_required",
  );
  h.clock.t += 30_000;
  const secret = totpSecretForPrimaryUser(h.storage);
  expectOk(
    h.client.stepUp({ method: "totp", code: totpCode(secret, h.clock.t) }),
  );

  h.clock.t += 30_000;
  const regenerated = expectOk(
    h.client.regenerateRecoveryCodes("totp", totpCode(secret, h.clock.t)),
  );
  assert.equal(regenerated.recoveryCodes.length, 10);
  assert.notDeepEqual(regenerated.recoveryCodes, codes);
  assert.equal(
    expectOk(h.client.getSecurityOverview()).mfa.recoveryCodesRemaining,
    10,
  );

  // Old code no longer works; new one does (when logging in later).
  h.clock.t += 30_000;
  expectOk(h.client.disableTotp("recovery_code", regenerated.recoveryCodes[3]));
  const overview = expectOk(h.client.getSecurityOverview());
  assert.equal(overview.mfa.totpEnabled, false);
  assert.equal(overview.mfa.recoveryCodesRemaining, 0);
  expectError(
    h.client.disableTotp("recovery_code", regenerated.recoveryCodes[4]),
    "invalid_request",
  );
});

test("passkeys: add, remove, login (MFA satisfied), step-up, and last-method guard", () => {
  const h = harness();
  createVerifiedUser(h);
  loginSession(h);
  const added = expectOk(h.client.addPasskey("  Work laptop  "));
  assert.equal(added.name, "Work laptop");
  assert.equal(added.transports[0], "internal");
  assert.equal(expectOk(h.client.getSecurityOverview()).passkeys.length, 1);
  expectError(h.client.addPasskey(""), "invalid_passkey_name");

  h.client.logout();
  const passkeyOutcome = h.client.loginWithPasskey();
  const passkeyValue = expectOk(passkeyOutcome);
  assert.equal(passkeyValue.kind, "session");
  if (passkeyValue.kind === "session") {
    assert.equal(passkeyValue.grant.authMethod, "passkey");
    assert.equal(passkeyValue.grant.mfaVerified, true);
  }
  const overview = expectOk(h.client.getSecurityOverview());
  assert.equal(overview.passkeys[0].lastUsedAt, h.clock.t);

  h.clock.t += 6 * MIN;
  expectError(h.client.removePasskey(added.id), "step_up_required");
  const stepped = expectOk(h.client.stepUpWithPasskey());
  assert.ok(stepped.stepUpExpiresAt > h.clock.t);
  assert.ok((h.client.getSnapshot().stepUpExpiresAt ?? 0) > h.clock.t);
  expectError(h.client.removePasskey("pk_missing"), "not_found");
  expectOk(h.client.removePasskey(added.id));
  assert.equal(expectOk(h.client.getSecurityOverview()).passkeys.length, 0);

  // OIDC-only account cannot unlink its last way in.
  h.client.logout();
  const provider = h.client.backend.listOidcProviders()[0];
  const auth = expectOk(h.client.backend.beginOidcAuth(provider.id, "login"));
  const params = new URLSearchParams(auth.authorizeUrl.split("#")[1]);
  const exchange = expectOk(
    h.client.exchangeOidcCallback(
      params.get("code") ?? "",
      params.get("state") ?? "",
    ),
  );
  assert.equal(exchange.kind, "session");
  if (exchange.kind !== "session") throw new Error("expected session");
  const oidcEmail = exchange.grant.user.email;
  assert.equal(oidcEmail, `${provider.id}.member@sso.fast.chat`);
  assert.equal(exchange.grant.authMethod, "oidc");
  expectError(
    h.client.exchangeOidcCallback("cta_reused", params.get("state") ?? ""),
    "invalid_grant",
  );
  const before = expectOk(h.client.getSecurityOverview());
  assert.equal(before.identities.length, 1);
  assert.equal(before.hasPassword, false);
  expectError(h.client.unlinkOidc("northstar"), "last_auth_method");
  // Add a passkey, then unlink is allowed since passkey remains.
  expectOk(h.client.addPasskey("Laptop"));
  expectOk(h.client.unlinkOidc("northstar"));
  assert.equal(expectOk(h.client.getSecurityOverview()).identities.length, 0);
});

test("OIDC link flow handles new link, conflict, callback reuse and state errors", () => {
  const h = harness();
  createVerifiedUser(h);
  loginSession(h);
  const before = expectOk(h.client.getSecurityOverview());
  assert.equal(before.providers.length, 2);
  assert.equal(before.identities.length, 0);

  const link = expectOk(h.client.linkOidc("northstar"));
  assert.match(link.startUrl, /^\/auth\/callback\/#/);
  const params = new URLSearchParams(link.startUrl.split("#")[1]);
  assert.equal(params.get("intent"), "link");
  const linked = expectOk(
    h.client.exchangeOidcCallback(
      params.get("code") ?? "",
      params.get("state") ?? "",
    ),
  );
  assert.equal(linked.kind, "linked");
  assert.equal(
    expectOk(h.client.getSecurityOverview()).identities[0].provider,
    "northstar",
  );

  // Can't link the same provider twice.
  expectError(h.client.linkOidc("northstar"), "identity_linked_elsewhere");
  // Reusing the one-time code fails.
  expectError(
    h.client.exchangeOidcCallback(
      params.get("code") ?? "",
      params.get("state") ?? "",
    ),
    "invalid_grant",
  );
  // Unknown provider.
  expectError(h.client.linkOidc("unknown-idp"), "oidc_provider_unavailable");
  // Tampered state fails, and a fresh link for the second provider works.
  const link2 = expectOk(h.client.linkOidc("campus"));
  const params2 = new URLSearchParams(link2.startUrl.split("#")[1]);
  expectError(
    h.client.exchangeOidcCallback(params2.get("code") ?? "", "cts_wrong"),
    "invalid_grant",
  );
  // The failed exchange consumed nothing usable; a fresh link completes.
  const link3 = expectOk(h.client.linkOidc("campus"));
  const params3 = new URLSearchParams(link3.startUrl.split("#")[1]);
  const linked3 = expectOk(
    h.client.exchangeOidcCallback(
      params3.get("code") ?? "",
      params3.get("state") ?? "",
    ),
  );
  assert.equal(linked3.kind, "linked");
  if (linked3.kind === "linked") assert.equal(linked3.provider, "campus");

  // Unlink works with password fallback.
  expectOk(h.client.unlinkOidc("northstar"));
  expectError(h.client.unlinkOidc("northstar"), "identity_not_linked");
  expectOk(h.client.unlinkOidc("campus"));
  expectError(h.client.unlinkOidc("campus"), "identity_not_linked");

  // Logged-out link start is unauthenticated.
  h.client.logout();
  expectError(h.client.linkOidc("northstar"), "unauthenticated");
});

test("password reset is generic, single-use, revokes sessions and keeps TOTP", () => {
  const h = harness();
  createVerifiedUser(h);
  loginSession(h);
  enableTotp(h);

  // Unknown email returns success without mail.
  expectOk(h.client.requestPasswordReset("ghost@example.com"));
  assert.equal(h.client.backend.previewOutbox("ghost@example.com").length, 0);

  expectOk(h.client.requestPasswordReset("ada@example.com"));
  const firstLink = resetMailLink(h.client, "ada@example.com");
  expectOk(h.client.requestPasswordReset("ada@example.com"));
  const secondLink = resetMailLink(h.client, "ada@example.com");
  const firstToken = linkToken(firstLink);
  const secondToken = linkToken(secondLink);
  assert.notEqual(firstToken, secondToken);
  assert.match(
    new URL(secondLink, "http://localhost").hash,
    /email=ada%40example\.com/,
  );

  // Requesting a reset revokes old tokens; settings changed none of the sessions yet.
  expectError(
    h.client.resetPassword(firstToken, "a fresh correct horse battery"),
    "invalid_token",
  );
  expectError(
    h.client.resetPassword(secondToken, "too short"),
    "invalid_password",
  );
  expectOk(
    h.client.resetPassword(secondToken, "a fresh correct horse battery"),
  );
  assert.equal(
    h.client.getSnapshot().status,
    "anonymous",
    "reset signs no one in and drops local session",
  );
  expectError(
    h.client.resetPassword(secondToken, "another fresh correct horse"),
    "invalid_token",
  );

  // All sessions were revoked by the reset.
  const stale = h.newClient();
  stale.hydrate();
  assert.equal(stale.getSnapshot().status, "anonymous");

  // New password works and TOTP is still enabled (so login yields MFA).
  const login = expectOk(
    h.client.login("ada@example.com", "a fresh correct horse battery"),
  );
  assert.equal(login.kind, "mfa");
  if (login.kind === "mfa") {
    h.clock.t += 30_000;
    const secret = totpSecretForPrimaryUser(h.storage);
    const session = expectOk(
      h.client.completeMfa(
        login.challenge.challengeToken,
        "totp",
        totpCode(secret, h.clock.t),
      ),
    );
    assert.equal(session.kind, "session");
  }
});

test("session list, revoke, refresh rotation, logout all and expiry", () => {
  const h = harness();
  createVerifiedUser(h);
  const grant1 = loginSession(h);
  const second = expectOk(
    h.client.backend.loginEmail(
      "ada@example.com",
      "correct horse battery staple",
      { deviceId: "web_second", deviceName: "Phone browser" },
    ),
  );
  assert.equal(second.kind, "session");
  if (second.kind !== "session") throw new Error("expected session");
  h.storage.setItem(AUTH_TOKEN_KEY, second.grant.token);
  h.client.reloadFromStorage();

  const overview = expectOk(h.client.getSecurityOverview());
  assert.equal(overview.sessions.length, 2);
  const current = overview.sessions.find((entry) => entry.current);
  const other = overview.sessions.find((entry) => !entry.current);
  assert.equal(current?.deviceName, "Phone browser");
  assert.equal(other?.id, grant1.sessionId);
  assert.match(current?.userAgent ?? "", /Chrome/);

  expectError(h.client.revokeSession("ses_missing"), "not_found");
  expectOk(h.client.revokeSession(grant1.sessionId));
  assert.equal(expectOk(h.client.getSecurityOverview()).sessions.length, 1);

  // Old token was revoked at the backend.
  h.storage.setItem(AUTH_TOKEN_KEY, grant1.token);
  h.client.reloadFromStorage();
  assert.equal(h.client.getSnapshot().status, "anonymous");
  assert.equal(h.storage.getItem(AUTH_TOKEN_KEY), null);

  // Login again for refresh rotation.
  h.storage.removeItem(AUTH_TOKEN_KEY);
  loginSession(h);
  const before = h.storage.getItem(AUTH_TOKEN_KEY);
  expectOk(h.client.refreshSession());
  const after = h.storage.getItem(AUTH_TOKEN_KEY);
  assert.ok(after);
  assert.notEqual(before, after, "refresh rotates the opaque token");
  h.client.logout();
  assert.equal(h.client.getSnapshot().status, "anonymous");
  expectError(h.client.backend.resume(after ?? ""), "session_revoked");

  // Logout all session and expiry.
  loginSession(h);
  const active = expectOk(h.client.getSecurityOverview());
  // The second session from earlier in this test is still alive until logout all.
  assert.ok(active.sessions.length >= 1);
  expectOk(h.client.logoutAll());
  assert.equal(h.client.getSnapshot().status, "anonymous");
  assert.equal(loginSession(h).user.email, "ada@example.com");
  h.clock.t += 30 * DAY + 1;
  expectError(h.client.getSecurityOverview(), "session_expired");
  assert.equal(h.client.getSnapshot().status, "anonymous");
});

test("demo seed exposes alex@example.com only when requested", () => {
  const off = createAuthController({
    storage: createMemoryStorage(),
    seedDemo: false,
  });
  off.hydrate();
  expectError(
    off.login("alex@example.com", "demo-password"),
    "invalid_credentials",
  );

  const on = createAuthController({
    storage: createMemoryStorage(),
    seedDemo: true,
  });
  on.hydrate();
  const outcome = expectOk(on.login("alex@example.com", "demo-password"));
  assert.equal(outcome.kind, "session");
  assert.equal(on.getSnapshot().status, "authenticated");
  assert.equal(on.getSnapshot().user?.email, "alex@example.com");
  assert.equal(on.getSnapshot().user?.displayName, "Alex Kim");
});
