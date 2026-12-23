/* Core Markdown parser facade. Re-exports the public parser API from focused modules. */
export { parseMarkdown } from "./document";
export { inlinePlainText, plainText } from "./plaintext";
export type { ResolvedMarkdownOptions } from "./options";
export { sanitizeUrl } from "./url";
