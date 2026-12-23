/* Document Markdown plain-text projection for summaries and accessibility labels. */
import { parseMarkdown } from "./block-parser.ts";
import type { MarkdownBlock, MarkdownInline } from "./markdown-types.ts";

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
  return pieces
    .join("")
    .replace(/[ \t]+\n/g, "\n")
    .trim();
}
