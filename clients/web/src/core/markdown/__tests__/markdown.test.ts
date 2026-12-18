/* Pure parser tests via Node's built-in test runner + native TS stripping. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      context.parentURL &&
      !path.extname(specifier)
    ) {
      const base = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier);
      for (const candidate of [base + ".ts", base + ".tsx", path.join(base, "index.ts")]) {
        if (fs.existsSync(candidate)) {
          return { url: pathToFileURL(candidate).href, shortCircuit: true };
        }
      }
    }
    return nextResolve(specifier, context);
  },
});

const {
  DEFAULT_CUSTOM_EMOJIS,
  EMOJI_CATALOG,
  applyFormat,
  applySkinTone,
  applySkinToneToShortcode,
  insertAtSelection,
  parseMarkdown,
  plainText,
  sanitizeUrl,
  searchCustomEmoji,
  searchEmoji,
} = await import("../index.ts");
import type { MarkdownBlock, MarkdownInline, MarkdownListItem } from "../types.ts";

function blocks(src: string, opts?: Parameters<typeof parseMarkdown>[1]): MarkdownBlock[] {
  return parseMarkdown(src, opts).children;
}

function onlyParagraph(src: string, opts?: Parameters<typeof parseMarkdown>[1]): MarkdownInline[] {
  const b = blocks(src, opts);
  assert.equal(b.length, 1, `expected 1 block, got ${b.length}: ${JSON.stringify(b)}`);
  assert.equal(b[0]!.type, "paragraph");
  return (b[0] as Extract<MarkdownBlock, { type: "paragraph" }>).children;
}

function collectTypes(nodes: unknown[]): string[] {
  const types: string[] = [];
  const walk = (value: unknown) => {
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    if (!value || typeof value !== "object") return;
    const obj = value as Record<string, unknown>;
    if (typeof obj.type === "string") types.push(obj.type);
    for (const key of ["children", "items", "sublist"]) {
      if (obj[key]) walk(obj[key]);
    }
  };
  walk(nodes);
  return types;
}

/* ------------------------------------------------------------------ */
/* Inline formatting                                                   */
/* ------------------------------------------------------------------ */

test("paragraphs split on blank lines and line breaks are explicit", () => {
  const doc = blocks("first line\nsecond line\n\nsecond paragraph");
  assert.equal(doc.length, 2);
  const first = (doc[0] as Extract<MarkdownBlock, { type: "paragraph" }>).children;
  assert.deepEqual(first, [
    { type: "text", value: "first line" },
    { type: "break" },
    { type: "text", value: "second line" },
  ]);
  const second = (doc[1] as Extract<MarkdownBlock, { type: "paragraph" }>).children;
  assert.deepEqual(second, [{ type: "text", value: "second paragraph" }]);
});

test("bold, italic, bold-italic, strikethrough nest", () => {
  const nodes = onlyParagraph("**bold** *italic* ***both*** ~~gone~~ **bold _inner_**");
  const strong = nodes.find((n) => n.type === "strong") as Extract<MarkdownInline, { type: "strong" }>;
  assert.ok(strong);
  assert.deepEqual(strong.children, [{ type: "text", value: "bold" }]);
  assert.ok(nodes.some((n) => n.type === "em"));
  const triple = nodes.find(
    (n) => n.type === "strong" && n.children.some((c) => c.type === "em"),
  );
  assert.ok(triple, "***both*** becomes strong>em");
  assert.ok(nodes.some((n) => n.type === "del"));
  assert.deepEqual(onlyParagraph("**bold _inner_**"), [
    {
      type: "strong",
      children: [
        { type: "text", value: "bold " },
        { type: "em", children: [{ type: "text", value: "inner" }] },
      ],
    },
  ]);
});

test("underscores inside words stay literal and escaped markers stay literal", () => {
  assert.deepEqual(onlyParagraph("snake_case_name"), [{ type: "text", value: "snake_case_name" }]);
  assert.deepEqual(onlyParagraph("\\*not italic\\*"), [{ type: "text", value: "*not italic*" }]);
  assert.deepEqual(onlyParagraph("2 * 3 * 4"), [{ type: "text", value: "2 * 3 * 4" }]);
});

test("inline code preserves content and supports variable backtick fences", () => {
  assert.deepEqual(onlyParagraph("run `npm test` now"), [
    { type: "text", value: "run " },
    { type: "code_inline", value: "npm test" },
    { type: "text", value: " now" },
  ]);
  assert.deepEqual(onlyParagraph("``a ` b``"), [{ type: "code_inline", value: "a ` b" }]);
  assert.deepEqual(onlyParagraph("**not bold `**` inside**"), [
    {
      type: "strong",
      children: [
        { type: "text", value: "not bold " },
        { type: "code_inline", value: "**" },
        { type: "text", value: " inside" },
      ],
    },
  ]);
});

