/* Document Markdown block parser: fences, headings, quotes, lists, and paragraphs. */
import { parseMarkdownInline } from "./inline-parser.ts";
import type { MarkdownBlock } from "./markdown-types.ts";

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
      const closing = new RegExp(
        `^ {0,3}${fenceChar === "`" ? "`" : "~"}{${fenceLen},}[ \\t]*$`,
      );
      while (i < lines.length) {
        const current = lines[i] ?? "";
        if (closing.test(current)) {
          i++;
          break;
        }
        codeLines.push(
          current.slice(0, indent).trim() === ""
            ? current.slice(Math.min(indent, current.length))
            : current,
        );
        i++;
      }
      blocks.push({ type: "code", lang, code: codeLines.join("\n") });
      continue;
    }

    const headingMatch = HEADING_RE.exec(line);
    if (headingMatch) {
      const level = Math.min(6, (headingMatch[1] ?? "#").length) as
        | 1
        | 2
        | 3
        | 4
        | 5
        | 6;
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
        if (
          !marker ||
          marker.ordered !== ordered ||
          marker.indent !== baseIndent
        )
          break;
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
            while (
              nextNonBlank < lines.length &&
              (lines[nextNonBlank] ?? "").trim() === ""
            ) {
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
