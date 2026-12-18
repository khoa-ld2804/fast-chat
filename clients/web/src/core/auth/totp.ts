/* RFC 6238 TOTP (HMAC-SHA1, 30 s step, 6 digits, ±1 window) for the mock. */

import { base32Decode } from "./base32.ts";
import {
  RECOVERY_CODE_PREFIX,
  TOTP_DIGITS,
  TOTP_STEP_SECONDS,
} from "./constants.ts";
import { hmacSha1, utf8Bytes } from "./hash.ts";

export const TOTP_WINDOW_STEPS = 1;

/** Time step (30 s counter) for a millisecond timestamp. */
export function totpStep(nowMs: number): number {
  return Math.floor(nowMs / 1000 / TOTP_STEP_SECONDS);
}

/** Seconds until the current 30 s step rolls over. */
export function totpSecondsRemaining(nowMs: number): number {
  const elapsed = Math.floor(nowMs / 1000) % TOTP_STEP_SECONDS;
  return TOTP_STEP_SECONDS - elapsed;
}

/** RFC 4226 HOTP with dynamic truncation, zero-padded to `digits`. */
export function hotp(
  secret: Uint8Array,
  counter: number,
  digits = TOTP_DIGITS,
): string {
  const message = new Uint8Array(8);
  let value = counter;
  for (let i = 7; i >= 0; i--) {
    message[i] = value & 0xff;
    value = Math.floor(value / 256);
  }
  const digest = hmacSha1(secret, message);
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(binary % 10 ** digits).padStart(digits, "0");
}

/** TOTP code for a base32 secret at a millisecond timestamp. */
export function totpCode(
  secretBase32: string,
  nowMs: number,
  digits = TOTP_DIGITS,
): string {
  const secret = base32Decode(secretBase32);
  if (!secret) return "";
  return hotp(secret, totpStep(nowMs), digits);
}

export interface TotpVerification {
  ok: boolean;
  /** The matched 30 s step (to reject replay), or null on failure. */
  step: number | null;
}

/**
 * Verify a submitted code within ±1 step and reject codes at or before
 * `lastUsedStep` (RFC 6238 §5.2).
 */
export function verifyTotp(
  secretBase32: string,
  code: string,
  nowMs: number,
  lastUsedStep: number | null,
): TotpVerification {
  const secret = base32Decode(secretBase32);
  const cleaned = code.replace(/\s/g, "");
  if (!secret || !new RegExp(`^\\d{${TOTP_DIGITS}}$`).test(cleaned)) {
    return { ok: false, step: null };
  }
  const current = totpStep(nowMs);
  for (let delta = -TOTP_WINDOW_STEPS; delta <= TOTP_WINDOW_STEPS; delta++) {
    const step = current + delta;
    if (lastUsedStep !== null && step <= lastUsedStep) continue;
    if (hotp(secret, step, TOTP_DIGITS) === cleaned) return { ok: true, step };
  }
  return { ok: false, step: null };
}

/** Build the otpauth:// enrollment URI. */
export function buildOtpauthUri(
  email: string,
  secretBase32: string,
  issuer = "Chat",
): string {
  const label = encodeURIComponent(`${issuer}:${email}`);
  const params = new URLSearchParams({
    secret: secretBase32,
    issuer,
    algorithm: "SHA1",
    digits: String(TOTP_DIGITS),
    period: String(TOTP_STEP_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

export function isRecoveryCodeFormat(input: string): boolean {
  const cleaned = input.trim().toUpperCase();
  if (!cleaned.startsWith(RECOVERY_CODE_PREFIX.toUpperCase())) return false;
  const body = cleaned.slice(RECOVERY_CODE_PREFIX.length).replace(/-/g, "");
  return /^[A-Z2-7]{16}$/.test(body);
}

/** TOTP settings for preview hints: current code + seconds remaining. */
export function previewTotp(
  secretBase32: string,
  nowMs: number,
): { code: string; secondsRemaining: number } {
  return {
    code: totpCode(secretBase32, nowMs),
    secondsRemaining: totpSecondsRemaining(nowMs),
  };
}

/** Exposed for tests: decode a base32 secret from arbitrary user formatting. */
export function decodeSecret(secretBase32: string): Uint8Array | null {
  return base32Decode(secretBase32);
}

/** UTF-8 helper re-export for TOTP tests with RFC 6238 SHA1 seed. */
export const RFC6238_SEED = utf8Bytes("12345678901234567890");
