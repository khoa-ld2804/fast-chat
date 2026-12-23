/* Inline quick-add task composer rendered at the bottom of each board column. */
import { $, component$, useSignal, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";

/** Inline quick-add composer at the bottom of each column. Enter adds and
 * keeps focus for rapid entry; Shift+Enter adds and opens the task panel. */
export const BoardComposer = component$<{
  sectionId: string;
  sectionName: string;
  disabled: boolean;
  onQuickAdd$: QRL<(sectionId: string, title: string, open: boolean) => void>;
}>((props) => {
  const value = useSignal("");
  const inputRef = useSignal<HTMLInputElement>();

  const submit = $((openPanel: boolean) => {
    const title = value.value.trim();
    if (!title) return;
    props.onQuickAdd$(props.sectionId, title, openPanel);
    value.value = "";
    inputRef.value?.focus();
  });

  if (props.disabled) {
    return (
      <div class="border-t border-[var(--border-subtle)] px-2.5 py-2 text-[11.5px] text-[var(--text-tertiary)]">
        Read-only
      </div>
    );
  }

  return (
    <div class="shrink-0 border-t border-[var(--border-subtle)] p-2">
      <div class="flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 focus-within:border-[var(--accent-border)]">
        <Icon
          name="plus"
          size={13}
          class="shrink-0 text-[var(--text-tertiary)]"
        />
        <input
          ref={inputRef}
          data-pm-quick-add
          type="text"
          value={value.value}
          aria-label={`Add task to ${props.sectionName}`}
          placeholder="Add task…"
          maxLength={200}
          onInput$={(event) =>
            (value.value = (event.target as HTMLInputElement).value)
          }
          onKeyDown$={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              submit(event.shiftKey);
            } else if (event.key === "Escape") {
              value.value = "";
              inputRef.value?.blur();
            }
          }}
          class="h-8 min-w-0 flex-1 bg-transparent text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none"
        />
      </div>
    </div>
  );
});
