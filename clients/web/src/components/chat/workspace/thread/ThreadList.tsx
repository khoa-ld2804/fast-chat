import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { IconButton, Avatar, type ChatThreadSummaryView, type ChatUser } from "../../primitives";
import { PanelShell } from "./ThreadShell";

export interface ThreadListProps {
  threads: ChatThreadSummaryView[];
  users: Record<string, ChatUser>;
  onClose$: QRL<() => void>;
  onSelectThread$: QRL<(parentId: string) => void>;
}

export const ThreadList = component$<ThreadListProps>((props) => {
  const { onClose$, onSelectThread$ } = props;
  const authorName = (id?: string) => (id ? (props.users[id]?.name ?? "Unknown member") : "Unknown member");

  return (
    <PanelShell label="Threads">
      <header
        class="flex h-[var(--header-h)] shrink-0 items-center gap-2.5 border-b border-[var(--border-subtle)] px-5 max-md:gap-2 max-md:px-4"
        style={{
          backgroundImage:
            "linear-gradient(140deg, color-mix(in oklab, var(--accent-soft) 62%, var(--surface-1)) 0%, var(--surface-1) 78%)",
        }}
      >
        <div class="min-w-0 flex-1">
          <span class="block font-mono text-[9px] font-semibold uppercase tracking-[0.18em] text-[var(--accent-text)]">
            Open conversations
          </span>
          <h2 class="m-0 mt-0.5 flex items-baseline gap-2 font-display text-[24px] font-bold leading-none tracking-[-0.035em] text-[var(--text-primary)]">
            Threads
            <span class="rounded-full border border-[var(--accent-border)] bg-[var(--surface-1)] px-1.5 py-0.5 font-mono text-[9px] font-semibold tabular-nums leading-none text-[var(--accent-text)]">
              {String(props.threads.length).padStart(2, "0")}
            </span>
          </h2>
        </div>
        <IconButton name="x" label="Close threads" class="max-md:size-10" onClick$={() => onClose$()} />
      </header>

      {props.threads.length === 0 ? (
        <div class="flex min-h-0 flex-1 flex-col items-center justify-center px-8 text-center">
          <span
            class="grid size-10 place-items-center rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
            aria-hidden="true"
          >
            <Icon name="message-square" size={18} />
          </span>
          <p class="mt-3.5 font-display text-[21px] font-semibold tracking-[-0.03em] text-[var(--text-primary)]">
            No threads yet
          </p>
          <p class="mt-1.5 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
            Start one from any message to keep a side conversation tidy.
          </p>
        </div>
      ) : (
        <div class="min-h-0 flex-1 overflow-y-auto [scrollbar-width:thin]">
          {props.threads.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick$={() => onSelectThread$(t.parentId)}
              class="group flex w-full flex-col gap-1.5 border-b border-[var(--border-subtle)] px-5 py-4 text-left transition-colors duration-150 hover:bg-[var(--surface-0)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
            >
              <span class="flex w-full items-center gap-2">
                <span class="font-mono text-[9px] font-semibold uppercase tracking-[0.16em] text-[var(--accent-text)]">
                  #{t.roomName}
                </span>
                <span class="text-[var(--text-tertiary)]">·</span>
                <span class="font-mono text-[9px] tabular-nums text-[var(--text-secondary)]">{t.lastAt}</span>
                {t.unread && <span class="size-1.5 rounded-full bg-[var(--accent)]" aria-label="Unread" />}
              </span>
              <span class="font-display text-[17.5px] font-semibold leading-snug tracking-[-0.025em] text-[var(--text-primary)]">
                {t.title}
              </span>
              <span class="line-clamp-2 text-[12px] leading-relaxed text-[var(--text-secondary)]">{t.snippet}</span>
              <span class="mt-0.5 flex items-center gap-2 text-[11px] text-[var(--text-secondary)]">
                <Avatar name={authorName(t.lastReplyAuthorId)} tone={props.users[t.lastReplyAuthorId]?.tone} size={18} />
                <span class="truncate">{authorName(t.lastReplyAuthorId)}</span>
                <span class="ml-auto shrink-0 font-mono text-[9.5px] tabular-nums text-[var(--text-secondary)]">
                  {t.count} {t.count === 1 ? "reply" : "replies"}
                </span>
                <Icon name="chevron-right" size={12} class="shrink-0 text-[var(--text-tertiary)]" />
              </span>
            </button>
          ))}
        </div>
      )}
    </PanelShell>
  );
});
