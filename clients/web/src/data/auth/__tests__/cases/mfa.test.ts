import assert from "node:assert/strict";
import test from "node:test";
import { totpCode } from "../../../../core/auth/totp.ts";
import type { SessionOutcome } from "../../../../core/auth/types.ts";
import { AUTH_TOKEN_KEY } from "../../controller.ts";
import {
  createVerifiedUser,
  enableTotp,
  expectError,
  expectOk,
  harness,
  loginSession,
  totpSecretForPrimaryUser,
  MIN,
} from "../helpers.ts";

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
