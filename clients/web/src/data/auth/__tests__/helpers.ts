import assert from "node:assert/strict";
import { totpCode } from "../../../core/auth/totp.ts";
import {
  AUTH_STORAGE_KEY,
  createMemoryStorage,
  type StorageLike,
} from "../backend.ts";
import { createAuthController, type AuthController } from "../controller.ts";
import type { AuthErrorReason, AuthResult } from "../../../core/auth/types.ts";

export const MIN = 60_000;
export const DAY = 24 * 60 * MIN;

export function deterministicRandom(seedStart = 7) {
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

export interface Harness {
  storage: StorageLike;
  clock: { t: number };
  client: AuthController;
  newClient: () => AuthController;
}

export function harness(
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

export function expectOk<T>(result: AuthResult<T>): T {
  assert.equal(
    result.ok,
    true,
    result.ok ? "" : `unexpected error: ${JSON.stringify(result.error)}`,
  );
  return (result as { ok: true; value: T }).value;
}

export function expectError<T>(
  result: AuthResult<T>,
  reason: AuthErrorReason,
): void {
  assert.equal(result.ok, false, `expected ${reason}`);
  if (!result.ok) assert.equal(result.error.reason, reason);
}

export function stateDoc(storage: StorageLike): any {
  const raw = storage.getItem(AUTH_STORAGE_KEY);
  assert.ok(raw, "auth document should be persisted");
  return JSON.parse(raw);
}

/** Preview-inspection helper: read the seeded TOTP secret from the mock document. */
export function totpSecretForPrimaryUser(storage: StorageLike): string {
  const doc = stateDoc(storage);
  return doc.totp[doc.users[0].id].secretBase32;
}

export function linkToken(link: string): string {
  const hash = link.split("#")[1] ?? "";
  const params = new URLSearchParams(hash);
  return params.get("token") ?? "";
}

export function verifyMailLink(client: AuthController, email: string): string {
  const mail = client.backend
    .previewOutbox(email)
    .find((entry) => entry.kind === "verify_email");
  assert.ok(mail?.link, "verification mail should exist");
  return linkToken(mail.link);
}

export function resetMailLink(client: AuthController, email: string): string {
  const mail = client.backend
    .previewOutbox(email)
    .find((entry) => entry.kind === "reset_password");
  assert.ok(mail?.link, "reset mail should exist");
  return mail.link;
}

export function createVerifiedUser(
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

export function loginSession(
  h: Harness,
  email = "ada@example.com",
  password = "correct horse battery staple",
) {
  const outcome = expectOk(h.client.login(email, password));
  assert.equal(outcome.kind, "session");
  if (outcome.kind !== "session") throw new Error("expected session");
  return outcome.grant;
}

export function enableTotp(h: Harness): string[] {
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
