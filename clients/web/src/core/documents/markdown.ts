/* Safe, DOM-free Markdown subset parser for documents, forum posts and messages.
 * CommonMark/GFM essentials with raw HTML/MDX treated as plain text. No eval,
 * no innerHTML, no generated HTML strings — tokens render as Qwik VNodes. */

export type LinkSafety = "secure" | "insecure";

export type MarkdownLinkClassification =
  | { kind: "link"; href: string; safety: LinkSafety }
  | { kind: "blocked"; reason: string };

export type MarkdownInline =
  | { type: "text"; text: string }
  | { type: "strong"; children: MarkdownInline[] }
  | { type: "em"; children: MarkdownInline[] }
  | { type: "del"; children: MarkdownInline[] }
  | { type: "code"; text: string }
  | {
      type: "link";
      href: string;
      safety: LinkSafety;
      children: MarkdownInline[];
      label: string;
    }
  | { type: "break" }
  | { type: "mention"; text: string }
  | { type: "channel"; text: string }
  | { type: "emoji"; shortcode: string; text: string };

export type MarkdownLinkToken = Extract<MarkdownInline, { type: "link" }>;

export type MarkdownBlock =
  | { type: "paragraph"; inlines: MarkdownInline[] }
  | { type: "heading"; level: 1 | 2 | 3 | 4 | 5 | 6; inlines: MarkdownInline[] }
  | { type: "code"; lang: string; code: string }
  | { type: "blockquote"; blocks: MarkdownBlock[] }
  | {
      type: "list";
      ordered: boolean;
      start: number;
      items: MarkdownBlock[][];
    }
  | { type: "thematic-break" };

/** Built-in Unicode shortcodes. Unknown shortcodes stay literal text. */
const EMOJI: Record<string, string> = {
  smile: "😄",
  grinning: "😀",
  joy: "😂",
  heart: "❤️",
  fire: "🔥",
  tada: "🎉",
  rocket: "🚀",
  thumbsup: "👍",
  "+1": "👍",
  thumbsdown: "👎",
  "-1": "👎",
  eyes: "👀",
  check: "✅",
  white_check_mark: "✅",
  wave: "👋",
  bulb: "💡",
  sparkles: "✨",
  clap: "👏",
  thinking: "🤔",
  warning: "⚠️",
  x: "❌",
  bug: "🐛",
  star: "⭐",
  memo: "📝",
  link: "🔗",
};

const MAX_INLINE_DEPTH = 8;

export function resolveShortcode(shortcode: string): string | null {
  if (Object.prototype.hasOwnProperty.call(EMOJI, shortcode)) {
    return EMOJI[shortcode] ?? null;
  }
  return null;
}

/**
 * Classifies a link target against the §2.1 policy:
 * https is secure, http is allowed but visibly insecure, embedded credentials
 * and every other scheme (javascript/data/vbscript/file/mailto/relative) are
 * rejected before any anchor is created.
 */
export function classifyLink(raw: string): MarkdownLinkClassification {
  let candidate = raw.trim();
  if (!candidate) return { kind: "blocked", reason: "empty" };
  if (candidate.startsWith("<") && candidate.endsWith(">")) {
    candidate = candidate.slice(1, -1).trim();
  }
  if (!candidate) return { kind: "blocked", reason: "empty" };
  // Whitespace or control characters inside a URL are never linkified.
  for (let i = 0; i < candidate.length; i++) {
    const code = candidate.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f) {
      return { kind: "blocked", reason: "whitespace" };
    }
  }
  if (candidate.startsWith("//")) {
    return { kind: "blocked", reason: "protocol_relative" };
  }
  if (/^www\./i.test(candidate)) {
    candidate = `https://${candidate}`;
  }
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(candidate);
  if (!scheme) {
    return { kind: "blocked", reason: "relative" };
  }
  const protocol = scheme[1].toLowerCase();
  if (protocol !== "https" && protocol !== "http") {
    return { kind: "blocked", reason: "unsupported_scheme" };
  }
  // Reject embedded credentials even before URL parsing normalizes them.
  const afterScheme = candidate.slice(scheme[0].length);
  const authority = afterScheme.split(/[/?#]/, 1)[0] ?? "";
  if (authority.includes("@")) {
    return { kind: "blocked", reason: "embedded_credentials" };
  }
  try {
    const url = new URL(candidate);
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      return { kind: "blocked", reason: "unsupported_scheme" };
    }
    if (url.username || url.password || !url.hostname) {
      return { kind: "blocked", reason: "invalid_authority" };
    }
    if (url.protocol === "https:") {
      url.protocol = "https:";
      return { kind: "link", href: url.href, safety: "secure" };
    }
    // Keep the http scheme visible as typed (avoids upgrading semantics).
    const href = `http://${url.host}${url.pathname}${url.search}${url.hash}`;
    return { kind: "link", href, safety: "insecure" };
  } catch {
    return { kind: "blocked", reason: "invalid_url" };
  }
}

