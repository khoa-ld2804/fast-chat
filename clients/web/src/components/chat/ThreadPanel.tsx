import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import type { CustomEmojiDef } from "~/core/markdown";
import { IconButton, type ChatMessage, type ChatThreadSummaryView, type ChatUser } from "./primitives";
import { ThreadList } from "./workspace/thread/ThreadList";
import { PanelShell } from "./workspace/thread/ThreadShell";
import { ThreadView } from "./workspace/thread/ThreadView";

export interface ThreadPanelProps {
  parent: ChatMessage | null;
  replies: ChatMessage[];
  threads: ChatThreadSummaryView[];
  activeParentId: string | null;
  roomLabel?: string;
  highlightComposer?: boolean;
  users: Record<string, ChatUser>;
  onClose$: QRL<() => void>;
  onShowList$: QRL<() => void>;
  onSelectThread$: QRL<(parentId: string) => void>;
  onSendReply$: QRL<(text: string) => void>;
  onMention$?: QRL<(name: string) => void>;
  onChannel$?: QRL<(name: string) => void>;
  customEmojis?: readonly CustomEmojiDef[];
}

export const ThreadPanel = component$<ThreadPanelProps>((props) => {
  const { onClose$, onShowList$ } = props;

  if (!props.activeParentId) {
    return (
      <ThreadList
        threads={props.threads}
        users={props.users}
        onClose$={onClose$}
        onSelectThread$={props.onSelectThread$}
      />
    );
  }

  if (!props.parent) {
    return (
      <PanelShell label="Thread">
        <header
          class="flex h-[var(--header-h)] shrink-0 items-center gap-2.5 border-b border-[var(--border-subtle)] px-5 max-md:gap-2 max-md:px-4"
          style={{
            backgroundImage:
              "linear-gradient(140deg, color-mix(in oklab, var(--accent-soft) 62%, var(--surface-1)) 0%, var(--surface-1) 78%)",
          }}
        >
          <h2 class="m-0 flex-1 font-display text-[24px] font-bold leading-none tracking-[-0.035em] text-[var(--text-primary)]">
            Thread
          </h2>
          <IconButton name="x" label="Close thread" class="max-md:size-10" onClick$={() => onClose$()} />
        </header>
        <div class="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-8 text-center">
          <p class="text-[12.5px] text-[var(--text-secondary)]">This thread is no longer available.</p>
          <button
            type="button"
            onClick$={() => onShowList$()}
            class="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 text-[12px] font-semibold text-[var(--text-on-accent)] transition-colors duration-150 hover:bg-[var(--accent-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] max-md:h-10 max-md:px-4"
          >
            <Icon name="list-filter" size={13} />
            All threads
          </button>
        </div>
      </PanelShell>
    );
  }

  return (
    <ThreadView
      parent={props.parent}
      replies={props.replies}
      roomLabel={props.roomLabel}
      highlightComposer={props.highlightComposer}
      users={props.users}
      onClose$={onClose$}
      onShowList$={onShowList$}
      onSendReply$={props.onSendReply$}
      onMention$={props.onMention$}
      onChannel$={props.onChannel$}
      customEmojis={props.customEmojis}
    />
  );
});