/* ------------------------------------------------------------------ */
/* Security / XSS                                                      */
/* ------------------------------------------------------------------ */

test("raw HTML is always literal text, never an HTML token", () => {
  const src =
    '<script>alert("x")</script> <img src=x onerror=alert(1)> <b>bold</b> <div onclick="evil">';
  const b = blocks(src);
  assert.equal(collectTypes(b).includes("html"), false);
  assert.equal(plainText(parseMarkdown(src)), src);
  const inline = onlyParagraph("hi <script>alert(1)</script>");
  assert.deepEqual(inline[0], { type: "text", value: "hi <script>alert(1)</script>" });
});

test("HTML in link labels and titles is plain text", () => {
  const nodes = onlyParagraph('[<img src=x onerror=alert(1)>](https://example.com "a<b>")');
  assert.equal(nodes.length, 1);
  const link = nodes[0] as Extract<MarkdownInline, { type: "link" }>;
  assert.equal(link.type, "link");
  assert.equal(link.href, "https://example.com/");
  assert.equal(link.title, "a<b>");
  assert.deepEqual(link.children, [{ type: "text", value: "<img src=x onerror=alert(1)>" }]);
});

test("javascript: and other unsafe link schemes are rejected", () => {
  for (const raw of [
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    " javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "java\nscript:alert(1)",
    "java&#x73;cript:alert(1)",
    "//evil.example/path",
    "file:///etc/passwd",
    "ftp://example.com/x",
    "",
  ]) {
    assert.equal(sanitizeUrl(raw), null, `expected rejection: ${raw}`);
  }
  const nodes = onlyParagraph("[click **me**](javascript:alert(1))");
  assert.equal(nodes.some((n) => n.type === "link"), false);
  assert.deepEqual(nodes, [
    { type: "text", value: "click " },
    { type: "strong", children: [{ type: "text", value: "me" }] },
  ]);
  const autolink = onlyParagraph("<javascript:alert(1)>");
  assert.equal(autolink.some((n) => n.type === "link"), false);
  assert.deepEqual(autolink, [{ type: "text", value: "<javascript:alert(1)>" }]);
});

test("only http, https and mailto links are allowed", () => {
  assert.equal(sanitizeUrl("https://example.com/a?b=1#c"), "https://example.com/a?b=1#c");
  assert.equal(sanitizeUrl("http://example.com"), "http://example.com/");
  assert.equal(sanitizeUrl("mailto:team@example.com"), "mailto:team@example.com");
  assert.equal(sanitizeUrl("javascript:void(0)"), null);
  assert.equal(sanitizeUrl("https://exa mple.com"), null);
  assert.equal(sanitizeUrl("data:image/png;base64,AAA"), null);

  const nodes = onlyParagraph("[site](https://example.com) [mail](mailto:a@b.co)");
  const links = nodes.filter((n) => n.type === "link") as Array<Extract<MarkdownInline, { type: "link" }>>;
  assert.equal(links.length, 2);
  assert.equal(links[0]!.href, "https://example.com/");
  assert.equal(links[1]!.href, "mailto:a@b.co");
});

test("autolinks and bare URLs linkify safely with trailing punctuation trimmed", () => {
  const nodes = onlyParagraph(
    "see https://example.com/docs/guide_(v2), and (http://a.example/x). Also <team@example.com>",
  );
  const links = nodes.filter((n) => n.type === "link") as Array<Extract<MarkdownInline, { type: "link" }>>;
  assert.deepEqual(
    links.map((l) => l.href),
    [
      "https://example.com/docs/guide_(v2)",
      "http://a.example/x",
      "mailto:team@example.com",
    ],
  );
  assert.equal((links[0]!.children[0] as Extract<MarkdownInline, { type: "text" }>).value, "https://example.com/docs/guide_(v2)");
  assert.ok(
    nodes.some((n) => n.type === "text" && n.value.includes(",")),
    "trailing comma stays text",
  );
});

/* ------------------------------------------------------------------ */
/* Mentions, channels, emoji                                           */
/* ------------------------------------------------------------------ */

