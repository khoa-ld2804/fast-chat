/* Shared lightweight Markdown editor: plain <textarea> source of truth with
 * compact formatting toolbar (selection-aware, restores focus) and shortcuts. */

import { $, component$, useSignal, type QRL } from "@qwik.dev/core";
import { cx, focusRing } from "~/components/ui/cx";
import {
  applyMarkdownFormat,
  formatShortcutFor,
  type MarkdownFormatAction,
} from "~/core/documents/editor";

export interface MarkdownEditorProps {
  id?: string;
  value: string;
  onInput$: QRL<(value: string) => void>;
  label: string;
  placeholder?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  class?: string;
  textareaClass?: string;
  toolbarClass?: string;
}

interface ToolbarAction {
  id: MarkdownFormatAction;
  label: string;
  shortcut: string;
  glyph: string;
  glyphClass?: string;
}

const ACTIONS: readonly ToolbarAction[] = [
  { id: "bold", label: "Bold", shortcut: "Ctrl/⌘+B", glyph: "B", glyphClass: "font-bold" },
  { id: "italic", label: "Italic", shortcut: "Ctrl/⌘+I", glyph: "I", glyphClass: "italic font-serif" },
  { id: "inline-code", label: "Inline code", shortcut: "Ctrl/⌘+E", glyph: "<>", glyphClass: "font-mono text-[10px]" },
  { id: "code-block", label: "Code block", shortcut: "", glyph: "{ }", glyphClass: "font-mono text-[9.5px]" },
  { id: "link", label: "Link", shortcut: "Ctrl/⌘+K", glyph: "Link", glyphClass: "text-[10px] font-semibold" },
  { id: "quote", label: "Quote", shortcut: "", glyph: "❝", glyphClass: "text-[13px] leading-none" },
  { id: "bullet-list", label: "Bullet list", shortcut: "", glyph: "• List", glyphClass: "text-[10px] font-medium" },
  { id: "numbered-list", label: "Numbered list", shortcut: "", glyph: "1. List", glyphClass: "text-[10px] font-medium" },
];

export const MarkdownEditor = component$<MarkdownEditorProps>((props) => {
  const textareaRef = useSignal<HTMLTextAreaElement>();
  const active = useSignal<MarkdownFormatAction | null>(null);

  const format = $((action: MarkdownFormatAction) => {
    const el = textareaRef.value;
    const source = el ? el.value : props.value;
    const start = el ? el.selectionStart : source.length;
    const end = el ? el.selectionEnd : source.length;
    const result = applyMarkdownFormat(source, start, end, action);
    active.value = action;
    props.onInput$(result.value);
    if (typeof window === "undefined") return;
    window.requestAnimationFrame(() => {
      const node = textareaRef.value;
      if (!node) return;
      // Re-apply the formatted value synchronously for caret restoration even if
      // Qwik's store propagates on the next frame.
      if (node.value !== result.value) node.value = result.value;
      node.focus();
      node.setSelectionRange(result.selectionStart, result.selectionEnd);
    });
  });

  const onKeyDown$ = $((event: KeyboardEvent) => {
    const action = formatShortcutFor(event);
    if (!action) return;
    // eslint-disable-next-line qwik/no-async-prevent-default
    event.preventDefault();
    format(action);
  });

  return (
    <div class={cx("flex min-h-0 min-w-0 flex-col", props.class)}>
      <div
        role="toolbar"
        aria-label="Markdown formatting"
        aria-controls={props.id}
        class={cx(
          "flex min-w-0 flex-wrap items-center gap-1 border-b border-[var(--border-subtle)] bg-[var(--surface-2)] px-2 py-1.5 sm:px-2.5",
          props.toolbarClass,
        )}
      >
        {ACTIONS.map((action) => (
          <button
            key={action.id}
            type="button"
            aria-label={action.label}
            aria-pressed={active.value === action.id}
            title={
              action.shortcut
                ? `${action.label} (${action.shortcut})`
                : action.label
            }
            disabled={props.disabled}
            onClick$={() => format(action.id)}
            class={cx(
              "inline-flex h-11 min-w-10 items-center justify-center rounded-[var(--radius-sm)] border border-transparent px-1 leading-none transition-colors duration-150 sm:h-8 sm:min-w-8 sm:px-1.5",
              "text-[var(--text-secondary)] hover:bg-[var(--surface-3)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-50",
              active.value === action.id &&
                "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]",
              focusRing,
            )}
          >
            <span class={action.glyphClass} aria-hidden="true">
              {action.glyph}
            </span>
          </button>
        ))}
      </div>
      <textarea
        ref={textareaRef}
        id={props.id}
        value={props.value}
        aria-label={props.label}
        placeholder={props.placeholder}
        disabled={props.disabled}
        autoFocus={props.autoFocus}
        spellcheck={false}
        onInput$={(event) => {
          props.onInput$((event.target as HTMLTextAreaElement).value);
        }}
        onKeyDown$={onKeyDown$}
        class={cx(
          "min-h-0 w-full min-w-0 flex-1 resize-none bg-[var(--surface-0)] p-3.5 font-mono text-[13px] leading-[1.65] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none disabled:opacity-60 sm:p-4",
          props.textareaClass,
        )}
      />
    </div>
  );
});
