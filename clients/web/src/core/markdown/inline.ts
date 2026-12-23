/* Core Markdown inline parser: emphasis, code spans, links, mentions, channels, emoji, and breaks. */
import { SHORTCODE_EMOJI } from "./emoji";
import {
  findBacktickClose,
  findClosingDelimiter,
  parseLinkDestination,
  readBracketed,
  readParenGroup,
} from "./inline-delimiters";
import type { ResolvedMarkdownOptions } from "./options";
import type { MarkdownInline } from "./types";
import {
  BOUNDARY_BEFORE_LINK,
  BOUNDARY_BEFORE_MENTION,
  boundaryBefore,
  sanitizeUrl,
  trimUrlTail,
} from "./url";

const ESCAPABLE = "\\`*_{}[]()#+-.!~|>";

interface InlineCtx {
  opts: ResolvedMarkdownOptions;
  inLink: boolean;
}

export function parseInline(
  src: string,
  opts: ResolvedMarkdownOptions,
  inLink = false,
): MarkdownInline[] {
  const out: MarkdownInline[] = [];
  let text = "";
  let i = 0;
  const flush = () => {
    if (text) {
      out.push({ type: "text", value: text });
      text = "";
    }
  };
  const push = (node: MarkdownInline) => {
    flush();
    out.push(node);
  };

  const ctx: InlineCtx = { opts, inLink };

  while (i < src.length) {
    const ch = src[i]!;

    /* Line breaks */
    if (ch === "\n") {
      const hard = / {2,}$/.test(text) || text.endsWith("\\");
      if (hard) text = text.replace(/ {2,}$/, "").replace(/\\$/, "");
      if (hard || opts.breaks) {
        push({ type: "break" });
      } else {
        text += " ";
      }
      i += 1;
      continue;
    }

    /* Backslash escapes + hard break */
    if (ch === "\\" && i + 1 < src.length) {
      const nx = src[i + 1]!;
      if (nx === "\n") {
        push({ type: "break" });
        i += 2;
        continue;
      }
      if (ESCAPABLE.includes(nx)) {
        text += nx;
        i += 2;
        continue;
      }
    }

    /* Inline code */
    if (ch === "`") {
      let n = 0;
      while (src[i + n] === "`") n += 1;
      const close = findBacktickClose(src, i + n, n);
      if (close > 0) {
        let value = src.slice(i + n, close).replace(/\n/g, " ");
        if (
          value.length >= 2 &&
          value.startsWith(" ") &&
          value.endsWith(" ") &&
          value.trim() !== ""
        ) {
          value = value.slice(1, -1);
        }
        push({ type: "code_inline", value });
        i = close + n;
        continue;
      }
      text += "`".repeat(n);
      i += n;
      continue;
    }

    /* Links: [label](url) */
    if (ch === "[" && !ctx.inLink) {
      const label = readBracketed(src, i);
      if (label && src[label.end] === "(") {
        const group = readParenGroup(src, label.end);
        if (group) {
          const dest = parseLinkDestination(group.content);
          const href = sanitizeUrl(dest.href);
          const children = parseInline(label.content, opts, true);
          if (href) {
            const node: MarkdownInline = {
              type: "link",
              href,
              children,
              ...(dest.title ? { title: dest.title } : {}),
            };
            push(node);
          } else {
            flush();
            out.push(...children);
          }
          i = group.end;
          continue;
        }
      }
    }

    /* Autolinks: <https://...> and <mailto:...> / <user@host> */
    if (ch === "<" && !ctx.inLink) {
      const rest = src.slice(i);
      const urlMatch = /^<([a-zA-Z][a-zA-Z0-9+.-]{1,31}:[^\s<>]*)>/.exec(rest);
      if (urlMatch) {
        const inner = urlMatch[1]!;
        const href = sanitizeUrl(inner);
        if (href) {
          push({
            type: "link",
            href,
            auto: true,
            children: [{ type: "text", value: inner }],
          });
          i += urlMatch[0].length;
          continue;
        }
      }
      const emailMatch =
        /^<([A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)>/.exec(
          rest,
        );
      if (emailMatch) {
        const inner = emailMatch[1]!;
        const href = sanitizeUrl(`mailto:${inner}`);
        if (href) {
          push({
            type: "link",
            href,
            auto: true,
            children: [{ type: "text", value: inner }],
          });
          i += emailMatch[0].length;
          continue;
        }
      }
    }

    /* Emphasis / strong / strikethrough */
    if (ch === "*" || ch === "_" || ch === "~") {
      const run =
        ch === "~"
          ? src.startsWith("~~", i)
            ? 2
            : 0
          : src.startsWith(ch + ch + ch, i)
            ? 3
            : src.startsWith(ch + ch, i)
              ? 2
              : 1;

      if (run > 0) {
        const delim = ch.repeat(run);
        const prev = i > 0 ? src[i - 1]! : "";
        const next = src[i + run] ?? "";
        const blockedOpen =
          (ch === "_" || ch === "~") && /[A-Za-z0-9]/.test(prev);
        if (!next || /\s/.test(next) || blockedOpen) {
          text += delim;
          i += run;
          continue;
        }
        const close = findClosingDelimiter(src, i + run, delim, ch);
        if (close > i + run) {
          const children = parseInline(
            src.slice(i + run, close),
            opts,
            ctx.inLink,
          );
          if (run === 3) {
            push({ type: "strong", children: [{ type: "em", children }] });
          } else if (ch === "~") {
            push({ type: "del", children });
          } else {
            push({ type: run === 2 ? "strong" : "em", children });
          }
          i = close + run;
          continue;
        }
        text += delim;
        i += run;
        continue;
      }
    }

    /* Bare URL autolinks */
    if (
      !ctx.inLink &&
      opts.autoLink &&
      (ch === "h" || ch === "H") &&
      boundaryBefore(src, i, BOUNDARY_BEFORE_LINK) &&
      /^https?:\/\//i.test(src.slice(i, i + 8))
    ) {
      const m = /^https?:\/\/[^\s<>"']+/i.exec(src.slice(i));
      if (m) {
        const rawUrl = trimUrlTail(m[0]);
        const href = sanitizeUrl(rawUrl);
        if (href && rawUrl.length > 0) {
          push({
            type: "link",
            href,
            auto: true,
            children: [{ type: "text", value: rawUrl }],
          });
          i += rawUrl.length;
          continue;
        }
      }
    }

    /* @mentions */
    if (
      !ctx.inLink &&
      opts.mentions &&
      ch === "@" &&
      boundaryBefore(src, i, BOUNDARY_BEFORE_MENTION)
    ) {
      const m = /^@([A-Za-z][A-Za-z0-9_.-]{0,31})/.exec(src.slice(i));
      if (m) {
        const name = m[1]!.replace(/[._-]+$/, "");
        if (name.length > 0) {
          push({ type: "mention", name });
          i += 1 + name.length;
          continue;
        }
      }
    }

    /* #channel links */
    if (
      !ctx.inLink &&
      opts.channels &&
      ch === "#" &&
      boundaryBefore(src, i, BOUNDARY_BEFORE_MENTION)
    ) {
      const m = /^#([A-Za-z0-9][A-Za-z0-9_-]{0,31})/.exec(src.slice(i));
      if (m) {
        const name = m[1]!.replace(/-+$/, "");
        const hexLike = /^[0-9A-Fa-f]{2,8}$/.test(name);
        if (name.length > 0 && !hexLike) {
          push({ type: "channel", name });
          i += 1 + name.length;
          continue;
        }
      }
    }

    /* :emoji: shortcodes (Unicode + workspace custom; unknown stays literal) */
    if (ch === ":" && (i === 0 || !/[A-Za-z0-9_/]/.test(src[i - 1]!))) {
      const m = /^:([A-Za-z0-9_+-]{1,48}):/.exec(src.slice(i));
      if (m) {
        const code = m[1]!.toLowerCase();
        const unicode = SHORTCODE_EMOJI.get(code);
        if (unicode) {
          push({ type: "emoji", shortcode: code, unicode });
          i += m[0].length;
          continue;
        }
        const custom = opts.customEmoji.get(code);
        if (custom) {
          const url = custom.url ? sanitizeUrl(custom.url) : null;
          const node: MarkdownInline = {
            type: "custom_emoji",
            shortcode: code,
            ...(custom.name ? { name: custom.name } : {}),
            ...(custom.glyph ? { glyph: custom.glyph } : {}),
            ...(url ? { url } : {}),
            ...(custom.tone ? { tone: custom.tone } : {}),
          };
          push(node);
          i += m[0].length;
          continue;
        }
      }
    }

    text += ch;
    i += 1;
  }

  flush();
  return out;
}
