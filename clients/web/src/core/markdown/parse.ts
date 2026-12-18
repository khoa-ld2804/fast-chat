/* Pure, safe Markdown subset parser -> token AST. Never emits raw HTML. */
import { customEmojiMap, SHORTCODE_EMOJI } from "./emoji";
import type {
  CustomEmojiDef,
  MarkdownBlock,
  MarkdownDocument,
  MarkdownInline,
  MarkdownListItem,
  MarkdownOptions,
} from "./types";
import { MAX_MARKDOWN_INPUT } from "./types";

const ESCAPABLE = "\\`*_{}[]()#+-.!~|>";
const BOUNDARY_BEFORE_MENTION = /[A-Za-z0-9_/.#@+-]/;
const BOUNDARY_BEFORE_LINK = /[A-Za-z0-9_/]/;

export interface ResolvedMarkdownOptions {
  breaks: boolean;
  mentions: boolean;
  channels: boolean;
  autoLink: boolean;
  customEmoji: Map<string, CustomEmojiDef>;
}

function resolveOptions(options: MarkdownOptions = {}): ResolvedMarkdownOptions {
  return {
    breaks: options.breaks !== false,
    mentions: options.mentions !== false,
    channels: options.channels !== false,
    autoLink: options.autoLink !== false,
    customEmoji: customEmojiMap(options.customEmoji ?? []),
  };
}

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
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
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

function boundaryBefore(src: string, i: number, blocked: RegExp): boolean {
  if (i === 0) return true;
  return !blocked.test(src[i - 1]!);
}

function countChar(s: string, ch: string): number {
  let n = 0;
  for (const c of s) if (c === ch) n += 1;
  return n;
}

function trimUrlTail(raw: string): string {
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

function findBacktickClose(src: string, from: number, runLength: number): number {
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
function readBracketed(src: string, start: number): { content: string; end: number } | null {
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

function readParenGroup(src: string, start: number): { content: string; end: number } | null {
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

function parseLinkDestination(raw: string): { href: string; title?: string } {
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
function findClosingDelimiter(src: string, from: number, delim: string, ch: string): number {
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

interface InlineCtx {
  opts: ResolvedMarkdownOptions;
  inLink: boolean;
}

function parseInline(src: string, opts: ResolvedMarkdownOptions, inLink = false): MarkdownInline[] {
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
        if (value.length >= 2 && value.startsWith(" ") && value.endsWith(" ") && value.trim() !== "") {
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
        /^<([A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)>/.exec(rest);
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
        const blockedOpen = (ch === "_" || ch === "~") && /[A-Za-z0-9]/.test(prev);
        if (!next || /\s/.test(next) || blockedOpen) {
          text += delim;
          i += run;
          continue;
        }
        const close = findClosingDelimiter(src, i + run, delim, ch);
        if (close > i + run) {
          const children = parseInline(src.slice(i + run, close), opts, ctx.inLink);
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

/* ------------------------------------------------------------------ */
/* Block parsing                                                       */
/* ------------------------------------------------------------------ */

interface ListMatch {
  indent: number;
  marker: string;
  ordered: boolean;
  content: string;
}

const LIST_ITEM_RE = /^( {0,3})([-+*]|\d{1,9}[.)])(?:[ \t]+(.*)|[ \t]*)$/;

function matchListItem(line: string): ListMatch | null {
  const m = LIST_ITEM_RE.exec(line);
  if (!m) return null;
  const marker = m[2]!;
  return {
    indent: m[1]!.length,
    marker,
    ordered: /\d/.test(marker),
    content: m[3] ?? "",
  };
}

const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})[ \t]*(.*)$/;
const FENCE_CLOSE_RE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
const HEADING_RE = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/;
const HR_RE = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;

function fenceOpen(line: string): { char: string; length: number; info: string } | null {
  const m = FENCE_OPEN_RE.exec(line);
  if (!m) return null;
  const fence = m[1]!;
  const info = m[2] ?? "";
  if (fence[0] === "`" && info.includes("`")) return null;
  return { char: fence[0]!, length: fence.length, info };
}

function isBlockStart(line: string): boolean {
  return (
    fenceOpen(line) !== null ||
    HEADING_RE.test(line) ||
    HR_RE.test(line) ||
    /^ {0,3}>/.test(line) ||
    matchListItem(line) !== null
  );
}

function buildList(
  lines: string[],
  startIdx: number,
  opts: ResolvedMarkdownOptions,
  depth: number,
): { block: Extract<MarkdownBlock, { type: "list" }>; next: number } | null {
  const first = matchListItem(lines[startIdx] ?? "");
  if (!first) return null;
  const ordered = first.ordered;
  const startNumber = ordered ? Number.parseInt(first.marker, 10) : undefined;
  const items: MarkdownListItem[] = [];
  let i = startIdx;

  while (i < lines.length) {
    const m = matchListItem(lines[i]!);
    if (!m || m.ordered !== ordered || m.indent > 3) break;

    const contentLines: string[] = [m.content];
    const nestedLines: string[] = [];
    i += 1;

    while (i < lines.length) {
      const line = lines[i]!;
      if (line.trim() === "") break;
      const indentMatch = /^([ \t]+)/.exec(line);
      const indent = indentMatch ? indentMatch[1]!.replace(/\t/g, "    ").length : 0;
      if (indent === 0) break;
      const stripped = line.replace(/^[ \t]+/, "");
      if (depth < 1 && indent >= 2 && indent <= 8) {
        if (nestedLines.length > 0) {
          nestedLines.push(stripped);
          i += 1;
          continue;
        }
        if (matchListItem(stripped) || /^([-+*]|\d{1,9}[.)])(\s|$)/.test(stripped)) {
          nestedLines.push(stripped);
          i += 1;
          continue;
        }
      }
      if (depth < 1 && nestedLines.length > 0 && indent <= 8) {
        // Continuation line belonging to the nested list item.
        nestedLines.push(stripped);
        i += 1;
        continue;
      }
      if (indent >= 2) {
        contentLines.push(line.replace(/^[ \t]{1,4}/, ""));
        i += 1;
        continue;
      }
      break;
    }

    const children = parseInline(contentLines.join("\n").trimEnd(), opts);
    const item: MarkdownListItem = { children };
    if (nestedLines.length > 0) {
      const nested = buildList(nestedLines, 0, opts, depth + 1);
      if (nested) {
        item.sublist = {
          ordered: nested.block.ordered,
          ...(nested.block.start !== undefined ? { start: nested.block.start } : {}),
          items: nested.block.items,
        };
      } else {
        item.children.push(...parseInline(`\n${nestedLines.join("\n")}`, opts));
      }
    }
    items.push(item);

    if (i < lines.length && lines[i]!.trim() === "") {
      let k = i;
      while (k < lines.length && lines[k]!.trim() === "") k += 1;
      const after = k < lines.length ? matchListItem(lines[k]!) : null;
      if (after && after.ordered === ordered && after.indent <= 3) {
        i = k;
        continue;
      }
      break;
    }
    const nextMatch = i < lines.length ? matchListItem(lines[i]!) : null;
    if (!nextMatch || nextMatch.ordered !== ordered) break;
  }

  return {
    block: {
      type: "list",
      ordered,
      ...(startNumber !== undefined ? { start: startNumber } : {}),
      items,
    },
    next: i,
  };
}

function parseBlocks(source: string, opts: ResolvedMarkdownOptions): MarkdownBlock[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;

    if (line.trim() === "") {
      i += 1;
      continue;
    }

    /* Fenced code block */
    const fence = fenceOpen(line);
    if (fence) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length) {
        const close = FENCE_CLOSE_RE.exec(lines[i]!);
        if (close && close[1]![0] === fence.char && close[1]!.length >= fence.length) {
          i += 1;
          break;
        }
        codeLines.push(lines[i]!);
        i += 1;
      }
      const rawLang = fence.info.trim().split(/\s+/)[0] ?? "";
      const language = /^[A-Za-z0-9_+#.-]{1,24}$/.test(rawLang) ? rawLang : undefined;
      blocks.push({
        type: "code_block",
        ...(language ? { language } : {}),
        code: codeLines.join("\n"),
      });
      continue;
    }

    /* ATX heading */
    const heading = HEADING_RE.exec(line);
    if (heading) {
      const level = Math.min(6, heading[1]!.length) as 1 | 2 | 3 | 4 | 5 | 6;
      const content = (heading[2] ?? "").replace(/[ \t]+#+[ \t]*$/, "").trim();
      blocks.push({
        type: "heading",
        level,
        children: content ? parseInline(content, opts) : [],
      });
      i += 1;
      continue;
    }

    /* Thematic break */
    if (HR_RE.test(line)) {
      blocks.push({ type: "thematic_break" });
      i += 1;
      continue;
    }

    /* Blockquote */
    if (/^ {0,3}>/.test(line)) {
      const inner: string[] = [];
      while (i < lines.length && /^ {0,3}>/.test(lines[i]!)) {
        inner.push(lines[i]!.replace(/^ {0,3}> ?/, ""));
        i += 1;
      }
      blocks.push({ type: "blockquote", children: parseBlocks(inner.join("\n"), opts) });
      continue;
    }

    /* Lists */
    if (matchListItem(line)) {
      const result = buildList(lines, i, opts, 0);
      if (result) {
        blocks.push(result.block);
        i = result.next;
        continue;
      }
    }

    /* Paragraph */
    const paraLines: string[] = [line];
    i += 1;
    while (i < lines.length) {
      const next = lines[i]!;
      if (next.trim() === "") break;
      if (isBlockStart(next)) break;
      paraLines.push(next);
      i += 1;
    }
    blocks.push({
      type: "paragraph",
      children: parseInline(paraLines.join("\n").trimEnd(), opts),
    });
  }

  return blocks;
}

/** Parse Markdown source into a safe token document. Never produces HTML tokens. */
export function parseMarkdown(source: string, options: MarkdownOptions = {}): MarkdownDocument {
  const input =
    typeof source === "string"
      ? source.length > MAX_MARKDOWN_INPUT
        ? source.slice(0, MAX_MARKDOWN_INPUT)
        : source
      : "";
  const opts = resolveOptions(options);
  if (!input.trim()) return { type: "doc", children: [] };
  return { type: "doc", children: parseBlocks(input, opts) };
}

/** Flattens inline nodes to plain text (useful for previews, search, copy). */
export function inlinePlainText(nodes: readonly MarkdownInline[]): string {
  let out = "";
  for (const node of nodes) {
    switch (node.type) {
      case "text":
        out += node.value;
        break;
      case "code_inline":
        out += node.value;
        break;
      case "mention":
        out += `@${node.name}`;
        break;
      case "channel":
        out += `#${node.name}`;
        break;
      case "emoji":
        out += node.unicode;
        break;
      case "custom_emoji":
        out += `:${node.shortcode}:`;
        break;
      case "break":
        out += "\n";
        break;
      case "link":
      case "strong":
      case "em":
      case "del":
        out += inlinePlainText(node.children);
        break;
    }
  }
  return out;
}

/** Flattens a block document to text. */
export function plainText(doc: MarkdownDocument): string {
  const part = (block: MarkdownBlock): string => {
    switch (block.type) {
      case "paragraph":
      case "heading":
        return inlinePlainText(block.children);
      case "code_block":
        return block.code;
      case "blockquote":
        return block.children.map(part).join("\n");
      case "list":
        return block.items
          .map((item) => {
            const head = inlinePlainText(item.children);
            const sub = item.sublist
              ? "\n" + item.sublist.items.map((s) => `  ${inlinePlainText(s.children)}`).join("\n")
              : "";
            return head + sub;
          })
          .join("\n");
      case "thematic_break":
        return "---";
    }
  };
  return doc.children.map(part).join("\n\n");
}
