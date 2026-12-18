import {
  $,
  component$,
  useSignal,
  type QRL,
  type Signal,
} from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { RichContent } from "~/components/chat/RichContent";
import { createSendStrategy, type SendModeId } from "~/lib/send-strategy";
import {
  TOOLBAR_ACTIONS,
  applyFormat,
  type CustomEmojiDef,
  type FormatAction,
} from "~/core/markdown";
import { cx, focusRing } from "~/components/ui/cx";

export interface MarkdownEditorProps {
  value: string;
  onInput$: QRL<(value: string, el: HTMLTextAreaElement) => void>;
  placeholder?: string;
  ariaLabel?: string;
  maxLength?: number;
  compact?: boolean;
  sendMode?: SendModeId;
  /** Return true when the Enter shortcut was handled (message sent). */
  onSubmit$?: QRL<() => boolean | void>;
  onEscape$?: QRL<() => void>;
  customEmojis?: readonly CustomEmojiDef[];
  class?: string;
  /** Optional external ref signal so parents can focus/insert at selection. */
  textareaRef?: Signal<HTMLTextAreaElement | undefined>;
}

const toolButton = cx(
  "inline-flex size-7 max-md:size-8 shrink-0 items-center justify-center rounded-[6px] text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40",
  focusRing,
);

/** Shared Markdown source editor: textarea + compact formatting toolbar + live preview. */
export const MarkdownEditor = component$<MarkdownEditorProps>((props) => {
  const localRef = useSignal<HTMLTextAreaElement>();
  const inputRef = props.textareaRef ?? localRef;
  const preview = useSignal(false);

  const emit = $((next: string, el: HTMLTextAreaElement) => {
    props.onInput$(next, el);
  });

  const apply = $((action: FormatAction) => {
    const el = inputRef.value;
    if (!el || preview.value) return;
    const result = applyFormat(el.value, el.selectionStart, el.selectionEnd, action);
    el.value = result.text;
    emit(result.text, el);
    el.focus();
    el.setSelectionRange(result.start, result.end);
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  });

  const togglePreview = $(() => {
    preview.value = !preview.value;
    if (!preview.value) {
      requestAnimationFrame(() => inputRef.value?.focus());
    }
  });

  const handleKeyDown = $((e: KeyboardEvent) => {
    const el = inputRef.value;
    if (!el) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && !e.altKey && !e.shiftKey) {
      const key = e.key.toLowerCase();
      const action: FormatAction | null =
        key === "b" ? "bold" : key === "i" ? "italic" : key === "e" ? "code" : key === "k" ? "link" : null;
      if (action && !preview.value) {
        e.preventDefault();
        apply(action);
        return;
      }
    }
    if (e.key === "Escape" && props.onEscape$) {
      props.onEscape$();
      return;
    }
    if (
      !preview.value &&
      props.onSubmit$ &&
      createSendStrategy(props.sendMode ?? "enter").shouldSend({
        key: e.key,
        shiftKey: e.shiftKey,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
        isComposing: e.isComposing,
      })
    ) {
      e.preventDefault();
      props.onSubmit$();
    }
  });

  return (
    <div class={cx("min-w-0", props.class)}>
      <div class="flex items-center gap-0.5 overflow-x-auto px-1.5 pt-1.5">
        <div role="toolbar" aria-label="Markdown formatting" class="flex items-center gap-0.5">
          {TOOLBAR_ACTIONS.map((action) => (
            <button
              key={action.id}
              type="button"
              title={action.title}
              aria-label={action.title.split(" (")[0]}
              aria-pressed={false}
              disabled={preview.value}
              onClick$={() => apply(action.id)}
              class={cx(
                toolButton,
                (action.id === "bold" || action.id === "italic") && "font-semibold",
                action.id === "code" && "font-mono",
                action.id === "strike" && "line-through",
                (action.id === "code_block" || action.id === "ordered") && "font-mono text-[11px]",
                (action.id === "link" || action.id === "quote" || action.id === "bullet") && "px-1.5 text-[10.5px] font-medium",
                action.id === "bullet" && "w-auto",
                action.id === "link" && "w-auto",
                action.id === "quote" && "w-auto",
              )}
            >
              {action.id === "bullet" ? "• List" : action.id === "quote" ? "Quote" : action.id === "link" ? "Link" : action.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-pressed={preview.value}
          aria-label={preview.value ? "Edit Markdown source" : "Preview Markdown"}
          title={preview.value ? "Back to editor" : "Preview Markdown"}
          onClick$={togglePreview}
          class={cx(
            "ml-auto inline-flex h-7 max-md:h-8 shrink-0 items-center gap-1 rounded-[6px] px-2 text-[11px] font-medium transition-colors duration-150",
            focusRing,
            preview.value
              ? "bg-[var(--accent-soft)] text-[var(--accent-text)]"
              : "text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
          )}
        >
          <Icon name={preview.value ? "edit" : "file-text"} size={12} />
          <span>{preview.value ? "Edit" : "Preview"}</span>
        </button>
      </div>

      {preview.value ? (
        <div
          data-markdown-preview
          aria-label="Markdown preview"
          role="region"
          class={cx(
            "mt-1 min-h-[62px] max-h-[220px] overflow-y-auto overflow-x-hidden px-3.5 pb-1.5 pt-1 text-[13.5px] leading-[1.55] text-[var(--text-primary)]",
            !props.value.trim() && "text-[var(--text-tertiary)]",
          )}
        >
          {props.value.trim() ? (
            <RichContent text={props.value} options={{ customEmoji: props.customEmojis ? [...props.customEmojis] : undefined }} />
          ) : (
            <span class="text-[12.5px]">Nothing to preview yet.</span>
          )}
        </div>
      ) : (
        <textarea
          ref={inputRef}
          value={props.value}
          rows={1}
          maxLength={props.maxLength}
          placeholder={props.placeholder}
          aria-label={props.ariaLabel ?? props.placeholder ?? "Message"}
          onInput$={(_, el) => {
            el.style.height = "auto";
            el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
            emit(el.value, el);
          }}
          onKeyDown$={(e) => handleKeyDown(e)}
          class="block max-h-[168px] min-h-[38px] w-full resize-none bg-transparent px-3.5 pb-0.5 pt-2 text-[13.5px] leading-[1.55] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none"
        />
      )}
    </div>
  );
});
