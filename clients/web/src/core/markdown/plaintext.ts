/* Core Markdown plain-text projections: inline token flattening and document summaries. */
import type { MarkdownBlock, MarkdownDocument, MarkdownInline } from "./types";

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
              ? "\n" +
                item.sublist.items
                  .map((s) => `  ${inlinePlainText(s.children)}`)
                  .join("\n")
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
