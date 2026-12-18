/* Core document + safe Markdown tests — Node's built-in test runner. */

import assert from "node:assert/strict";
import test from "node:test";
import {
  DOCUMENT_BODY_BYTES_LIMIT,
  DOCUMENT_TITLE_CODE_POINTS_LIMIT,
  DOCUMENT_UNTITLED,
  type DocumentRecord,
} from "../types.ts";
import {
  validateBaseRevision,
  validateDocumentBody,
  validateDocumentTitle,
  validateDocumentUpdate,
} from "../validation.ts";
import {
  classifyLink,
  markdownToPlainText,
  parseMarkdown,
  parseMarkdownInline,
  resolveShortcode,
} from "../markdown.ts";
import {
  applyDocumentSaved,
  applyExternalDocument,
  beginDocumentSave,
  cancelDocumentEdit,
  createDocState,
  documentDisplayTitle,
  editDocumentBody,
  editDocumentTitle,
  enterDocumentEdit,
  failDocumentSave,
  reloadLatestDocument,
  setDocumentMode,
} from "../state.ts";
import { documentStatusMessage, selectDocumentView } from "../selectors.ts";

const record = (overrides: Partial<DocumentRecord> = {}): DocumentRecord => ({
  roomId: "launch-brief",
  title: "Q4 launch brief",
  bodyMarkdown: "# Hello",
  revision: 3,
  updatedBy: "Maya Chen",
  updatedAt: "2026-12-18T09:30:00.000Z",
  updatedAtLabel: "12m ago",
  ...overrides,
});

test("document title allows empty but rejects controls, newlines and >160 code points", () => {
  assert.equal(validateDocumentTitle(""), null);
  assert.equal(validateDocumentTitle("  keep spaces  "), null);
  assert.equal(
    validateDocumentTitle("😀".repeat(DOCUMENT_TITLE_CODE_POINTS_LIMIT)),
    null,
  );
  const tooLong = validateDocumentTitle(
    "a".repeat(DOCUMENT_TITLE_CODE_POINTS_LIMIT + 1),
  );
  assert.equal(tooLong?.code, "invalid_argument");
  assert.equal(tooLong?.reason, "document_title_too_long");
  assert.equal(tooLong?.limit, DOCUMENT_TITLE_CODE_POINTS_LIMIT);
  assert.equal(validateDocumentTitle("line\nbreak")?.reason, "document_title_invalid");
  assert.equal(validateDocumentTitle("bad\u0000")?.reason, "document_title_invalid");
  assert.equal(documentDisplayTitle({ title: "" }), DOCUMENT_UNTITLED);
});

test("document body allows empty, tabs and newlines; limits by UTF-8 bytes", () => {
  assert.equal(validateDocumentBody(""), null);
  assert.equal(validateDocumentBody("a".repeat(DOCUMENT_BODY_BYTES_LIMIT)), null);
  assert.equal(
    validateDocumentBody("😀".repeat(DOCUMENT_BODY_BYTES_LIMIT / 4 + 1))?.reason,
    "document_body_too_long",
  );
  assert.equal(validateDocumentBody("tab\tline\nbreak"), null);
  assert.equal(validateDocumentBody("carriage\rreturn")?.reason, "document_body_invalid");
  assert.equal(validateDocumentBody("esc\u001bape")?.reason, "document_body_invalid");
  assert.equal(validateBaseRevision(3, 3), null);
  const conflict = validateBaseRevision(4, 3);
  assert.equal(conflict?.reason, "conflict");
  assert.equal(conflict?.currentRevision, 4);
  assert.equal(conflict?.code, "failed_precondition");
  assert.equal(validateBaseRevision(1, 0)?.reason, "invalid_revision");
  assert.equal(
    validateDocumentUpdate({ roomId: "r", baseRevision: 1, title: "ok", bodyMarkdown: "" }),
    null,
  );
});

