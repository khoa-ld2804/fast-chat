import assert from "node:assert/strict";
import test from "node:test";
import { AUTH_TOKEN_KEY } from "../../controller.ts";
import type { SecurityOverview } from "../../../../core/auth/types.ts";
import {
  createVerifiedUser,
  expectError,
  expectOk,
  harness,
  loginSession,
  stateDoc,
  verifyMailLink,
  MIN,
} from "../helpers.ts";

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