test("@mentions and #channels become typed tokens with boundaries", () => {
  const nodes = onlyParagraph("Hi @maya, ping #design-review and @sara_lee!");
  assert.deepEqual(
    nodes.filter((n) => n.type === "mention" || n.type === "channel"),
    [
      { type: "mention", name: "maya" },
      { type: "channel", name: "design-review" },
      { type: "mention", name: "sara_lee" },
    ],
  );
  const none = onlyParagraph("email foo@bar.com, color #ff00aa, issue #ff and C#");
  assert.equal(none.some((n) => n.type === "mention" || n.type === "channel"), false);
});

test("emoji shortcodes: Unicode resolves, unknown stays literal, custom emoji tokenizes", () => {
  const nodes = onlyParagraph("ship :rocket: :+1: :not_a_real_emoji: :shipit:");
  assert.deepEqual(nodes, [
    { type: "text", value: "ship " },
    { type: "emoji", shortcode: "rocket", unicode: "🚀" },
    { type: "text", value: " " },
    { type: "emoji", shortcode: "+1", unicode: "👍" },
    { type: "text", value: " :not_a_real_emoji: " },
    { type: "custom_emoji", shortcode: "shipit", name: "Ship It", glyph: "🚢", tone: "accent" },
  ]);
  assert.equal(plainText(parseMarkdown(":rocket: :not_a_real_emoji:")), "🚀 :not_a_real_emoji:");
});

test("custom emoji can be extended with extra definitions and reject unsafe URLs", () => {
  const nodes = onlyParagraph(":party: :bad:", {
    customEmoji: [
      { shortcode: "party", name: "Party", url: "https://cdn.example/party.png" },
      { shortcode: "bad", name: "Bad", url: "javascript:alert(1)", glyph: "x" },
    ],
  });
  const custom = nodes.find((n) => n.type === "custom_emoji" && n.shortcode === "party") as Extract<
    MarkdownInline,
    { type: "custom_emoji" }
  >;
  assert.equal(custom.url, "https://cdn.example/party.png");
  const bad = nodes.find((n) => n.type === "custom_emoji" && n.shortcode === "bad") as Extract<
    MarkdownInline,
    { type: "custom_emoji" }
  >;
  assert.equal(bad.url, undefined);
  assert.equal(bad.glyph, "x");
});

test("emoji catalog/search/skin tone helpers", () => {
  assert.ok(EMOJI_CATALOG.length > 100);
  assert.equal(searchEmoji("rocket")[0]!.char, "🚀");
  assert.equal(searchEmoji("thumbsup")[0]!.char, "👍");
  assert.equal(searchEmoji(":fire:")[0]!.char, "🔥");
  assert.equal(searchEmoji("party parrot").length, 0);
  assert.equal(searchEmoji("party").some((e) => e.char === "🥳"), true);
  assert.equal(searchCustomEmoji("ship")[0]!.shortcode, "shipit");
  assert.equal(DEFAULT_CUSTOM_EMOJIS.length > 0, true);
  assert.equal(applySkinTone("👍", "dark"), "👍🏿");
  assert.equal(applySkinTone("👍", "default"), "👍");
  assert.equal(applySkinToneToShortcode("thumbsup", "medium"), "👍🏽");
  assert.equal(applySkinToneToShortcode("rocket", "dark"), "🚀");
  assert.equal(applySkinToneToShortcode("nope", "dark"), null);
  assert.equal(searchEmoji("thumbs").every((e) => /thumb/.test(e.name + e.shortcodes.join(" "))), true);
});

/* ------------------------------------------------------------------ */
/* Blocks                                                              */
/* ------------------------------------------------------------------ */

test("headings, thematic breaks and paragraphs", () => {
  const doc = blocks("# Title\n\n### Sub **bold**\n\n---\n\nbody");
  assert.equal(doc[0]!.type, "heading");
  assert.equal((doc[0] as Extract<MarkdownBlock, { type: "heading" }>).level, 1);
  assert.equal((doc[1] as Extract<MarkdownBlock, { type: "heading" }>).level, 3);
  assert.equal(doc[2]!.type, "thematic_break");
  assert.equal(doc[3]!.type, "paragraph");
  assert.deepEqual(blocks("#hashtag"), [
    { type: "paragraph", children: [{ type: "channel", name: "hashtag" }] },
  ]);
  assert.deepEqual(blocks("## Two"), [
    { type: "heading", level: 2, children: [{ type: "text", value: "Two" }] },
  ]);
});