test("safe Markdown parser handles block syntax into tokens", () => {
  const blocks = parseMarkdown(
    [
      "# Heading one",
      "",
      "Intro paragraph",
      "with a soft break",
      "",
      "> quoted **text**",
      "> second line",
      "",
      "- one",
      "- two",
      "  - nested",
      "",
      "1. first",
      "2. second",
      "",
      "```ts",
      "const x = 1;",
      "```",
      "",
      "---",
    ].join("\n"),
  );
  assert.deepEqual(blocks.map((block) => block.type), [
    "heading",
    "paragraph",
    "blockquote",
    "list",
    "list",
    "code",
    "thematic-break",
  ]);
  const heading = blocks[0];
  assert.equal(heading.type, "heading");
  if (heading.type === "heading") {
    assert.equal(heading.level, 1);
    assert.equal(markdownToPlainText("# " + "Heading one"), "Heading one");
  }
  const paragraph = blocks[1];
  assert.equal(paragraph.type, "paragraph");
  if (paragraph.type === "paragraph") {
    assert.ok(paragraph.inlines.some((token) => token.type === "break"));
  }
  const quote = blocks[2];
  assert.equal(quote.type, "blockquote");
  if (quote.type === "blockquote") {
    assert.equal(quote.blocks[0]?.type, "paragraph");
  }
  const bullet = blocks[3];
  assert.equal(bullet.type, "list");
  if (bullet.type === "list") {
    assert.equal(bullet.ordered, false);
    assert.equal(bullet.items.length, 2);
    // Second item contains a nested list (one nesting level).
    assert.ok(bullet.items[1]?.some((item) => item.type === "list"));
  }
  const ordered = blocks[4];
  assert.equal(ordered.type, "list");
  if (ordered.type === "list") {
    assert.equal(ordered.ordered, true);
    assert.equal(ordered.start, 1);
  }
  const code = blocks[5];
  assert.equal(code.type, "code");
  if (code.type === "code") {
    assert.equal(code.lang, "ts");
    assert.equal(code.code, "const x = 1;");
  }
});

test("inline Markdown tokens: emphasis, strike, code, breaks, mentions, emoji", () => {
  const tokens = parseMarkdownInline(
    "**bold** *em* ~~gone~~ `code` @maya #design :heart: :unknown:",
  );
  const types = tokens.map((token) => token.type);
  assert.deepEqual(types, [
    "strong",
    "text",
    "em",
    "text",
    "del",
    "text",
    "code",
    "text",
    "mention",
    "text",
    "channel",
    "text",
    "emoji",
    "text",
  ]);
  const emoji = tokens.find((token) => token.type === "emoji");
  assert.equal(emoji?.type, "emoji");
  if (emoji?.type === "emoji") assert.equal(emoji.text, "❤️");
  assert.equal(resolveShortcode("tada"), "🎉");
  assert.equal(resolveShortcode("nope"), null);
  // Unknown shortcode stays literal and intraword underscores/asterisks stay literal.
  assert.deepEqual(parseMarkdownInline("snake_case_name"), [
    { type: "text", text: "snake_case_name" },
  ]);
  assert.deepEqual(parseMarkdownInline(":nope:"), [{ type: "text", text: ":nope:" }]);
  // Escaped markup is literal.
  const escaped = parseMarkdownInline("\\*not italic\\*");
  assert.deepEqual(escaped, [{ type: "text", text: "*not italic*" }]);
});

test("link policy allows https, flags http, rejects unsafe schemes and credentials", () => {
  assert.deepEqual(classifyLink("https://example.com/a?b=1#c"), {
    kind: "link",
    href: "https://example.com/a?b=1#c",
    safety: "secure",
  });
  const insecure = classifyLink("http://example.com/old");
  assert.equal(insecure.kind, "link");
  if (insecure.kind === "link") {
    assert.equal(insecure.safety, "insecure");
    assert.equal(insecure.href, "http://example.com/old");
  }
  for (const blocked of [
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
    "mailto:test@example.com",
    "https://user:pass@example.com/x",
    "http://user@example.com/",
    "//evil.example/x",
    "/relative/path",
    "",
  ]) {
    assert.equal(classifyLink(blocked).kind, "blocked", blocked);
  }
  const blockedLink = parseMarkdownInline("[click](javascript:alert(1))");
  assert.equal(
    blockedLink.some((token) => token.type === "link"),
    false,
  );
  assert.equal(blockedLink.map((token) => (token.type === "text" ? token.text : "")).join(""), "[click](javascript:alert(1))");

  const goodLink = parseMarkdownInline("[docs](https://example.com/docs)");
  assert.equal(goodLink.length, 1);
  assert.equal(goodLink[0]?.type, "link");
  if (goodLink[0]?.type === "link") {
    assert.equal(goodLink[0].safety, "secure");
    assert.equal(goodLink[0].label, "docs");
  }
  const httpLink = parseMarkdownInline("see http://example.com/old now");
  const linkToken = httpLink.find((token) => token.type === "link");
  assert.equal(linkToken?.type, "link");
  if (linkToken?.type === "link") assert.equal(linkToken.safety, "insecure");
  // Autolink trailing punctuation is preserved outside the anchor.
  const trailing = parseMarkdownInline("(https://example.com/a).");
  const inner = trailing.find((token) => token.type === "link");
  assert.equal(inner?.type, "link");
  assert.equal(
    trailing.filter((token) => token.type === "text").map((token) => token.text).join(""),
    "().",
  );

  const autolink = parseMarkdownInline("<https://example.com/x>");
  assert.equal(autolink.length, 1);
  assert.equal(autolink[0]?.type, "link");
});

