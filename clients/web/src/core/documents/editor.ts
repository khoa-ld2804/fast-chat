/* Pure Markdown textarea formatting helpers for the shared editor.
 * Acts on the current selection; returns the next value and caret/selection. */

export type MarkdownFormatAction =
  | "bold"
  | "italic"
  | "inline-code"
  | "code-block"
  | "link"
  | "quote"
  | "bullet-list"
  | "numbered-list";

export interface MarkdownFormatResult {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

function clampSelection(source: string, start: number, end: number): [number, number] {
  const length = source.length;
  const safeStart = Math.max(0, Math.min(length, Math.min(start, end)));
  const safeEnd = Math.max(0, Math.min(length, Math.max(start, end)));
  return [safeStart, safeEnd];
}

function wrap(
  source: string,
  start: number,
  end: number,
  before: string,
  after: string,
  placeholder: string,
): MarkdownFormatResult {
  const [from, to] = clampSelection(source, start, end);
  const selected = source.slice(from, to);
  // Toggle off when the selection is already wrapped.
  if (
    selected.length > 0 &&
    source.slice(from - before.length, from) === before &&
    source.slice(to, to + after.length) === after
  ) {
    const value =
      source.slice(0, from - before.length) +
      selected +
      source.slice(to + after.length);
    return {
      value,
      selectionStart: from - before.length,
      selectionEnd: from - before.length + selected.length,
    };
  }
  const inner = selected.length > 0 ? selected : placeholder;
  const value = source.slice(0, from) + before + inner + after + source.slice(to);
  const innerStart = from + before.length;
  return {
    value,
    selectionStart: innerStart,
    selectionEnd: innerStart + inner.length,
  };
}

function prefixLines(
  source: string,
  start: number,
  end: number,
  prefixFor: (lineIndex: number) => string,
  stripPrefix: RegExp,
): MarkdownFormatResult {
  const [from, to] = clampSelection(source, start, end);
  const lineStart = source.lastIndexOf("\n", Math.max(0, from - 1)) + 1;
  const nextNewline = source.indexOf("\n", to);
  const lineEnd = nextNewline < 0 ? source.length : nextNewline;
  const segment = source.slice(lineStart, lineEnd);
  const lines = segment.split("\n");
  const allPrefixed =
    lines.length > 0 && lines.every((line) => stripPrefix.test(line));
  const nextLines = lines.map((line, index) => {
    if (allPrefixed) return line.replace(stripPrefix, "");
    if (line.length === 0) return line;
    return `${prefixFor(index)}${line}`;
  });
  const nextSegment = nextLines.join("\n");
  const value =
    source.slice(0, lineStart) + nextSegment + source.slice(lineEnd);
  return {
    value,
    selectionStart: from + (nextSegment.length - segment.length),
    selectionEnd: to + (nextSegment.length - segment.length),
  };
}

/** Applies one toolbar action to the textarea source of truth. */
export function applyMarkdownFormat(
  source: string,
  selectionStart: number,
  selectionEnd: number,
  action: MarkdownFormatAction,
): MarkdownFormatResult {
  const [start, end] = clampSelection(source, selectionStart, selectionEnd);
  switch (action) {
    case "bold":
      return wrap(source, start, end, "**", "**", "bold text");
    case "italic":
      return wrap(source, start, end, "*", "*", "italic text");
    case "inline-code":
      return wrap(source, start, end, "`", "`", "code");
    case "link": {
      const selected = source.slice(start, end);
      const label = selected.length > 0 ? selected : "link text";
      const before = "[";
      const middle = "](";
      const url = "https://";
      const insertion = `${before}${label}${middle}${url})`;
      const value = source.slice(0, start) + insertion + source.slice(end);
      const urlStart = start + before.length + label.length + middle.length;
      return {
        value,
        selectionStart: urlStart,
        selectionEnd: urlStart + url.length,
      };
    }
    case "code-block": {
      const selected = source.slice(start, end);
      const inner = selected.length > 0 ? selected : "code";
      const needsLeading = start > 0 && source[start - 1] !== "\n";
      const needsTrailing = end < source.length && source[end] !== "\n";
      const lead = needsLeading ? "\n" : "";
      const trail = needsTrailing ? "\n" : "";
      const block = `\`\`\`\n${inner}\n\`\`\``;
      const value =
        source.slice(0, start) + lead + block + trail + source.slice(end);
      const innerStart = start + lead.length + 4;
      return {
        value,
        selectionStart: innerStart,
        selectionEnd: innerStart + inner.length,
      };
    }
    case "quote":
      return prefixLines(source, start, end, () => "> ", /^> ?/);
    case "bullet-list":
      return prefixLines(source, start, end, () => "- ", /^[-*+] /);
    case "numbered-list":
      return prefixLines(
        source,
        start,
        end,
        (index) => `${index + 1}. `,
        /^\d+\. /,
      );
  }
}

/** Keyboard shortcut → formatting action (Ctrl or ⌘ + key). */
export function formatShortcutFor(
  event: Pick<KeyboardEvent, "ctrlKey" | "metaKey" | "altKey" | "key" | "shiftKey">,
): MarkdownFormatAction | null {
  if ((!event.ctrlKey && !event.metaKey) || event.altKey) return null;
  const key = event.key.toLowerCase();
  if (event.shiftKey && key !== "k") return null;
  if (key === "b") return "bold";
  if (key === "i") return "italic";
  if (key === "e") return "inline-code";
  if (key === "k") return "link";
  return null;
}
