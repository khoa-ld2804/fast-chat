/* Pure Markdown editing toolbar transforms (selection in -> new text/selection out). */

export type FormatAction =
  | "bold"
  | "italic"
  | "strike"
  | "code"
  | "code_block"
  | "link"
  | "quote"
  | "bullet"
  | "ordered";

export interface FormatResult {
  text: string;
  /** Selection start after applying the action (in the returned text). */
  start: number;
  /** Selection end after applying the action. */
  end: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function wrap(
  text: string,
  start: number,
  end: number,
  prefix: string,
  suffix: string,
  placeholder: string,
): FormatResult {
  const selected = text.slice(start, end);
  // Remove existing wrapping when the exact selection is already wrapped.
  if (
    selected.length >= prefix.length + suffix.length &&
    selected.startsWith(prefix) &&
    selected.endsWith(suffix)
  ) {
    const inner = selected.slice(prefix.length, selected.length - suffix.length);
    return {
      text: text.slice(0, start) + inner + text.slice(end),
      start,
      end: start + inner.length,
    };
  }
  if (
    text.slice(Math.max(0, start - prefix.length), start) === prefix &&
    text.slice(end, end + suffix.length) === suffix
  ) {
    return {
      text: text.slice(0, start - prefix.length) + selected + text.slice(end + suffix.length),
      start: start - prefix.length,
      end: start - prefix.length + selected.length,
    };
  }
  const inner = selected || placeholder;
  const next = text.slice(0, start) + prefix + inner + suffix + text.slice(end);
  const innerStart = start + prefix.length;
  return {
    text: next,
    start: innerStart,
    end: innerStart + inner.length,
  };
}

function lineBounds(text: string, start: number, end: number): { from: number; to: number } {
  const from = text.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
  const nextNl = text.indexOf("\n", end);
  const to = nextNl < 0 ? text.length : nextNl;
  return { from, to };
}

function toggleLinePrefix(
  text: string,
  start: number,
  end: number,
  kind: "quote" | "bullet" | "ordered",
): FormatResult {
  const { from, to } = lineBounds(text, start, end);
  const block = text.slice(from, to);
  // Include a trailing newline when caret is at a line end with no selection.
  const lines = block.split("\n");
  const pattern =
    kind === "quote" ? /^> / : kind === "bullet" ? /^[-*+] / : /^\d+[.)] /;
  const allPrefixed = lines.every((line) => line.trim() === "" || pattern.test(line));
  const nextLines = lines.map((line, index) => {
    const stripped =
      kind === "quote"
        ? line.replace(/^> /, "")
        : kind === "bullet"
          ? line.replace(/^[-*+] /, "")
          : line.replace(/^\d+[.)] /, "");
    if (allPrefixed) return stripped;
    if (line.trim() === "" && lines.length > 1) return line;
    if (kind === "quote") return `> ${stripped}`;
    if (kind === "bullet") return `- ${stripped}`;
    return `${index + 1}. ${stripped}`;
  });
  const nextBlock = nextLines.join("\n");
  const next = text.slice(0, from) + nextBlock + text.slice(to);
  const delta = nextBlock.length - block.length;
  return {
    text: next,
    start: clamp(start + (allPrefixed ? -2 : 2), from, from + nextBlock.length),
    end: clamp(end + delta, from, from + nextBlock.length),
  };
}

function codeBlock(text: string, start: number, end: number): FormatResult {
  const { from, to } = lineBounds(text, start, end);
  const block = text.slice(from, to);
  // Unwrap an existing fenced block.
  const fenceMatch = /^```[^\n]*\n([\s\S]*?)\n```$/.exec(block);
  if (fenceMatch) {
    const inner = fenceMatch[1]!;
    const next = text.slice(0, from) + inner + text.slice(to);
    return { text: next, start: from, end: from + inner.length };
  }
  const inner = block.length > 0 ? block : "";
  const fence = "```\n" + inner + "\n```";
  const next = text.slice(0, from) + fence + text.slice(to);
  const innerStart = from + 4;
  return {
    text: next,
    start: inner ? innerStart : innerStart,
    end: innerStart + inner.length,
  };
}

function link(text: string, start: number, end: number): FormatResult {
  const selected = text.slice(start, end);
  const urlPlaceholder = "https://";
  if (selected && /^https?:\/\/\S+$/i.test(selected)) {
    const next = text.slice(0, start) + `[${selected}](${selected})` + text.slice(end);
    return { text: next, start, end: start + selected.length };
  }
  const label = selected || "link text";
  const snippet = `[${label}](${urlPlaceholder})`;
  const next = text.slice(0, start) + snippet + text.slice(end);
  const urlStart = start + label.length + 3;
  return { text: next, start: urlStart, end: urlStart + urlPlaceholder.length };
}

/** Applies a toolbar action to the Markdown source around [start, end). */
export function applyFormat(
  text: string,
  startRaw: number,
  endRaw: number,
  action: FormatAction,
): FormatResult {
  const max = text.length;
  const start = clamp(Math.min(startRaw, endRaw), 0, max);
  const end = clamp(Math.max(startRaw, endRaw), 0, max);

  switch (action) {
    case "bold":
      return wrap(text, start, end, "**", "**", "bold text");
    case "italic":
      return wrap(text, start, end, "*", "*", "italic text");
    case "strike":
      return wrap(text, start, end, "~~", "~~", "strikethrough");
    case "code": {
      const selected = text.slice(start, end);
      const fence = selected.includes("`") ? "``" : "`";
      const pad = fence === "``" ? " " : "";
      return wrap(text, start, end, fence + pad, pad + fence, "code");
    }
    case "code_block":
      return codeBlock(text, start, end);
    case "link":
      return link(text, start, end);
    case "quote":
      return toggleLinePrefix(text, start, end, "quote");
    case "bullet":
      return toggleLinePrefix(text, start, end, "bullet");
    case "ordered":
      return toggleLinePrefix(text, start, end, "ordered");
  }
}

/** Inserts text at a selection, replacing it; returns updated selection after insert. */
export function insertAtSelection(
  text: string,
  start: number,
  end: number,
  insert: string,
): FormatResult {
  const s = clamp(Math.min(start, end), 0, text.length);
  const e = clamp(Math.max(start, end), 0, text.length);
  return {
    text: text.slice(0, s) + insert + text.slice(e),
    start: s + insert.length,
    end: s + insert.length,
  };
}

export interface ToolbarAction {
  id: FormatAction;
  label: string;
  title: string;
}

export const TOOLBAR_ACTIONS: readonly ToolbarAction[] = [
  { id: "bold", label: "B", title: "Bold (Ctrl/⌘ B)" },
  { id: "italic", label: "I", title: "Italic (Ctrl/⌘ I)" },
  { id: "strike", label: "S", title: "Strikethrough" },
  { id: "code", label: "`", title: "Inline code (Ctrl/⌘ E)" },
  { id: "code_block", label: "{ }", title: "Code block" },
  { id: "link", label: "Link", title: "Link (Ctrl/⌘ K)" },
  { id: "quote", label: "Quote", title: "Quote" },
  { id: "bullet", label: "List", title: "Bulleted list" },
  { id: "ordered", label: "1.", title: "Numbered list" },
];
