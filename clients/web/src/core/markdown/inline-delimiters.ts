/* Core Markdown inline delimiter scanning: brackets, parentheses, code ticks, and emphasis. */

export function findBacktickClose(
  src: string,
  from: number,
  runLength: number,
): number {
  let j = from;
  while (j < src.length) {
    const idx = src.indexOf("`", j);
    if (idx < 0) return -1;
    let n = 0;
    while (src[idx + n] === "`") n += 1;
    if (n === runLength) return idx;
    j = idx + n;
  }
  return -1;
}

/** Reads balanced [...] starting at `start`; returns inner text + index after `]`. */
export function readBracketed(
  src: string,
  start: number,
): { content: string; end: number } | null {
  let depth = 0;
  let i = start;
  while (i < src.length) {
    const c = src[i]!;
    if (c === "\\") {
      i += 2;
      continue;
    }
    if (c === "`") {
      let n = 0;
      while (src[i + n] === "`") n += 1;
      const close = findBacktickClose(src, i + n, n);
      if (close > 0) {
        i = close + n;
        continue;
      }
      i += n;
      continue;
    }
    if (c === "[") depth += 1;
    else if (c === "]") {
      depth -= 1;
      if (depth === 0) {
        return { content: src.slice(start + 1, i), end: i + 1 };
      }
    }
    i += 1;
  }
  return null;
}

export function readParenGroup(
  src: string,
  start: number,
): { content: string; end: number } | null {
  if (src[start] !== "(") return null;
  let depth = 0;
  let i = start;
  while (i < src.length) {
    const c = src[i]!;
    if (c === "\\") {
      i += 2;
      continue;
    }
    if (c === "(") depth += 1;
    else if (c === ")") {
      depth -= 1;
      if (depth === 0) return { content: src.slice(start + 1, i), end: i + 1 };
    } else if (c === "\n") {
      return null;
    }
    i += 1;
  }
  return null;
}

export function parseLinkDestination(raw: string): {
  href: string;
  title?: string;
} {
  let rest = raw.trim();
  let href: string;
  if (rest.startsWith("<")) {
    const close = rest.indexOf(">");
    if (close < 0) return { href: "" };
    href = rest.slice(1, close);
    rest = rest.slice(close + 1).trim();
  } else {
    const m = /^(\S+)(?:\s+([\s\S]*))?$/.exec(rest);
    if (!m) return { href: "" };
    href = m[1]!;
    rest = (m[2] ?? "").trim();
  }
  let title: string | undefined;
  if (rest.length >= 2) {
    const first = rest[0]!;
    const last = rest[rest.length - 1]!;
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      title = rest.slice(1, -1);
    } else if (first === "(" && last === ")") {
      title = rest.slice(1, -1);
    }
  }
  href = href.replace(/\\([\\`*_{}[\]()#+\-.!~|>])/g, "$1");
  return title !== undefined ? { href, title } : { href };
}

/** Finds the closing emphasis delimiter, skipping escapes and code spans. */
export function findClosingDelimiter(
  src: string,
  from: number,
  delim: string,
  ch: string,
): number {
  const len = delim.length;
  let j = from;
  while (j < src.length) {
    const c = src[j]!;
    if (c === "\\") {
      j += 2;
      continue;
    }
    if (c === "`") {
      let n = 0;
      while (src[j + n] === "`") n += 1;
      const close = findBacktickClose(src, j + n, n);
      j = close > 0 ? close + n : j + n;
      continue;
    }
    if (src.startsWith(delim, j)) {
      const before = src[j - 1] ?? "";
      const after = src[j + len] ?? "";
      const extraRun =
        (len === 1 && (before === ch || after === ch)) ||
        (len === 2 && after === ch);
      const badClose =
        j === from ||
        /\s/.test(before) ||
        extraRun ||
        ((ch === "_" || ch === "~") && /[A-Za-z0-9]/.test(after));
      if (!badClose) return j;
      j += len;
      continue;
    }
    j += 1;
  }
  return -1;
}
