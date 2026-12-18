import { $, component$, type QRL } from "@qwik.dev/core";
import type { SendModeId } from "~/lib/send-strategy";
import { cx } from "../../primitives";
import { Composer } from "../../Composer";

export interface ThreadComposerProps {
  placeholder: string;
  highlight?: boolean;
  sendMode?: SendModeId;
  onSend$: QRL<(text: string) => void>;
}

/** Thread reply composer — reuses the shared Markdown Composer in compact mode. */
export const ThreadComposer = component$<ThreadComposerProps>((props) => {
  const send = $((text: string) => {
    props.onSend$(text);
  });

  return (
    <div
      data-thread-composer
      class={cx(
        "shrink-0 border-t border-[var(--border-subtle)] bg-[var(--surface-1)] pb-1",
        props.highlight && "shadow-[inset_0_0_0_1px_var(--accent-border)]",
      )}
    >
      <Composer
        compact
        roomName="thread"
        placeholder={props.placeholder}
        sendMode={props.sendMode}
        onSend$={send}
      />
    </div>
  );
});