test("raw HTML and MDX syntax never become markup or links", () => {
  const source = [
    "<script>alert('xss')</script>",
    "",
    "<img src=x onerror=alert(1)>",
    "",
    "[bad](javascript:alert(1))",
    "",
    "import Thing from './Thing'",
    "",
    "<Component foo={1} />",
  ].join("\n");
  const blocks = parseMarkdown(source);
  const plain = markdownToPlainText(source);
  assert.ok(plain.includes("<script>alert('xss')</script>"));
  assert.ok(plain.includes("<img src=x onerror=alert(1)>"));
  assert.ok(plain.includes("import Thing from './Thing'"));
  // Only text/inline tokens, no link blocks.
  const inlineTokens = blocks.flatMap((block) =>
    block.type === "paragraph" || block.type === "heading" ? block.inlines : [],
  );
  assert.equal(inlineTokens.some((token) => token.type === "link"), false);
  assert.equal(inlineTokens.some((token) => token.type === "code"), false);
  // HTML inside Markdown links is not parsed into elements, stays link label text.
  const label = markdownToPlainText("[<b>x</b>](https://example.com)");
  assert.equal(label, "<b>x</b>");
});

test("editing, cancel, save states and conflict recovery preserve drafts", () => {
  const initial = createDocState("launch-brief", record());
  assert.equal(initial.revision, 3);
  assert.equal(initial.mode, "read");
  assert.equal(initial.dirty, false);

  let state = enterDocumentEdit(initial);
  assert.equal(state.mode, "edit");
  assert.equal(state.draftTitle, "Q4 launch brief");
  state = editDocumentTitle(state, "Q4 launch brief v2");
  state = editDocumentBody(state, "# Updated\n\nBody");
  assert.equal(state.dirty, true);
  assert.equal(state.title, "Q4 launch brief");
  assert.equal(state.bodyMarkdown, "# Hello");
  const view = selectDocumentView(state);
  assert.equal(view.dirty, true);
  assert.equal(view.draftDisplayTitle, "Q4 launch brief v2");
  assert.equal(documentStatusMessage(state), "Unsaved changes");

  // Preview keeps draft; back to edit keeps selection snapshot.
  const preview = setDocumentMode(state, "preview");
  assert.equal(preview.mode, "preview");
  assert.equal(preview.draftBodyMarkdown, "# Updated\n\nBody");
  assert.equal(setDocumentMode(preview, "read").mode, "preview");

  // Cancel discards draft and returns to read.
  const cancelled = cancelDocumentEdit(state);
  assert.equal(cancelled.mode, "read");
  assert.equal(cancelled.draftTitle, "Q4 launch brief");
  assert.equal(cancelled.dirty, false);

  // Save validates hard limits and keeps the draft.
  state = editDocumentTitle(state, "a".repeat(DOCUMENT_TITLE_CODE_POINTS_LIMIT + 1));
  const invalid = beginDocumentSave(state);
  assert.equal(invalid.input, null);
  assert.equal(invalid.state.error?.reason, "document_title_too_long");
  assert.equal(invalid.state.draftTitle.length, DOCUMENT_TITLE_CODE_POINTS_LIMIT + 1);
  const tooBigBody = editDocumentBody(
    editDocumentTitle(state, "ok"),
    "a".repeat(DOCUMENT_BODY_BYTES_LIMIT + 1),
  );
  assert.equal(beginDocumentSave(tooBigBody).state.error?.reason, "document_body_too_long");

  // Valid save starts pending with base revision, then ack increments revision.
  state = editDocumentTitle(editDocumentBody(cancelDocumentEdit(initial), "new body"), "New title");
  state = enterDocumentEdit(state);
  state = editDocumentTitle(editDocumentBody(state, "new body"), "New title");
  const begun = beginDocumentSave(state);
  assert.ok(begun.input);
  assert.equal(begun.input.baseRevision, 3);
  assert.equal(begun.input.roomId, "launch-brief");
  assert.equal(begun.state.saving, true);
  assert.equal(begun.state.status, "pending");
  assert.equal(documentStatusMessage(begun.state), "Saving…");
  const saved = applyDocumentSaved(
    begun.state,
    record({ title: "New title", bodyMarkdown: "new body", revision: 4, updatedBy: "Alex Kim" }),
  );
  assert.equal(saved.revision, 4);
  assert.equal(saved.saving, false);
  assert.equal(saved.status, "saved");
  assert.equal(saved.dirty, false);
  assert.equal(saved.updatedBy, "Alex Kim");
  assert.equal(documentStatusMessage(saved), "Saved");

  // A newer draft edited while save is in flight survives the ack and stays dirty.
  const editAgain = editDocumentBody(enterDocumentEdit(saved), "edited while saving");
  const inFlight = beginDocumentSave(editAgain);
  assert.ok(inFlight.input);
  const laterEdit = editDocumentBody(inFlight.state, "edited while saving more");
  const acked = applyDocumentSaved(
    laterEdit,
    record({ title: "New title", bodyMarkdown: "edited while saving", revision: 5 }),
  );
  assert.equal(acked.revision, 5);
  assert.equal(acked.bodyMarkdown, "edited while saving");
  assert.equal(acked.draftBodyMarkdown, "edited while saving more");
  assert.equal(acked.dirty, true);

  // Conflict keeps draft and revision base; reload latest discards after confirm.
  const conflictedBase = beginDocumentSave(editAgain);
  const conflict = failDocumentSave(conflictedBase.state, {
    code: "failed_precondition",
    reason: "conflict",
    field: "base_revision",
    currentRevision: 9,
    retryable: false,
  });
  assert.equal(conflict.status, "conflict");
  assert.equal(conflict.dirty, true);
  assert.equal(conflict.draftBodyMarkdown, "edited while saving");
  assert.equal(conflict.revision, 4);
  assert.equal(selectDocumentView(conflict).canSave, false);
  assert.match(documentStatusMessage(conflict), /revision 9/);
  const reloaded = reloadLatestDocument(
    conflict,
    record({ title: "Server title", bodyMarkdown: "server body", revision: 9 }),
  );
  assert.equal(reloaded.revision, 9);
  assert.equal(reloaded.draftTitle, "Server title");
  assert.equal(reloaded.draftBodyMarkdown, "server body");
  assert.equal(reloaded.dirty, false);
  assert.equal(reloaded.mode, "edit");
  assert.equal(reloaded.error, null);
  // Retrying after reload uses the new base revision.
  const next = beginDocumentSave(editDocumentBody(reloaded, "next"));
  assert.equal(next.input?.baseRevision, 9);

  // External update applies only when clean and newer.
  const stale = applyExternalDocument(
    editDocumentBody(enterDocumentEdit(initial), "local draft"),
    record({ revision: 5, bodyMarkdown: "from other" }),
  );
  assert.equal(stale.draftBodyMarkdown, "local draft");
  assert.equal(stale.dirty, true);
  const clean = applyExternalDocument(
    initial,
    record({ revision: 5, title: "Live", bodyMarkdown: "live", updatedBy: "Maya Chen" }),
  );
  assert.equal(clean.revision, 5);
  assert.equal(clean.bodyMarkdown, "live");
  const older = applyExternalDocument(
    clean,
    record({ revision: 4, bodyMarkdown: "old" }),
  );
  assert.equal(older, clean);
});

test("read-only documents cannot enter edit or save", () => {
  const state = createDocState("launch-brief", record(), { canEdit: false });
  const attempted = enterDocumentEdit(state);
  assert.equal(attempted.mode, "read");
  assert.equal(attempted.error?.code, "permission_denied");
  const save = beginDocumentSave({
    ...state,
    mode: "edit",
    draftBodyMarkdown: "changed",
    dirty: true,
  });
  assert.equal(save.input, null);
  assert.equal(save.state.error?.reason, "not_allowed");
});
