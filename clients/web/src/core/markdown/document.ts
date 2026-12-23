/* Core Markdown document entry: clamps input and builds the token AST. */
import { resolveOptions } from "./options";
import { parseBlocks } from "./blocks";
import { MAX_MARKDOWN_INPUT } from "./types";
import type { MarkdownDocument, MarkdownOptions } from "./types";

/** Parse Markdown source into a safe token document. Never produces HTML tokens. */
export function parseMarkdown(
  source: string,
  options: MarkdownOptions = {},
): MarkdownDocument {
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