const ESCAPABLE = new Set(
  Array.from("\\`*_{}[]()#+-.!~|<>"),
);

function findCodeSpan(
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

function previousChar(source: string, index: number): string {
  if (index <= 0) return "";
  return source[index - 1] ?? "";
}

function nextChar(source: string, index: number): string {
  return source[index] ?? "";
}

const WORD_RE = /[\p{L}\p{N}_]/u;

function findClosingDelimiter(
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
    const isRun = marker.length === 1 && (before === marker || after === marker);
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

function canOpenEmphasis(source: string, index: number, underscore: boolean): boolean {
  const after = nextChar(source, index + 1);
  if (!after || /\s/.test(after)) return false;
  if (underscore) {
    const before = previousChar(source, index);
    if (before && WORD_RE.test(before)) return false;
  }
  return true;
}

function isWordOrHandleStart(source: string, index: number): boolean {
  const before = previousChar(source, index);
  if (!before) return true;
  return !WORD_RE.test(before);
}

function trimAutolinkTrailing(raw: string): { url: string; trailing: string } {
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

function parseInlineInternal(
  source: string,
  depth: number,
): MarkdownInline[] {
  const tokens: MarkdownInline[] = [];
  let buffer = "";
  let i = 0;

  const flush = () => {
    if (buffer) {
      tokens.push({ type: "text", text: buffer });
      buffer = "";
    }
  };
  const push = (token: MarkdownInline) => {
    flush();
    tokens.push(token);
  };

  while (i < source.length) {
    const ch = source[i] ?? "";

    if (ch === "\n") {
      push({ type: "break" });
      i++;
      continue;
    }

    if (ch === "\\") {
      const next = source[i + 1] ?? "";
      if (next && ESCAPABLE.has(next)) {
        buffer += next;
        i += 2;
        continue;
      }
      buffer += ch;
      i++;
      continue;
    }

    if (ch === "`") {
      const span = findCodeSpan(source, i);
      if (span) {
        push({ type: "code", text: span.text });
        i = span.end;
        continue;
      }
      // Unmatched backtick run is literal text.
      let run = 0;
      while (source[i + run] === "`") run++;
      buffer += source.slice(i, i + run);
      i += run;
      continue;
    }

    if (ch === "!" && source[i + 1] === "[") {
      // Images are not part of the v1 subset; render the literal syntax safely.
      buffer += ch;
      i++;
      continue;
    }

    if (ch === "[") {
      if (depth < MAX_INLINE_DEPTH) {
        const closeBracket = source.indexOf("]", i + 1);
        if (closeBracket > i + 1 && source[closeBracket + 1] === "(") {
          let closeParen = -1;
          let nested = 0;
          for (let p = closeBracket + 2; p < source.length; p++) {
            const c = source[p];
            if (c === "(") nested++;
            else if (c === ")") {
              if (nested === 0) {
                closeParen = p;
                break;
              }
              nested--;
            }
          }
          if (closeParen > closeBracket + 2) {
            const rawTarget = source.slice(closeBracket + 2, closeParen);
            let target = rawTarget.trim();
            if (target.startsWith("<") && target.includes(">")) {
              target = target.slice(1, target.indexOf(">"));
            } else {
              target = target.split(/\s+/, 1)[0] ?? "";
            }
            const label = source.slice(i + 1, closeBracket);
            const classification = classifyLink(target);
            if (classification.kind === "link") {
              const children = parseInlineInternal(label, depth + 1);
              push({
                type: "link",
                href: classification.href,
                safety: classification.safety,
                children,
                label,
              });
            } else {
              // Blocked targets never become anchors; keep the source literal.
              buffer += source.slice(i, closeParen + 1);
            }
            i = closeParen + 1;
            continue;
          }
        }
      }
      buffer += ch;
      i++;
      continue;
    }

    if (ch === "<") {
      const autolinkMatch = /^<(https?:\/\/[^\s<>]+|www\.[^\s<>]+)>/i.exec(
        source.slice(i),
      );
      if (autolinkMatch?.[1]) {
        const rawUrl = autolinkMatch[1];
        const classification = classifyLink(rawUrl);
        if (classification.kind === "link") {
          push({
            type: "link",
            href: classification.href,
            safety: classification.safety,
            children: [{ type: "text", text: rawUrl }],
            label: rawUrl,
          });
        } else {
          buffer += autolinkMatch[0];
        }
        i += autolinkMatch[0].length;
        continue;
      }
      // Raw HTML/MDX/JSX tags are literal text; never linkify URLs inside
      // their attributes and never create elements from them.
      const closeAngle = source.indexOf(">", i + 1);
      if (
        closeAngle > i &&
        closeAngle - i <= 512 &&
        !source.slice(i, closeAngle).includes("\n")
      ) {
        buffer += source.slice(i, closeAngle + 1);
        i = closeAngle + 1;
        continue;
      }
      buffer += ch;
      i++;
      continue;
    }

    if (ch === "*" || ch === "_" || ch === "~") {
      const marker =
        source.slice(i, i + 3) === ch.repeat(3)
          ? ch.repeat(3)
          : source.slice(i, i + 2) === ch.repeat(2)
            ? ch.repeat(2)
            : ch;
      const isTilde = ch === "~";
      if ((isTilde && marker.length !== 2) || depth >= MAX_INLINE_DEPTH) {
        buffer += ch;
        i++;
        continue;
      }
      if (!canOpenEmphasis(source, i, ch === "_")) {
        buffer += ch;
        i++;
        continue;
      }
      const openLength = marker.length;
      if (ch === "_" && marker.length === 1) {
        const before = previousChar(source, i);
        if (before && WORD_RE.test(before)) {
          buffer += ch;
          i++;
          continue;
        }
      }
      const found = findClosingDelimiter(source, i + openLength, marker, ch === "_");
      if (found >= 0) {
        const inner = source.slice(i + openLength, found);
        const children = parseInlineInternal(inner, depth + 1);
        if (marker === "~~") push({ type: "del", children });
        else if (marker === "**" || marker === "__") push({ type: "strong", children });
        else if (marker === "*" || marker === "_") push({ type: "em", children });
        else {
          // *** / ___ -> strong wrapping em
          push({ type: "strong", children: [{ type: "em", children }] });
        }
        i = found + openLength;
        continue;
      }
      buffer += source.slice(i, i + openLength);
      i += openLength;
      continue;
    }

    if (ch === "@" && isWordOrHandleStart(source, i)) {
      const match = /^@([A-Za-z][A-Za-z0-9_.-]{0,31})/.exec(source.slice(i));
      if (match) {
        push({ type: "mention", text: match[0] });
        i += match[0].length;
        continue;
      }
    }

    if (ch === "#" && isWordOrHandleStart(source, i)) {
      const match = /^#([A-Za-z0-9][A-Za-z0-9_-]{0,31})/.exec(source.slice(i));
      if (match) {
        push({ type: "channel", text: match[0] });
        i += match[0].length;
        continue;
      }
    }

    if (ch === ":") {
      const match = /^:([a-z0-9_+-]{2,32}):/.exec(source.slice(i));
      if (match) {
        const shortcode = match[1] ?? "";
        const resolved = resolveShortcode(shortcode);
        if (resolved) {
          push({ type: "emoji", shortcode, text: resolved });
          i += match[0].length;
          continue;
        }
      }
    }

    if ((ch === "h" || ch === "H" || ch === "w" || ch === "W") && isWordOrHandleStart(source, i)) {
      const match = /^(?:https?:\/\/|www\.)[^\s<>"']+/i.exec(source.slice(i));
      if (match) {
        const raw = match[0];
        const { url, trailing } = trimAutolinkTrailing(raw);
        const classification = classifyLink(url);
        if (classification.kind === "link") {
          push({
            type: "link",
            href: classification.href,
            safety: classification.safety,
            children: [{ type: "text", text: url }],
            label: url,
          });
          buffer += trailing;
          i += raw.length;
          continue;
        }
      }
    }

    buffer += ch;
    i++;
  }

  flush();
  return tokens;
}

/** Parse inline Markdown (emphasis, code, links, mentions, channels, emoji). */
export function parseMarkdownInline(source: string): MarkdownInline[] {
  return parseInlineInternal(source.replace(/\r\n?/g, "\n"), 0);
}

interface ListMarker {
  indent: number;
  ordered: boolean;
  number: number;
  marker: string;
  content: string;
}

function matchListMarker(line: string): ListMarker | null {
  const match = /^( {0,3})([-*+]|\d{1,9}[.)])([ \t]+|$)(.*)$/.exec(line);
  if (!match) return null;
  const marker = match[2] ?? "";
  const ordered = /\d/.test(marker[0] ?? "");
  const number = ordered ? Number.parseInt(marker, 10) : 1;
  const content = match[4] ?? "";
  // A marker with no content is valid but consumes the empty item.
  if (/^[*+-]$/.test(marker) && !content && line.trim() !== marker) return null;
  return {
    indent: (match[1] ?? "").length,
    ordered,
    number: Number.isFinite(number) ? number : 1,
    marker,
    content,
  };
}

const FENCE_RE = /^ {0,3}(`{3,}|~{3,})[ \t]*([^\s`]*)[ \t]*$/;
const HEADING_RE = /^ {0,3}(#{1,6})(?:[ \t]+(.*))?$/;
const HR_RE = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const BLOCKQUOTE_RE = /^ {0,3}>(?: ?(.*))?$/;

function isBlockStart(line: string): boolean {
  return (
    FENCE_RE.test(line) ||
    HEADING_RE.test(line) ||
    HR_RE.test(line) ||
    BLOCKQUOTE_RE.test(line) ||
    matchListMarker(line) !== null
  );
}

function leadingSpaces(line: string): number {
  let count = 0;
  while (line[count] === " ") count++;
  return count;
}

function parseBlocks(lines: string[]): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (line.trim() === "") {
      i++;
      continue;
    }

    const fenceMatch = FENCE_RE.exec(line);
    if (fenceMatch) {
      const fence = fenceMatch[1] ?? "```";
      const fenceChar = fence[0] ?? "`";
      const fenceLen = fence.length;
      const indent = leadingSpaces(line);
      const lang = fenceMatch[2] ?? "";
      i++;
      const codeLines: string[] = [];
      const closing = new RegExp(`^ {0,3}${fenceChar === "`" ? "`" : "~"}{${fenceLen},}[ \\t]*$`);
      while (i < lines.length) {
        const current = lines[i] ?? "";
        if (closing.test(current)) {
          i++;
          break;
        }
        codeLines.push(current.slice(0, indent).trim() === "" ? current.slice(Math.min(indent, current.length)) : current);
        i++;
      }
      blocks.push({ type: "code", lang, code: codeLines.join("\n") });
      continue;
    }

    const headingMatch = HEADING_RE.exec(line);
    if (headingMatch) {
      const level = Math.min(6, (headingMatch[1] ?? "#").length) as 1 | 2 | 3 | 4 | 5 | 6;
      const raw = (headingMatch[2] ?? "").replace(/[ \t]+#+[ \t]*$/, "").trim();
      blocks.push({
        type: "heading",
        level,
        inlines: parseMarkdownInline(raw),
      });
      i++;
      continue;
    }

    if (HR_RE.test(line)) {
      blocks.push({ type: "thematic-break" });
      i++;
      continue;
    }

    if (BLOCKQUOTE_RE.test(line)) {
      const quoted: string[] = [];
      while (i < lines.length) {
        const current = lines[i] ?? "";
        const match = BLOCKQUOTE_RE.exec(current);
        if (!match) break;
        quoted.push(match[1] ?? "");
        i++;
      }
      blocks.push({ type: "blockquote", blocks: parseBlocks(quoted) });
      continue;
    }

    const firstMarker = matchListMarker(line);
    if (firstMarker) {
      const ordered = firstMarker.ordered;
      const baseIndent = firstMarker.indent;
      const start = firstMarker.number;
      const items: MarkdownBlock[][] = [];
      while (i < lines.length) {
        const markerLine = lines[i] ?? "";
        const marker = matchListMarker(markerLine);
        if (!marker || marker.ordered !== ordered || marker.indent !== baseIndent) break;
        const markerLength = marker.marker.length;
        const spacing = markerLine.charAt(marker.indent + markerLength);
        const gap = spacing === "" || spacing === "\t" ? 1 : 1;
        const contentIndent = marker.indent + markerLength + gap;
        const itemLines: string[] = [marker.content];
        i++;
        while (i < lines.length) {
          const current = lines[i] ?? "";
          if (current.trim() === "") {
            let nextNonBlank = i + 1;
            while (nextNonBlank < lines.length && (lines[nextNonBlank] ?? "").trim() === "") {
              nextNonBlank++;
            }
            if (nextNonBlank >= lines.length) {
              i = lines.length;
              break;
            }
            const nextLine = lines[nextNonBlank] ?? "";
            const nextIndent = leadingSpaces(nextLine);
            if (nextIndent >= contentIndent) {
              itemLines.push("");
              i++;
              continue;
            }
            i = nextNonBlank;
            break;
          }
          const indent = leadingSpaces(current);
          const nested = matchListMarker(current);
          const sibling =
            nested &&
            nested.ordered === ordered &&
            nested.indent === baseIndent;
          if (sibling) break;
          if (nested && nested.indent <= baseIndent) break;
          if (indent >= contentIndent) {
            itemLines.push(current.slice(contentIndent));
            i++;
            continue;
          }
          if (nested && nested.indent > baseIndent) {
            itemLines.push(current.slice(Math.min(indent, contentIndent)));
            i++;
            continue;
          }
          if (!isBlockStart(current)) {
            // Lazy paragraph continuation.
            itemLines.push(current.trimStart());
            i++;
            continue;
          }
          break;
        }
        items.push(parseBlocks(itemLines));
      }
      blocks.push({ type: "list", ordered, start, items });
      continue;
    }

    const paragraphLines: string[] = [];
    while (i < lines.length) {
      const current = lines[i] ?? "";
      if (current.trim() === "") break;
      if (paragraphLines.length > 0 && isBlockStart(current)) break;
      paragraphLines.push(current.trimStart());
      i++;
    }
    if (paragraphLines.length > 0) {
      blocks.push({
        type: "paragraph",
        inlines: parseMarkdownInline(paragraphLines.join("\n")),
      });
    } else {
      i++;
    }
  }

  return blocks;
}

/** Parse the supported Markdown subset into a safe token AST. */
export function parseMarkdown(source: string): MarkdownBlock[] {
  const normalized = String(source ?? "").replace(/\r\n?/g, "\n");
  return parseBlocks(normalized.split("\n"));
}

/** Plain-text projection used for summaries and accessibility labels. */
export function markdownToPlainText(source: string): string {
  const pieces: string[] = [];
  const inlines = (tokens: readonly MarkdownInline[]) => {
    for (const token of tokens) {
      switch (token.type) {
        case "text":
        case "code":
          pieces.push(token.text);
          break;
        case "mention":
        case "channel":
        case "emoji":
          pieces.push(token.text);
          break;
        case "break":
          pieces.push("\n");
          break;
        case "strong":
        case "em":
        case "del":
        case "link":
          inlines(token.children);
          break;
      }
    }
  };
  const blocks = (list: readonly MarkdownBlock[]) => {
    for (const block of list) {
      switch (block.type) {
        case "paragraph":
        case "heading":
          inlines(block.inlines);
          pieces.push(" ");
          break;
        case "code":
          pieces.push(block.code, " ");
          break;
        case "blockquote":
          blocks(block.blocks);
          break;
        case "list":
          for (const item of block.items) blocks(item);
          break;
        case "thematic-break":
          break;
      }
    }
  };
  blocks(parseMarkdown(source));
  return pieces.join("").replace(/[ \t]+\n/g, "\n").trim();
}
