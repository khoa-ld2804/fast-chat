/* Client-generated UUIDv7 for CreateForumPost/CreateForumComment idempotency. */

const HEX = "0123456789abcdef";

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  const cryptoObj = typeof globalThis !== "undefined" ? globalThis.crypto : undefined;
  if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
    cryptoObj.getRandomValues(bytes);
    return bytes;
  }
  for (let i = 0; i < length; i++) {
    bytes[i] = Math.floor(Math.random() * 256);
  }
  return bytes;
}

/** Canonical 36-char lowercase UUIDv7 (timestamp + random, RFC 9562 shape). */
export function createUuidV7(now = Date.now()): string {
  const bytes = randomBytes(16);
  const timestamp = Math.max(0, Math.floor(now));
  // 48-bit big-endian Unix ms timestamp.
  bytes[0] = Math.floor(timestamp / 2 ** 40) & 0xff;
  bytes[1] = Math.floor(timestamp / 2 ** 32) & 0xff;
  bytes[2] = Math.floor(timestamp / 2 ** 24) & 0xff;
  bytes[3] = Math.floor(timestamp / 2 ** 16) & 0xff;
  bytes[4] = Math.floor(timestamp / 2 ** 8) & 0xff;
  bytes[5] = timestamp & 0xff;
  // Version 7 + RFC 4122 variant.
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;

  let out = "";
  for (let i = 0; i < 16; i++) {
    const value = bytes[i] ?? 0;
    out += HEX[value >> 4] ?? "0";
    out += HEX[value & 0x0f] ?? "0";
    if (i === 3 || i === 5 || i === 7 || i === 9) out += "-";
  }
  return out;
}
