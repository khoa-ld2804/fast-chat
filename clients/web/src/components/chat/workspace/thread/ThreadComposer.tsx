import { $, component$, useContext, useSignal, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { createSendStrategy, type SendModeId } from "~/lib/send-strategy";
import { cx } from "../../primitives";
import { DEFAULT_SEND_MODE, SendModeContext } from "../../Composer";

export interface ThreadComposerProps {
  placeholder: string;
  highlight?: boolean;
  sendMode?: SendModeId;
  onSend$: QRL<(text: string) => void>;
}

export const ThreadComposer = component$<ThreadComposerProps>((props) => {
  const { onSend$ } = props;
  const text = useSignal("");
  const inputRef = useSignal<HTMLTextAreaElement>();
  const contextSendMode = useContext(SendModeContext, DEFAULT_SEND_MODE);
  const sendMode = props.sendMode ?? contextSendMode.value;

  const submit = $(() => {
    const value = text.value.trim();
    if (!value) return;
    onSend$(value);
    text.value = "";
    const el = inputRef.value;
    if (el) {
      el.value = "";
      el.focus();
    }
  });

  return (
    <div class="shrink-0 border-t border-[var(--border-subtle)] bg-[var(--surface-1)] p-3.5 max-md:p-3">
      <div
        class={cx(
          "rounded-[var(--radius-lg)] border bg-[var(--surface-0)] shadow-[var(--shadow-1)] transition-colors duration-150 focus-within:border-[var(--accent-border)] focus-within:shadow-[0_0_0_3px_var(--accent-soft),var(--shadow-1)]",
          props.highlight
            ? "border-[var(--accent-border)] shadow-[0_0_0_3px_var(--accent-soft),var(--shadow-1)]"
            : "border-[var(--border-subtle)]",
        )}
      >
        <textarea
          ref={inputRef}
          rows={1}
          maxLength={2000}
          value={text.value}
          placeholder={props.placeholder}
          aria-label={props.placeholder}
          onInput$={(_, el) => {
            text.value = el.value;
            el.style.height = "auto";
            el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
          }}
          onKeyDown$={(e) => {
            if (
              createSendStrategy(sendMode).shouldSend({
                key: e.key,
                shiftKey: e.shiftKey,
                ctrlKey: e.ctrlKey,
                metaKey: e.metaKey,
                altKey: e.altKey,
                isComposing: e.isComposing,
              })
            ) {
              e.preventDefault();
              submit();
            }
          }}
          class="block max-h-[120px] min-h-[42px] w-full resize-none bg-transparent px-3.5 pb-0.5 pt-2.5 text-[13px] leading-[1.6] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none max-md:min-h-[46px] max-md:text-[16px]"
        />
        <div class="flex items-center justify-between px-2.5 pb-2">
          <span class="font-mono text-[9px] uppercase tracking-[0.12em] text-[var(--text-tertiary)]">
            {sendMode === "editor"
              ? "Ctrl/⌘+Enter sends · Enter new line"
              : "Enter sends · Shift+Enter new line"}
          </span>
          <button
            type="button"
            title="Send reply"
            aria-label="Send reply"
            disabled={text.value.trim().length === 0}
            onClick$={() => submit()}
            class={cx(
              "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-[var(--radius-md)] px-3 text-[11.5px] font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] max-md:h-10",
              text.value.trim().length > 0
                ? "bg-[var(--accent)] text-[var(--text-on-accent)] hover:bg-[var(--accent-hover)]"
                : "cursor-not-allowed bg-[var(--surface-2)] text-[var(--text-tertiary)]",
            )}
          >
            <span>Send</span>
            <Icon name="send" size={12} />
          </button>
        </div>
      </div>
    </div>
  );
});
