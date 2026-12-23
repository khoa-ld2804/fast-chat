/* Core Markdown block parser: headings, fences, quotes, lists, thematic breaks, and paragraphs. */
import { parseInline } from "./inline";
import type { ResolvedMarkdownOptions } from "./options";
import type { MarkdownBlock, MarkdownListItem } from "./types";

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

function fenceOpen(
  line: string,
): { char: string; length: number; info: string } | null {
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
      const indent = indentMatch
        ? indentMatch[1]!.replace(/\t/g, "    ").length
        : 0;
      if (indent === 0) break;
      const stripped = line.replace(/^[ \t]+/, "");
      if (depth < 1 && indent >= 2 && indent <= 8) {
        if (nestedLines.length > 0) {
          nestedLines.push(stripped);
          i += 1;
          continue;
        }
        if (
          matchListItem(stripped) ||
          /^([-+*]|\d{1,9}[.)])(\s|$)/.test(stripped)
        ) {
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
          ...(nested.block.start !== undefined
            ? { start: nested.block.start }
            : {}),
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

export function parseBlocks(
  source: string,
  opts: ResolvedMarkdownOptions,
): MarkdownBlock[] {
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
        if (
          close &&
          close[1]![0] === fence.char &&
          close[1]!.length >= fence.length
        ) {
          i += 1;
          break;
        }
        codeLines.push(lines[i]!);
        i += 1;
      }
      const rawLang = fence.info.trim().split(/\s+/)[0] ?? "";
      const language = /^[A-Za-z0-9_+#.-]{1,24}$/.test(rawLang)
        ? rawLang
        : undefined;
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
      blocks.push({
        type: "blockquote",
        children: parseBlocks(inner.join("\n"), opts),
      });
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
