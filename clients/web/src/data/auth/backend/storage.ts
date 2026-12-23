import { base32Decode } from "../../../core/auth/base32.ts";
import { hashPassword } from "./helpers.ts";
import type { StorageLike } from "./types.ts";

/** Fresh in-memory storage helper for tests and SSR-safe fallbacks. */
export function createMemoryStorage(
  initial: Record<string, string> = {},
): StorageLike {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

/** Base32 helper kept here for preview hints that need to decode a secret. */
export function isValidBase32Secret(secret: string): boolean {
  return base32Decode(secret)?.length === 20;
}

/** Mock credential for tests: deterministic hex digest without exposing salts. */
export function passwordDigestForTest(
  password: string,
  saltHex: string,
): string {
  return hashPassword(password, saltHex);
}
