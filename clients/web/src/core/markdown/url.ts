/* Core Markdown URL policy and boundary helpers: sanitizes links and trims URL tails. */

/**
 * Strict allowlist URL sanitizer. Only absolute http(s) and mailto URLs pass;
 * everything else (javascript:, data:, vbscript:, protocol-relative, control
 * characters, entities pretending to be schemes) returns null.
 */
export function sanitizeUrl(raw: string): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  if (!s || s.length > 2048) return null;
  if (
    [...s].some((c) => {
      const code = c.charCodeAt(0);
      return code <= 0x1f || code === 0x7f || /\s/.test(c);
    })
  ) {
    return null;
  }
  if (/^https?:\/\/[^/?#]+/i.test(s)) {
    try {
      const parsed = new URL(s);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
        return null;
      return parsed.href;
    } catch {
      return null;
    }
  }
  if (/^mailto:[^\s]+@[^\s]+/i.test(s)) {
    try {
      const parsed = new URL(s);
      if (parsed.protocol !== "mailto:") return null;
      return s;
    } catch {
      return null;
    }
  }
  return null;
}

export const BOUNDARY_BEFORE_MENTION = /[A-Za-z0-9_/.#@+-]/;
export const BOUNDARY_BEFORE_LINK = /[A-Za-z0-9_/]/;

export function boundaryBefore(
  src: string,
  i: number,
  blocked: RegExp,
): boolean {
  if (i === 0) return true;
  return !blocked.test(src[i - 1]!);
}

function countChar(s: string, ch: string): number {
  let n = 0;
  for (const c of s) if (c === ch) n += 1;
  return n;
}

export function trimUrlTail(raw: string): string {
  let url = raw;
  let changed = true;
  while (changed && url.length > 0) {
    changed = false;
    const last = url[url.length - 1]!;
    if (/[.,;:!?*_~]/.test(last)) {
      url = url.slice(0, -1);
      changed = true;
      continue;
    }
    if (last === ")" && countChar(url, "(") < countChar(url, ")")) {
      url = url.slice(0, -1);
      changed = true;
      continue;
    }
    if (last === "]" && countChar(url, "[") < countChar(url, "]")) {
      url = url.slice(0, -1);
      changed = true;
      continue;
    }
    if (last === "}" && countChar(url, "{") < countChar(url, "}")) {
      url = url.slice(0, -1);
      changed = true;
    }
  }
  return url;
}
