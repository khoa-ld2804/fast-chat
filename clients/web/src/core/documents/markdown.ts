/* Document Markdown parser facade: re-exports types and public parser helpers. */
export type {
  LinkSafety,
  MarkdownBlock,
  MarkdownInline,
  MarkdownLinkClassification,
  MarkdownLinkToken,
} from "./markdown-types.ts";
export { resolveShortcode } from "./shortcodes.ts";
export { classifyLink } from "./link-policy.ts";
export { parseMarkdownInline } from "./inline-parser.ts";
export { parseMarkdown } from "./block-parser.ts";
export { markdownToPlainText } from "./plain-text.ts";
