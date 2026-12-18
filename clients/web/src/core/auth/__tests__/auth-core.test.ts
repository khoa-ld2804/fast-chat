/* Core auth tests: hashing/TOTP vectors, validation, flows and labels.
 * Run with: node --test src/core/auth/__tests__/auth-core.test.ts */

import assert from "node:assert/strict";
import test from "node:test";
import {
  base32Decode,
  base32Encode,
  canonicalRecoveryCode,
  formatRecoveryCode,
} from "../base32.ts";
import {
  MAX_PASSKEYS,
  RECOVERY_CODE_COUNT,
  SESSION_TTL_MS,
} from "../constants.ts";
import {
  availableStepUpMethods,
  canAddPasskey,
  canRemoveIdentity,
  canRemovePasskey,
  deviceLabelFromUserAgent,
  failureWindowActive,
  loginFailureDelayMs,
  looksLikeToken,
  makeDeviceId,
  maskEmail,
  remainingAuthMethodCount,
  safeEmailHint,
  stepUpRemainingMs,
  validateRegistration,
  updateRegistrationDraft,
  EMPTY_REGISTRATION,
} from "../flows.ts";
import {
  bytesToHex,
  hmacSha1,
  randomToken,
  sha256Hex,
  timingSafeEqualHex,
  utf8Bytes,
} from "../hash.ts";
import {
  errorCopy,
  formatCountdown,
  formatRelativeTime,
  formatSessionExpiry,
  formatWait,
  reasonCopy,
  shortUserAgent,
} from "../labels.ts";
import { encodeQr, qrSvgPath } from "../qr.ts";
import { hotp, totpCode, totpStep, verifyTotp } from "../totp.ts";
import {
  digitsOnly,
  isTotpCodeFormat,
  normalizeEmail,
  normalizeHandle,
  passwordStrength,
  suggestHandle,
  validateDisplayName,
  validateEmail,
  validateHandle,
  validatePasskeyName,
  validatePassword,
} from "../validation.ts";
import type { SecurityOverview } from "../types.ts";

