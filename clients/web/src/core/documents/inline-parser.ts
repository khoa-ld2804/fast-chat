/* Document Markdown inline parser: emphasis, code, links, mentions, channels, emoji, and breaks. */
import { classifyLink } from "./link-policy.ts";
import {
  ESCAPABLE,
  MAX_INLINE_DEPTH,
  WORD_RE,
  canOpenEmphasis,
  findClosingDelimiter,
  findCodeSpan,
  isWordOrHandleStart,
  previousChar,
  trimAutolinkTrailing,
} from "./inline-syntax.ts";
import { resolveShortcode } from "./shortcodes.ts";
import type { MarkdownInline } from "./markdown-types.ts";

function parseInlineInternal(source: string, depth: number): MarkdownInline[] {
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
      const found = findClosingDelimiter(
        source,
        i + openLength,
        marker,
        ch === "_",
      );
      if (found >= 0) {
        const inner = source.slice(i + openLength, found);
        const children = parseInlineInternal(inner, depth + 1);
        if (marker === "~~") push({ type: "del", children });
        else if (marker === "**" || marker === "__")
          push({ type: "strong", children });
        else if (marker === "*" || marker === "_")
          push({ type: "em", children });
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

    if (
      (ch === "h" || ch === "H" || ch === "w" || ch === "W") &&
      isWordOrHandleStart(source, i)
    ) {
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
