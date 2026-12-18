/* RFC 4648 base32 (no padding) for TOTP secrets and recovery-code alphabets. */

import { RECOVERY_CODE_ALPHABET, RECOVERY_CODE_PREFIX } from "./constants.ts";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(bytes: Uint8Array): string {
  let out = "";
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < bytes.length; i++) {
    buffer = (buffer << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(buffer >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(buffer << (5 - bits)) & 31];
  return out;
}

/** Decode base32. Returns null on malformed input (padding, stray chars). */
export function base32Decode(input: string): Uint8Array | null {
  const cleaned = input.replace(/[\s=-]/g, "").toUpperCase();
  if (!cleaned) return null;
  let buffer = 0;
  let bits = 0;
  const out: number[] = [];
  for (const char of cleaned) {
    const value = ALPHABET.indexOf(char);
    if (value < 0) return null;
    buffer = (buffer << 5) | value;
    bits += 5;
    if (bits >= 8) {
      out.push((buffer >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Uint8Array.from(out);
}

/** Human-friendly base32 grouping: `ABCD EFGH IJKL ...` */
export function groupSecret(secret: string, size = 4): string {
  return secret.replace(new RegExp(`(.{${size}})(?=.)`, "g"), "$1 ");
}

/** Random bytes rendered as 16 base32 chars in XXXX-XXXX-XXXX-XXXX groups. */
export function formatRecoveryCode(random: Uint8Array): string {
  let body = "";
  for (let i = 0; i < random.length; i++)
    body += RECOVERY_CODE_ALPHABET[random[i] & 31];
  const groups = body.replace(/(.{4})(?=.)/g, "$1-");
  return `${RECOVERY_CODE_PREFIX}${groups}`;
}

/** Canonical `ctr1_XXXX-XXXX-XXXX-XXXX` for hashing; null if malformed. */
export function canonicalRecoveryCode(input: string): string | null {
  const compact = input.trim().toUpperCase().replace(/[\s-]/g, "");
  if (!compact.startsWith(RECOVERY_CODE_PREFIX.toUpperCase())) return null;
  const body = compact.slice(RECOVERY_CODE_PREFIX.length);
  if (body.length !== 16 || !/^[A-Z2-7]{16}$/.test(body)) return null;
  return `${RECOVERY_CODE_PREFIX}${body.replace(/(.{4})(?=.)/g, "$1-")}`;
}
