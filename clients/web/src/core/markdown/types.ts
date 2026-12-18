/* Safe Markdown token AST (pure, no HTML, no framework dependencies). */

export type MarkdownBlock =
  | { type: "paragraph"; children: MarkdownInline[] }
  | { type: "heading"; level: 1 | 2 | 3 | 4 | 5 | 6; children: MarkdownInline[] }
  | { type: "code_block"; language?: string; code: string }
  | { type: "blockquote"; children: MarkdownBlock[] }
  | { type: "list"; ordered: boolean; start?: number; items: MarkdownListItem[] }
  | { type: "thematic_break" };

export interface MarkdownListItem {
  children: MarkdownInline[];
  sublist?: { ordered: boolean; start?: number; items: MarkdownListItem[] };
}

export type MarkdownInline =
  | { type: "text"; value: string }
  | { type: "strong"; children: MarkdownInline[] }
  | { type: "em"; children: MarkdownInline[] }
  | { type: "del"; children: MarkdownInline[] }
  | { type: "code_inline"; value: string }
  | { type: "link"; href: string; title?: string; auto?: boolean; children: MarkdownInline[] }
  | { type: "mention"; name: string }
  | { type: "channel"; name: string }
  | { type: "emoji"; shortcode: string; unicode: string }
  | {
      type: "custom_emoji";
      shortcode: string;
      name?: string;
      glyph?: string;
      url?: string;
      tone?: string;
    }
  | { type: "break" };

export interface MarkdownDocument {
  type: "doc";
  children: MarkdownBlock[];
}

export type CustomEmojiTone = "accent" | "success" | "warning" | "danger" | "neutral";

export interface CustomEmojiDef {
  shortcode: string;
  name: string;
  keywords?: string[];
  /** Optional image URL (only http/https allowed by the renderer). */
  url?: string;
  /** Optional glyph fallback rendered as a styled token when no URL is set. */
  glyph?: string;
  tone?: CustomEmojiTone;
}

export interface MarkdownOptions {
  /** Custom emoji available in addition to built-in defaults. */
  customEmoji?: CustomEmojiDef[];
  /** Convert single newlines in paragraphs to line breaks (default true). */
  breaks?: boolean;
  /** Enable @mention tokens (default true). */
  mentions?: boolean;
  /** Enable #channel tokens (default true). */
  channels?: boolean;
  /** Enable bare URL autolinking (default true). */
  autoLink?: boolean;
}

export const MAX_MARKDOWN_INPUT = 20_000;