test("fenced code blocks capture language and preserve content", () => {
  const doc = blocks("```ts\nconst x = 1;\n\nconsole.log(x);\n```\n\n~~~\nplain\n~~~");
  assert.deepEqual(doc[0], {
    type: "code_block",
    language: "ts",
    code: "const x = 1;\n\nconsole.log(x);",
  });
  assert.deepEqual(doc[1], { type: "code_block", code: "plain" });
  // Unclosed fence runs to the end of the document.
  assert.deepEqual(blocks("```js\nlet a = 1;"), [
    { type: "code_block", language: "js", code: "let a = 1;" },
  ]);
  // Markdown inside code blocks is not parsed.
  assert.deepEqual(blocks("```\n**not bold** <script>\n```"), [
    { type: "code_block", code: "**not bold** <script>" },
  ]);
});

test("blockquotes parse nested markdown", () => {
  const doc = blocks("> quoted **bold**\n> second\n>\n> > nested");
  assert.equal(doc.length, 1);
  const quote = doc[0] as Extract<MarkdownBlock, { type: "blockquote" }>;
  assert.equal(quote.type, "blockquote");
  assert.equal(quote.children.length, 2);
  assert.equal(quote.children[0]!.type, "paragraph");
  assert.equal(quote.children[1]!.type, "blockquote");
});

test("unordered, ordered and nested lists", () => {
  const doc = blocks("- one\n- two\n  - nested a\n  - nested b\n- three");
  const list = doc[0] as Extract<MarkdownBlock, { type: "list" }>;
  assert.equal(list.ordered, false);
  assert.equal(list.items.length, 3);
  assert.deepEqual(list.items[0]!.children, [{ type: "text", value: "one" }]);
  assert.ok(list.items[1]!.sublist);
  assert.equal(list.items[1]!.sublist!.items.length, 2);

  const ordered = blocks("3. third\n4. fourth")[0] as Extract<MarkdownBlock, { type: "list" }>;
  assert.equal(ordered.ordered, true);
  assert.equal(ordered.start, 3);
  assert.deepEqual(
    ordered.items.map((it: MarkdownListItem) => plainText({ type: "doc", children: [{ type: "paragraph", children: it.children }] })),
    ["third", "fourth"],
  );

  const mixed = blocks("1. first\n   - child\n2. second\n\n- other");
  assert.equal(mixed.length, 2);
  assert.equal(mixed[0]!.type, "list");
  assert.equal((mixed[0] as Extract<MarkdownBlock, { type: "list" }>).items[0]!.sublist!.ordered, false);
  assert.equal(mixed[1]!.type, "list");
});

test("links cannot nest inside link labels and formatting survives", () => {
  const nodes = onlyParagraph("[**bold** `code`](https://example.com)");
  const link = nodes[0] as Extract<MarkdownInline, { type: "link" }>;
  assert.deepEqual(link.children, [
    { type: "strong", children: [{ type: "text", value: "bold" }] },
    { type: "text", value: " " },
    { type: "code_inline", value: "code" },
  ]);
  const inner = onlyParagraph("[outer [inner](https://inner.example)](https://outer.example)");
  assert.equal(inner.filter((n) => n.type === "link").length, 1);
});

test("toolbar formatting wraps, toggles and transforms selections", () => {
  assert.deepEqual(applyFormat("hello world", 6, 11, "bold"), {
    text: "hello **world**",
    start: 8,
    end: 13,
  });
  // Toggling unwraps an already formatted selection.
  assert.deepEqual(applyFormat("hello **world**", 8, 13, "bold"), {
    text: "hello world",
    start: 6,
    end: 11,
  });
  // Placeholder selection when caret has no selection.
  assert.equal(applyFormat("", 0, 0, "italic").text, "*italic text*");
  assert.equal(applyFormat("", 0, 0, "code").text, "`code`");
  assert.equal(applyFormat("x", 0, 1, "strike").text, "~~x~~");
  assert.equal(applyFormat("read docs", 5, 9, "link").text, "read [docs](https://)");
  assert.equal(applyFormat("read docs", 0, 9, "quote").text, "> read docs");
  assert.equal(applyFormat("one\ntwo", 0, 7, "bullet").text, "- one\n- two");
  assert.equal(applyFormat("one\ntwo", 0, 7, "ordered").text, "1. one\n2. two");
  assert.equal(applyFormat("a\nb", 0, 3, "bullet").text, "- a\n- b");
  assert.equal(applyFormat("line", 0, 4, "code_block").text, "```\nline\n```");
  assert.equal(insertAtSelection("hello", 5, 5, " 🚀").text, "hello 🚀");
});

test("input is clamped to a safe maximum length", () => {
  const huge = "a".repeat(30_000);
  const doc = parseMarkdown(huge);
  const text = plainText(doc);
  assert.equal(text.length, 20_000);
});
