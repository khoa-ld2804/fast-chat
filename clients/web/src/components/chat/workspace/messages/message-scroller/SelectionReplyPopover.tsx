/* Floating "Reply to selection" action positioned from a text selection. */
import { $, component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx, focusRing } from "~/components/ui/cx";
import type { SelectionReply } from "./selectionReply";

export interface SelectionReplyPopoverProps {
  selection: SelectionReply;
  onReply$?: QRL<(messageId: string, quote?: string) => void>;
  onDismiss$: QRL<() => void>;
}

export const SelectionReplyPopover = component$<SelectionReplyPopoverProps>(
  (props) => {
    const replyToSelection = $(() => {
      const { messageId, quote } = props.selection;
      props.onDismiss$();
      window.getSelection()?.removeAllRanges();
      props.onReply$?.(messageId, quote);
    });
    const preventPointerDown = $((event: PointerEvent) => {
      // eslint-disable-next-line qwik/no-async-prevent-default
      event.preventDefault();
    });
    return (
      <div
        class="fixed z-50"
        style={{
          top: `${props.selection.top}px`,
          left: `${props.selection.left}px`,
          maxWidth: "calc(100vw - 16px)",
        }}
      >
        <button
          type="button"
          data-selection-reply
          aria-label="Reply to selection"
          title="Reply to selection"
          onPointerDown$={preventPointerDown}
          onClick$={replyToSelection}
          class={cx(
            "ui-pop-in inline-flex h-8 max-w-full items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--surface-1)] px-3 text-[11.5px] font-semibold text-[var(--text-primary)] shadow-[var(--shadow-2)] transition-colors duration-150 hover:bg-[var(--surface-2)]",
            focusRing,
          )}
        >
          <Icon name="reply" size={13} class="shrink-0 text-[var(--accent-text)]" />
          <span class="truncate">Reply to selection</span>
        </button>
      </div>
    );
  },
);