test("sha256 known vector and token randomness helper", () => {
  assert.equal(
    sha256Hex("abc"),
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );
  assert.equal(
    sha256Hex(""),
    "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  );
  const token = randomToken("ct1_", 32);
  assert.match(token, /^ct1_[A-Za-z0-9_-]{43}$/);
  assert.notEqual(token, randomToken("ct1_", 32));
  assert.ok(timingSafeEqualHex("abcd", "abcd"));
  assert.equal(timingSafeEqualHex("abcd", "abce"), false);
  assert.equal(timingSafeEqualHex("abcd", "abc"), false);
});

test("HMAC-SHA1 RFC 2202 vectors", () => {
  // Test case 1: key = 20 × 0x0b, data = "Hi There".
  const key1 = new Uint8Array(20).fill(0x0b);
  assert.equal(
    bytesToHex(hmacSha1(key1, utf8Bytes("Hi There"))),
    "b617318655057264e28bc0b6fb378c8ef146be00",
  );
  // Test case 2: key = "Jefe", data = "what do ya want for nothing?".
  assert.equal(
    bytesToHex(
      hmacSha1(utf8Bytes("Jefe"), utf8Bytes("what do ya want for nothing?")),
    ),
    "effcdf6ae5eb2fa2d27416d5f184df9c259a7c79",
  );
});

test("base32 round-trips and recovery codes are canonical", () => {
  const seed = utf8Bytes("12345678901234567890");
  const secret = base32Encode(seed);
  assert.equal(secret, "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
  assert.deepEqual(base32Decode(secret.toLowerCase()), seed);
  assert.equal(base32Decode("not base32!"), null);

  // Recovery code: 16 random bytes -> 16 base32 chars in grouped form.
  const bytes = Uint8Array.from({ length: 16 }, (_, i) => i * 7 + 3);
  const formatted = formatRecoveryCode(bytes);
  assert.match(formatted, /^ctr1_[A-Z2-7]{4}(-[A-Z2-7]{4}){3}$/);
  assert.equal(canonicalRecoveryCode(formatted), formatted);
  assert.equal(
    canonicalRecoveryCode(formatted.toLowerCase().replace(/-/g, " ")),
    formatted,
  );
  assert.equal(canonicalRecoveryCode("ctr1_short"), null);
  assert.equal(canonicalRecoveryCode("ctr1_0000-0000-0000-0000"), null);
});

test("TOTP matches RFC 6238 SHA-1 timestamps and rejects replay", () => {
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  assert.equal(totpCode(secret, 59_000), "287082");
  assert.equal(totpCode(secret, 1_111_111_109_000), "081804");
  assert.equal(totpCode(secret, 1_234_567_890_000), "005924");
  assert.equal(totpStep(59_999), 1);
  assert.equal(hotp(base32Decode(secret)!, 1, 6), "287082");

  const now = 1_111_111_109_000;
  const current = totpCode(secret, now);
  assert.deepEqual(verifyTotp(secret, current, now, null), {
    ok: true,
    step: totpStep(now),
  });
  // Same code at the next step is inside the ±1 window unless already consumed.
  assert.equal(
    verifyTotp(secret, current, now + 30_000, totpStep(now)).ok,
    false,
  );
  // A code from two steps back is rejected.
  assert.equal(
    verifyTotp(secret, totpCode(secret, now - 60_000), now, null).ok,
    false,
  );
  assert.equal(verifyTotp(secret, "12345", now, null).ok, false);
  assert.equal(verifyTotp(secret, "abcdef", now, null).ok, false);
  assert.equal(isTotpCodeFormat("123 456"), true);
  assert.equal(isTotpCodeFormat("12345"), false);
  assert.equal(digitsOnly("12ab34-5678"), "123456");
});

test("email validation covers boundaries and normalization", () => {
  assert.equal(normalizeEmail("  Ada@Example.COM "), "ada@example.com");
  assert.deepEqual(validateEmail("  Ada@Example.COM "), {
    ok: true,
    value: "ada@example.com",
  });
  for (const bad of [
    "",
    "ab",
    "no-at.example.com",
    "a@b",
    "a@b.",
    "a@.b.com",
    "a@b..com",
    "a b@example.com",
    "a@@example.com",
    "@example.com",
    "a@exa\nmple.com",
    "a@example.com\r\nBcc:x@y.z",
  ]) {
    assert.equal(
      validateEmail(bad).ok,
      false,
      `expected invalid: ${JSON.stringify(bad)}`,
    );
  }
  const long = `${"a".repeat(60)}@${"b".repeat(190)}.com`;
  assert.equal(validateEmail(long).ok, false);
  const localOnly = `${"a".repeat(250)}@b.co`;
  assert.equal(validateEmail(localOnly).ok, false);
  assert.equal(validateEmail(`${"a".repeat(64)}@b.co`).ok, true);
});

test("password validation uses UTF-8 bytes, no composition rules", () => {
  assert.equal(validatePassword("12345678901").ok, false); // 11 bytes
  assert.equal(validatePassword("123456789012").ok, true); // 12 bytes, no rules
  assert.equal(validatePassword("é".repeat(6)).ok, true); // 12 bytes / 6 chars
  assert.equal(validatePassword("é".repeat(5)).ok, false); // 10 bytes
  assert.equal(validatePassword("a".repeat(128)).ok, true);
  assert.equal(validatePassword("a".repeat(129)).ok, false);
  assert.deepEqual(validatePassword("  spaces count  "), {
    ok: true,
    value: "  spaces count  ",
  });
});

test("password strength is guidance only and never zero for valid lengths", () => {
  assert.equal(passwordStrength("short").score, 0);
  assert.equal(passwordStrength("short").checks.length, false);
  const twelve = passwordStrength("abcdefghijkl");
  assert.equal(twelve.score >= 1, true);
  assert.equal(twelve.checks.length, true);
  const strong = passwordStrength("correct horse battery staple");
  assert.equal(strong.score, 4);
  assert.equal(strong.percent, 100);
  assert.equal(strong.checks.long, true);
  const repeated = passwordStrength("aaaaaaaaaaaaaaaaaaaa");
  assert.equal(repeated.checks.noRepeats, false);
});

test("handle validation enforces length, alphabet and reserved names", () => {
  assert.deepEqual(validateHandle("  Ada_Lovelace  "), {
    ok: true,
    value: "ada_lovelace",
  });
  assert.equal(validateHandle("ab").ok, false);
  assert.equal(validateHandle("a".repeat(33)).ok, false);
  assert.equal(validateHandle("a".repeat(32)).ok, true);
  assert.equal(validateHandle("_ada").ok, false);
  assert.equal(validateHandle("ada_").ok, false);
  assert.equal(validateHandle("ada-lovelace").ok, false);
  assert.equal(validateHandle("ada lovelace").ok, false);
  assert.equal(validateHandle("admin").ok, false);
  assert.equal(validateHandle("Support").ok, false);
  assert.equal(validateHandle("ada__lovelace").ok, true);
  assert.equal(normalizeHandle("  ADA "), "ada");
});

test("display name and passkey name limits count code points", () => {
  assert.deepEqual(validateDisplayName("  Ada  Lovelace "), {
    ok: true,
    value: "Ada  Lovelace",
  });
  assert.equal(validateDisplayName("   ").ok, false);
  assert.equal(validateDisplayName("😀".repeat(64)).ok, true);
  assert.equal(validateDisplayName("😀".repeat(65)).ok, false);
  assert.equal(validateDisplayName("Ada\u0000").ok, false);
  assert.equal(validateDisplayName("e\u0301").ok, true);
  assert.equal(
    (validateDisplayName("e\u0301") as { value: string }).value,
    "é",
  );
  assert.deepEqual(validatePasskeyName("  Work laptop "), {
    ok: true,
    value: "Work laptop",
  });
  assert.equal(validatePasskeyName("x".repeat(49)).ok, false);
  assert.equal(validatePasskeyName("").ok, false);
});

test("suggestHandle produces valid, reserved-free handles", () => {
  for (const source of [
    "Ada Lovelace",
    "admin",
    "é",
    "!!!",
    "a",
    "用户",
    "x".repeat(80),
  ]) {
    const handle = suggestHandle(source);
    assert.equal(
      validateHandle(handle).ok,
      true,
      `suggested handle invalid for ${source}: ${handle}`,
    );
    assert.ok(handle.length >= 3);
  }
  assert.equal(suggestHandle("Ada Lovelace"), "ada_lovelace");
  assert.equal(suggestHandle("admin"), "admin_me");
});

test("registration draft auto-suggests handle until edited", () => {
  let draft = updateRegistrationDraft(
    EMPTY_REGISTRATION,
    "email",
    "ada@example.com",
  );
  assert.equal(draft.handle, "ada");
  draft = updateRegistrationDraft(draft, "email", "grace.hopper@navy.mil");
  assert.equal(draft.handle, "grace_hopper");
  draft = updateRegistrationDraft(draft, "handle", "my_custom");
  assert.equal(draft.handle, "my_custom");
  draft = updateRegistrationDraft(
    { ...draft, displayName: "Ada" },
    "displayName",
    "Grace Hopper",
  );
  assert.equal(draft.handle, "my_custom", "manual handle is never overwritten");

  const good = validateRegistration({
    email: "Ada@Example.com ",
    password: "correct-horse-battery",
    handle: "Ada_Lovelace",
    displayName: "",
  });
  assert.equal(good.ok, true);
  if (good.ok) {
    assert.equal(good.value.email, "ada@example.com");
    assert.equal(good.value.handle, "ada_lovelace");
    assert.equal(good.value.displayName, "Ada_Lovelace");
  }
  const bad = validateRegistration({
    email: "nope",
    password: "short",
    handle: "admin",
    displayName: "x".repeat(65),
  });
  assert.equal(bad.ok, false);
  if (!bad.ok) {
    assert.deepEqual(
      bad.errors.map((entry) => entry.field),
      ["email", "password", "handle", "displayName"],
    );
    assert.equal(bad.errors[0].reason, "invalid_email");
  }
});

test("lockout backoff kicks in after five failures and caps at 30s", () => {
  assert.equal(loginFailureDelayMs(0), 0);
  assert.equal(loginFailureDelayMs(4), 0);
  assert.equal(loginFailureDelayMs(5), 1000);
  assert.equal(loginFailureDelayMs(6), 2000);
  assert.equal(loginFailureDelayMs(7), 4000);
  assert.equal(loginFailureDelayMs(20), 30_000);
  assert.equal(failureWindowActive(1000, 1000 + 14 * 60 * 1000), true);
  assert.equal(failureWindowActive(1000, 1000 + 15 * 60 * 1000), false);
});

function overview(partial: Partial<SecurityOverview> = {}): SecurityOverview {
  const user = {
    id: "usr_1",
    email: "ada@example.com",
    handle: "ada",
    displayName: "Ada",
    emailVerified: true,
    createdAt: 0,
  };
  return {
    user,
    hasPassword: true,
    mfa: {
      totpEnabled: false,
      recoveryCodesRemaining: 0,
      stepUpExpiresAt: null,
    },
    passkeys: [],
    sessions: [],
    identities: [],
    providers: [],
    stepUpExpiresAt: null,
    ...partial,
  };
}

const passkey = (id: string) => ({
  id,
  name: id,
  transports: ["internal"],
  backupEligible: true,
  backupState: false,
  createdAt: 0,
  lastUsedAt: null,
});

test("step-up method picker prefers passkeys/TOTP and hides password with TOTP", () => {
  assert.deepEqual(availableStepUpMethods(overview()), ["password"]);
  assert.deepEqual(
    availableStepUpMethods(
      overview({ hasPassword: false, passkeys: [passkey("pk_1")] }),
    ),
    ["passkey"],
  );
  assert.deepEqual(
    availableStepUpMethods(
      overview({
        mfa: {
          totpEnabled: true,
          recoveryCodesRemaining: 3,
          stepUpExpiresAt: null,
        },
      }),
    ),
    ["totp", "recovery_code"],
  );
  assert.deepEqual(
    availableStepUpMethods(
      overview({
        mfa: {
          totpEnabled: true,
          recoveryCodesRemaining: 0,
          stepUpExpiresAt: null,
        },
      }),
    ),
    ["totp"],
  );
  assert.deepEqual(
    availableStepUpMethods(
      overview({
        hasPassword: false,
        mfa: {
          totpEnabled: false,
          recoveryCodesRemaining: 0,
          stepUpExpiresAt: null,
        },
      }),
    ),
    [],
  );
  assert.equal(stepUpRemainingMs(1000, 500), 500);
  assert.equal(stepUpRemainingMs(1000, 1500), 0);
  assert.equal(stepUpRemainingMs(null, 500), 0);
});

test("removal guards keep at least one auth method and the passkey cap", () => {
  const passwordOnly = overview();
  assert.equal(remainingAuthMethodCount(passwordOnly, "password"), 0);
  assert.equal(
    canRemovePasskey(passwordOnly, passkey("pk_x")).reason,
    "not_found",
  );

  const pks = overview({ hasPassword: false, passkeys: [passkey("pk_1")] });
  assert.equal(canRemovePasskey(pks, passkey("pk_1")).ok, false);
  assert.equal(
    canRemovePasskey(pks, passkey("pk_1")).reason,
    "last_auth_method",
  );

  const withTotp = overview({
    hasPassword: false,
    passkeys: [passkey("pk_1")],
    mfa: {
      totpEnabled: true,
      recoveryCodesRemaining: 10,
      stepUpExpiresAt: null,
    },
  });
  assert.equal(canRemovePasskey(withTotp, passkey("pk_1")).ok, true);

  const identityOnly = overview({
    hasPassword: false,
    identities: [
      {
        provider: "northstar",
        displayName: "Northstar",
        email: "a@b.c",
        emailVerified: true,
        createdAt: 0,
      },
    ],
  });
  assert.equal(canRemoveIdentity(identityOnly, "northstar").ok, false);
  assert.equal(
    canRemoveIdentity(identityOnly, "northstar").reason,
    "last_auth_method",
  );
  assert.equal(
    canRemoveIdentity(identityOnly, "other").reason,
    "identity_not_linked",
  );

  const many = overview({
    passkeys: Array.from({ length: MAX_PASSKEYS }, (_, i) =>
      passkey(`pk_${i}`),
    ),
  });
  assert.equal(canAddPasskey(many).ok, false);
  assert.equal(canAddPasskey(many).reason, "passkey_limit");
  assert.equal(canAddPasskey(overview()).ok, true);
});

test("labels map reasons calmly and never leak raw codes", () => {
  assert.match(reasonCopy("invalid_credentials").title, /doesn’t match/i);
  assert.match(reasonCopy("invalid_credentials").detail, /don’t say which/i);
  assert.equal(
    reasonCopy("totally_unknown_reason").title,
    "Something went wrong",
  );
  assert.match(
    errorCopy({ reason: "rate_limited", retryAfterMs: 2500 }).detail,
    /3 seconds/,
  );
  assert.match(
    errorCopy({ reason: "overloaded", retryAfterMs: 61_000 }).detail,
    /2 minutes/,
  );
  assert.equal(formatCountdown(0), "0:00");
  assert.equal(formatCountdown(247_000), "4:07");
  assert.equal(formatWait(1000), "1 second");
  assert.equal(formatWait(45_000), "45 seconds");
  assert.equal(formatRelativeTime(1000, 1000 + 20_000), "Just now");
  assert.equal(formatRelativeTime(0, 5 * 60_000), "5 min ago");
  assert.equal(formatRelativeTime(0, 3 * 60 * 60_000), "3 h ago");
  assert.equal(formatSessionExpiry(SESSION_TTL_MS, 0), "in 30 days");
  assert.equal(maskEmail("ada@example.com"), "ad••@example.com");
  assert.equal(maskEmail("a@example.com"), "a••@example.com");
  assert.equal(safeEmailHint(" ada@example.com "), "ada@example.com");
  assert.equal(safeEmailHint("nope"), "");
  assert.equal(looksLikeToken("ctv1_aaaaaaaaaaaaaaaa", "ctv1_"), true);
  assert.equal(looksLikeToken("short", "ctv1_"), false);
  assert.equal(
    makeDeviceId((n) => new Uint8Array(n).fill(7)).startsWith("web_"),
    true,
  );
  assert.equal(
    deviceLabelFromUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X)"),
    "Mac",
  );
  assert.match(
    shortUserAgent(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/140.0 Safari/537.36",
    ),
    /Chrome/,
  );
});

test("QR encoder builds valid geometry and version selection", () => {
  const short = encodeQr("HELLO");
  assert.ok(short);
  assert.equal(short.version, 1);
  assert.equal(short.size, 21);
  // Finder patterns: dark outer ring, light inner ring, dark 3×3 core.
  assert.equal(short.modules[0][0], true);
  assert.equal(short.modules[1][1], false);
  assert.equal(short.modules[2][2], true);
  assert.equal(short.modules[0][7], false);
  assert.equal(short.modules[7][7], false);
  // Three finder patterns (no bottom-right finder); v2 gets one alignment.
  const v2 = encodeQr("A".repeat(30))!;
  assert.equal(v2.version, 2);
  assert.equal(v2.modules[v2.size - 7][v2.size - 7], true, "alignment center");
  assert.equal(v2.modules[v2.size - 8][v2.size - 8], false, "alignment ring");
  assert.equal(v2.modules[v2.size - 9][v2.size - 9], true, "alignment corner");
  assert.equal(short.modules[short.size - 8][8], true, "dark module");
  // Timing pattern alternates.
  for (let x = 8; x < short.size - 8; x++) {
    assert.equal(short.modules[6][x], x % 2 === 0);
  }
  assert.ok(qrSvgPath(short).startsWith("M"));

  const uri = encodeQr(
    "otpauth://totp/Chat:demo@fast.chat?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Chat&algorithm=SHA1&digits=6&period=30",
  );
  assert.ok(uri);
  assert.ok(uri.version >= 4);
  assert.equal(uri.size, uri.version * 4 + 17);
  // Different payloads produce different matrices.
  assert.notDeepEqual(short.modules, encodeQr("HELLO!")!.modules);
  assert.equal(
    encodeQr("x".repeat(300)),
    null,
    "payload beyond v10 capacity returns null",
  );
  assert.equal(encodeQr("x".repeat(250))?.version, 10);
  assert.equal(encodeQr("x".repeat(300)), null);
  assert.equal(RECOVERY_CODE_COUNT, 10);
});
