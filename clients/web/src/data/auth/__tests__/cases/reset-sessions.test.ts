import assert from "node:assert/strict";
import test from "node:test";
import { totpCode } from "../../../../core/auth/totp.ts";
import { AUTH_TOKEN_KEY, createAuthController } from "../../controller.ts";
import { createMemoryStorage } from "../../backend.ts";
import {
  createVerifiedUser,
  DAY,
  enableTotp,
  expectError,
  expectOk,
  harness,
  linkToken,
  loginSession,
  resetMailLink,
  totpSecretForPrimaryUser,
} from "../helpers.ts";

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
