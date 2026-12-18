/* Pure auth field validation + normalization (docs/10 §3.1, docs/12).
 * Every screen and the mock adapter validate through these helpers so UI
 * hints and service errors always agree. */

import {
  DISPLAY_NAME_MAX,
  EMAIL_MAX_BYTES,
  EMAIL_MIN_BYTES,
  HANDLE_MAX,
  HANDLE_MIN,
  PASSKEY_NAME_MAX,
  PASSWORD_MAX_BYTES,
  PASSWORD_MIN_BYTES,
  TOTP_DIGITS,
} from "./constants.ts";
import type { AuthErrorReason } from "./types.ts";
import { utf8ByteLength } from "./hash.ts";

export type Valid<T> = { ok: true; value: T };
export type Invalid = { ok: false; reason: AuthErrorReason };
export type Validation<T> = Valid<T> | Invalid;

const ALLOWED_HANDLE = /^[a-z0-9_]+$/;
const WHITESPACE = /\s/;

/** True when a string contains C0 control characters (U+0000–U+001F, U+007F). */
export function hasC0Control(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 32 || code === 127) return true;
  }
  return false;
}

/** Handles that cannot be claimed by members. */
export const RESERVED_HANDLES: ReadonlySet<string> = new Set([
  "admin",
  "administrator",
  "api",
  "auth",
  "bot",
  "chat",
  "fastchat",
  "help",
  "login",
  "me",
  "mod",
  "moderator",
  "null",
  "register",
  "root",
  "security",
  "settings",
  "staff",
  "support",
  "system",
  "undefined",
]);

export function normalizeEmail(input: string): string {
  return input.trim().toLowerCase();
}

/** Trimmed NFC display name with code points counted as users see them. */
export function normalizeDisplayName(input: string): string {
  return input.trim().normalize("NFC");
}

export function validateEmail(input: string): Validation<string> {
  const value = normalizeEmail(input);
  if (hasC0Control(value) || WHITESPACE.test(value)) {
    return { ok: false, reason: "invalid_email" };
  }
  const bytes = utf8ByteLength(value);
  if (bytes < EMAIL_MIN_BYTES || bytes > EMAIL_MAX_BYTES) {
    return { ok: false, reason: "invalid_email" };
  }
  const at = value.indexOf("@");
  if (at <= 0 || at !== value.lastIndexOf("@") || at === value.length - 1) {
    return { ok: false, reason: "invalid_email" };
  }
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  if (
    !local ||
    local.length > 64 ||
    local.startsWith(".") ||
    local.endsWith(".")
  ) {
    return { ok: false, reason: "invalid_email" };
  }
  if (!domain || domain.length > 253 || !domain.includes(".")) {
    return { ok: false, reason: "invalid_email" };
  }
  if (domain.startsWith(".") || domain.endsWith(".") || domain.includes("..")) {
    return { ok: false, reason: "invalid_email" };
  }
  return { ok: true, value };
}

export function validatePassword(input: string): Validation<string> {
  const bytes = utf8ByteLength(input);
  if (bytes < PASSWORD_MIN_BYTES || bytes > PASSWORD_MAX_BYTES) {
    return { ok: false, reason: "invalid_password" };
  }
  return { ok: true, value: input };
}

export function normalizeHandle(input: string): string {
  return input.trim().toLowerCase();
}

export function validateHandle(input: string): Validation<string> {
  const value = normalizeHandle(input);
  if (
    value.length < HANDLE_MIN ||
    value.length > HANDLE_MAX ||
    !ALLOWED_HANDLE.test(value) ||
    RESERVED_HANDLES.has(value)
  ) {
    return { ok: false, reason: "invalid_handle" };
  }
  if (/^_+$/.test(value) || value.startsWith("_") || value.endsWith("_")) {
    return { ok: false, reason: "invalid_handle" };
  }
  return { ok: true, value };
}

export function validateDisplayName(input: string): Validation<string> {
  const value = normalizeDisplayName(input);
  const length = Array.from(value).length;
  if (length < 1 || length > DISPLAY_NAME_MAX || hasC0Control(value)) {
    return { ok: false, reason: "invalid_display_name" };
  }
  return { ok: true, value };
}

export function validatePasskeyName(input: string): Validation<string> {
  const value = normalizeDisplayName(input);
  const length = Array.from(value).length;
  if (length < 1 || length > PASSKEY_NAME_MAX || hasC0Control(value)) {
    return { ok: false, reason: "invalid_passkey_name" };
  }
  return { ok: true, value };
}

export function isTotpCodeFormat(input: string): boolean {
  return new RegExp(`^\\d{${TOTP_DIGITS}}$`).test(input.replace(/\s/g, ""));
}

export function digitsOnly(input: string, max = TOTP_DIGITS): string {
  return input.replace(/\D/g, "").slice(0, max);
}

/** Suggest a valid handle from an email or display name; never empty. */
export function suggestHandle(source: string): string {
  const ascii = source
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  let base = ascii
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, HANDLE_MAX);
  if (base.length < HANDLE_MIN)
    base = `${base || "member"}_chat`.replace(/^_+/, "");
  if (base.length < HANDLE_MIN) base = "member";
  if (RESERVED_HANDLES.has(base)) base = `${base}_me`.slice(0, HANDLE_MAX);
  return base;
}

export interface PasswordStrength {
  /** 0 = too short, 1 weak … 4 strong. */
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  hint: string;
  /** Individual cues shown next to the meter. */
  checks: {
    length: boolean;
    long: boolean;
    variety: boolean;
    noRepeats: boolean;
  };
  /** 0..100 for progress bars. */
  percent: number;
}

/**
 * Local strength guidance only — the server accepts any 12–128 byte password
 * (no composition rules); this nudges toward longer passphrases without
 * blocking submission.
 */
export function passwordStrength(input: string): PasswordStrength {
  const bytes = utf8ByteLength(input);
  const length = bytes >= PASSWORD_MIN_BYTES;
  const long = bytes >= 16;
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) =>
    re.test(input),
  ).length;
  const variety = classes >= 3;
  const hasSequence = /(.)\1{2,}/.test(input);
  const noRepeats = input.length === 0 ? false : !hasSequence;

  let score: PasswordStrength["score"];
  if (!length) {
    score = 0;
  } else {
    let points = 1;
    if (bytes >= 16) points += 1;
    if (bytes >= 20) points += 1;
    if (classes >= 3 || (classes >= 2 && bytes >= 14)) points += 1;
    if (hasSequence) points = Math.min(points, 2);
    score = Math.min(4, Math.max(1, points)) as PasswordStrength["score"];
  }

  const labels: Record<PasswordStrength["score"], string> = {
    0: "Too short",
    1: "Weak",
    2: "Fair",
    3: "Good",
    4: "Strong",
  };
  const hints: Record<PasswordStrength["score"], string> = {
    0: `Use at least ${PASSWORD_MIN_BYTES} characters.`,
    1: "Longer is stronger — try a short passphrase.",
    2: "A few more characters would make this solid.",
    3: "Good length. A longer phrase adds margin.",
    4: "A strong, hard-to-guess passphrase.",
  };
  const percent =
    score === 0
      ? 12
      : score === 1
        ? 32
        : score === 2
          ? 56
          : score === 3
            ? 80
            : 100;
  return {
    score,
    label: labels[score],
    hint: hints[score],
    checks: { length, long, variety, noRepeats },
    percent,
  };
}
