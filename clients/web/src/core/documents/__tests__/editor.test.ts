/* Shared Markdown editor formatting helpers (Node test runner). */

import assert from "node:assert/strict";
import test from "node:test";
import {
  applyMarkdownFormat,
  formatShortcutFor,
} from "../editor.ts";

test("bold, italic and inline code wrap the selection and toggle off", () => {
  const bold = applyMarkdownFormat("hello world", 6, 11, "bold");
  assert.equal(bold.value, "hello **world**");
  assert.deepEqual([bold.selectionStart, bold.selectionEnd], [8, 13]);
  // Toggle off when selecting the inner text with markers around it.
  const unbold = applyMarkdownFormat(bold.value, 8, 13, "bold");
  assert.equal(unbold.value, "hello world");
  assert.deepEqual([unbold.selectionStart, unbold.selectionEnd], [6, 11]);

  const empty = applyMarkdownFormat("", 0, 0, "italic");
  assert.equal(empty.value, "*italic text*");
  assert.equal(empty.selectionStart, 1);
  assert.equal(empty.selectionEnd, 12);

  const code = applyMarkdownFormat("run x here", 4, 5, "inline-code");
  assert.equal(code.value, "run `x` here");
  assert.deepEqual([code.selectionStart, code.selectionEnd], [5, 6]);
});

test("link wraps the label and selects the https placeholder", () => {
  const withLabel = applyMarkdownFormat("see docs now", 4, 8, "link");
  assert.equal(withLabel.value, "see [docs](https://) now");
  assert.equal(
    withLabel.value.slice(withLabel.selectionStart, withLabel.selectionEnd),
    "https://",
  );
  const empty = applyMarkdownFormat("", 0, 0, "link");
  assert.equal(empty.value, "[link text](https://)");
  assert.equal(
    empty.value.slice(empty.selectionStart, empty.selectionEnd),
    "https://",
  );
  // Existing http/unsafe links are not auto-rewritten, the draft stays literal.
  const unsafe = applyMarkdownFormat("click", 0, 5, "link");
  assert.ok(unsafe.value.endsWith("(https://)"));
});

test("block prefixes toggle line-by-line across a multi-line selection", () => {
  const source = "one\ntwo";
  const bullets = applyMarkdownFormat(source, 0, source.length, "bullet-list");
  assert.equal(bullets.value, "- one\n- two");
  const unb = applyMarkdownFormat(bullets.value, 0, bullets.value.length, "bullet-list");
  assert.equal(unb.value, "one\ntwo");

  // Only lines touched by the selection receive a prefix.
  const numbered = applyMarkdownFormat("alpha\nbeta\ngamma", 3, 8, "numbered-list");
  assert.equal(numbered.value, "1. alpha\n2. beta\ngamma");
  const fullNumbered = applyMarkdownFormat("alpha\nbeta\ngamma", 0, 16, "numbered-list");
  assert.equal(fullNumbered.value, "1. alpha\n2. beta\n3. gamma");
  const unnumbered = applyMarkdownFormat(
    fullNumbered.value,
    0,
    fullNumbered.value.length,
    "numbered-list",
  );
  assert.equal(unnumbered.value, "alpha\nbeta\ngamma");

  // Only the line containing the caret is prefixed.
  const oneLineQuoted = applyMarkdownFormat("line one\nline two", 4, 4, "quote");
  assert.equal(oneLineQuoted.value, "> line one\nline two");
  const quoted = applyMarkdownFormat("line one\nline two", 0, 17, "quote");
  assert.equal(quoted.value, "> line one\n> line two");
  const unquoted = applyMarkdownFormat(quoted.value, 0, quoted.value.length, "quote");
  assert.equal(unquoted.value, "line one\nline two");
});

test("code block inserts fences on their own lines and keeps selection on code", () => {
  const source = "before after";
  const block = applyMarkdownFormat(source, 7, 12, "code-block");
  assert.equal(block.value, "before \n```\nafter\n```");
  assert.equal(
    block.value.slice(block.selectionStart, block.selectionEnd),
    "after",
  );
  // Selection is not destructive: original source string is untouched.
  assert.equal(source, "before after");
});

test("shortcut detection maps Ctrl/⌘ B I E K and ignores unrelated keys", () => {
  const base = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };
  assert.equal(formatShortcutFor({ ...base, ctrlKey: true, key: "b" }), "bold");
  assert.equal(formatShortcutFor({ ...base, metaKey: true, key: "i" }), "italic");
  assert.equal(formatShortcutFor({ ...base, ctrlKey: true, key: "e" }), "inline-code");
  assert.equal(formatShortcutFor({ ...base, metaKey: true, key: "k" }), "link");
  assert.equal(formatShortcutFor({ ...base, key: "b" }), null);
  assert.equal(formatShortcutFor({ ...base, ctrlKey: true, altKey: true, key: "b" }), null);
  assert.equal(formatShortcutFor({ ...base, ctrlKey: true, shiftKey: true, key: "b" }), null);
  assert.equal(formatShortcutFor({ ...base, ctrlKey: true, key: "s" }), null);
});
