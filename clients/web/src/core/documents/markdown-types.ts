/* Document Markdown token AST types: safe, DOM-free inline and block shapes. */

export type LinkSafety = "secure" | "insecure";

export type MarkdownLinkClassification =
  | { kind: "link"; href: string; safety: LinkSafety }
  | { kind: "blocked"; reason: string };

export type MarkdownInline =
  | { type: "text"; text: string }
  | { type: "strong"; children: MarkdownInline[] }
  | { type: "em"; children: MarkdownInline[] }
  | { type: "del"; children: MarkdownInline[] }
  | { type: "code"; text: string }
  | {
      type: "link";
      href: string;
      safety: LinkSafety;
      children: MarkdownInline[];
      label: string;
    }
  | { type: "break" }
  | { type: "mention"; text: string }
  | { type: "channel"; text: string }
  | { type: "emoji"; shortcode: string; text: string };

export type MarkdownLinkToken = Extract<MarkdownInline, { type: "link" }>;

export type MarkdownBlock =
  | { type: "paragraph"; inlines: MarkdownInline[] }
  | { type: "heading"; level: 1 | 2 | 3 | 4 | 5 | 6; inlines: MarkdownInline[] }
  | { type: "code"; lang: string; code: string }
  | { type: "blockquote"; blocks: MarkdownBlock[] }
  | {
      type: "list";
      ordered: boolean;
      start: number;
      items: MarkdownBlock[][];
    }
  | { type: "thematic-break" };
