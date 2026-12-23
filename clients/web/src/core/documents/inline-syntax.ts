/* Document Markdown inline syntax helpers: code spans, emphasis delimiters, and URL tails. */

export const MAX_INLINE_DEPTH = 8;

export const ESCAPABLE = new Set(Array.from("\\`*_{}[]()#+-.!~|<>"));

export function findCodeSpan(
  source: string,
  start: number,
): { end: number; text: string } | null {
  let tickCount = 0;
  while (source[start + tickCount] === "`") tickCount++;
  const fence = "`".repeat(tickCount);
  let search = start + tickCount;
  while (search < source.length) {
    const at = source.indexOf(fence, search);
    if (at < 0) return null;
    // Closing run must be exactly the same length.
    const beforeIsTick = source[at - 1] === "`";
    const afterIsTick = source[at + tickCount] === "`";
    if (!beforeIsTick && !afterIsTick) {
      let text = source.slice(start + tickCount, at).replace(/\n/g, " ");
      if (
        text.length > 1 &&
        text.startsWith(" ") &&
        text.endsWith(" ") &&
        text.trim().length > 0
      ) {
        text = text.slice(1, -1);
      }
      return { end: at + tickCount, text };
    }
    search = at + tickCount;
  }
  return null;
}

export function previousChar(source: string, index: number): string {
  if (index <= 0) return "";
  return source[index - 1] ?? "";
}

export function nextChar(source: string, index: number): string {
  return source[index] ?? "";
}

export const WORD_RE = /[\p{L}\p{N}_]/u;

export function findClosingDelimiter(
  source: string,
  from: number,
  marker: string,
  underscore: boolean,
): number {
  let at = from;
  while (at < source.length) {
    const found = source.indexOf(marker, at);
    if (found < 0) return -1;
    const before = previousChar(source, found);
    const after = nextChar(source, found + marker.length);
    const isRun =
      marker.length === 1 && (before === marker || after === marker);
    if (isRun) {
      at = found + 1;
      continue;
    }
    if (underscore) {
      // Intraword underscores are literal (snake_case).
      if (before && WORD_RE.test(before)) {
        at = found + marker.length;
        continue;
      }
      if (after && WORD_RE.test(after)) {
        at = found + marker.length;
        continue;
      }
    }
    const content = source.slice(from, found);
    if (!content || /^\s|\s$/.test(content)) {
      at = found + marker.length;
      continue;
    }
    return found;
  }
  return -1;
}

export function canOpenEmphasis(
  source: string,
  index: number,
  underscore: boolean,
): boolean {
  const after = nextChar(source, index + 1);
  if (!after || /\s/.test(after)) return false;
  if (underscore) {
    const before = previousChar(source, index);
    if (before && WORD_RE.test(before)) return false;
  }
  return true;
}

export function isWordOrHandleStart(source: string, index: number): boolean {
  const before = previousChar(source, index);
  if (!before) return true;
  return !WORD_RE.test(before);
}

export function trimAutolinkTrailing(raw: string): {
  url: string;
  trailing: string;
} {
  let url = raw;
  let trailing = "";
  while (/[.,;:!?]$/.test(url)) {
    trailing = url.slice(-1) + trailing;
    url = url.slice(0, -1);
  }
  // Strip unbalanced closing wrappers from autolinks, e.g. (https://a.test/x)
  for (const [open, close] of [
    ["(", ")"],
    ["[", "]"],
    ["{", "}"],
  ] as const) {
    while (url.endsWith(close)) {
      const opens = url.split(open).length - 1;
      const closes = url.split(close).length - 1;
      if (closes > opens) {
        trailing = close + trailing;
        url = url.slice(0, -1);
      } else break;
    }
  }
  return { url, trailing };
}
