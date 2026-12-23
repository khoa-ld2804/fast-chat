import { DEVICE_ID_MAX } from "../../../core/auth/constants.ts";
import {
  base64UrlEncode,
  bytesToHex,
  sha256,
  utf8Bytes,
} from "../../../core/auth/hash.ts";
import type {
  AuthError,
  AuthErrorReason,
  AuthResult,
  AuthUser,
  OidcProvider,
} from "../../../core/auth/types.ts";
import { MOCK_OIDC_PROVIDERS, type StoredUser } from "./types.ts";

const PASSWORD_ROUNDS = 24;
const PASSWORD_SALT_BYTES = 16;

/* ------------------------------- helpers -------------------------------- */

export function ok<T>(value: T): AuthResult<T> {
  return { ok: true, value };
}

export function fail<T>(
  reason: AuthErrorReason,
  extra?: Omit<AuthError, "reason">,
): AuthResult<T> {
  return { ok: false, error: { reason, ...extra } };
}

export function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function publicUser(user: StoredUser): AuthUser {
  return {
    id: user.id,
    email: user.email,
    handle: user.handle,
    displayName: user.displayName,
    emailVerified: user.emailVerified,
    createdAt: user.createdAt,
  };
}

function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
}

/** Preview-only password stretching; the real core uses Argon2id. */
export function hashPassword(password: string, saltHex: string): string {
  const salt = utf8Bytes(saltHex);
  let digest = sha256(concatBytes(salt, utf8Bytes(password)));
  for (let i = 1; i < PASSWORD_ROUNDS; i++)
    digest = sha256(concatBytes(salt, digest));
  return bytesToHex(digest);
}

export function makeSalt(random: (length: number) => Uint8Array): string {
  return bytesToHex(random(PASSWORD_SALT_BYTES));
}

export function newId(
  prefix: string,
  random: (length: number) => Uint8Array,
  bytes = 12,
): string {
  return prefix + base64UrlEncode(random(bytes));
}

export function validDeviceId(deviceId: string | undefined): string | null {
  if (!deviceId) return null;
  const value = deviceId.trim();
  if (
    value.length < 1 ||
    value.length >= DEVICE_ID_MAX ||
    !/^[A-Za-z0-9_-]+$/.test(value)
  )
    return null;
  return value;
}

export function sanitizeDeviceName(
  name: string | undefined,
  fallback = "",
): string {
  if (!name) return fallback;
  let clean = "";
  for (const char of name.trim()) {
    const code = char.codePointAt(0) ?? 0;
    if (code >= 32 && code !== 127) clean += char;
  }
  return Array.from(clean).slice(0, 64).join("") || fallback;
}

export function sanitizeUserAgent(userAgent: string | undefined): string {
  if (!userAgent) return "";
  return userAgent.slice(0, 256);
}

export function providerById(providerId: string): OidcProvider | undefined {
  return MOCK_OIDC_PROVIDERS.find((provider) => provider.id === providerId);
}
