import { $, component$, useSignal, type JSXChildren, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { useSendMode } from "~/preview-settings";
import { createSendStrategy } from "~/lib/send-strategy";
import { AttachmentCard } from "./MessageList";
import {
  Avatar,
  IconButton,
  RichText,
  Spinner,
  cx,
  type ChatMessage,
  type ChatThreadSummaryView,
  type ChatUser,
} from "./primitives";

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
}

interface ThreadComposerProps {
  placeholder: string;
  highlight?: boolean;
  onSend$: QRL<(text: string) => void>;
}

const ThreadComposer = component$<ThreadComposerProps>((props) => {
  const { onSend$ } = props;
  const text = useSignal("");
  const inputRef = useSignal<HTMLTextAreaElement>();
  const sendMode = useSendMode();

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
              createSendStrategy(sendMode.value).shouldSend({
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
            {sendMode.value === "editor"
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

const QuietReactions = ({ message }: { message: ChatMessage }) => {
  if (!message.reactions || message.reactions.length === 0) return null;
  return (
    <div class="mt-1.5 flex flex-wrap gap-1.5">
      {message.reactions.map((r) => (
        <span
          key={r.emoji}
          class={cx(
            "inline-flex h-[22px] items-center gap-1.5 rounded-full border px-2 text-[10.5px] leading-none",
            r.mine
              ? "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
              : "border-[var(--border-subtle)] text-[var(--text-secondary)]",
          )}
        >
          <span class="text-[11px] leading-none" aria-hidden="true">
            {r.emoji}
          </span>
          <span class="font-mono tabular-nums leading-none">{r.count}</span>
        </span>
      ))}
    </div>
  );
};

const PanelShell = ({ children, label }: { children: JSXChildren; label: string }) => (
  <aside
    aria-label={label}
    class="ui-overlay flex h-full w-[var(--panel-w)] shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--surface-1)] shadow-[var(--shadow-2)] max-lg:absolute max-lg:inset-0 max-lg:z-40 max-lg:w-full max-lg:border-l-0 max-lg:shadow-none max-lg:pb-[env(safe-area-inset-bottom)]"
  >
    {children}
  </aside>
);

export const ThreadPanel = component$<ThreadPanelProps>((props) => {
  const { onClose$, onShowList$, onSelectThread$, onSendReply$ } = props;
  const authorName = (id?: string) => (id ? (props.users[id]?.name ?? "Unknown member") : "Unknown member");

  if (!props.activeParentId) {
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

  const parent = props.parent;
  const parentAuthor = props.users[parent.authorId];
  const parentName = parentAuthor?.name ?? "Unknown member";

  return (
    <PanelShell label="Thread">
      <header
        class="flex h-[var(--header-h)] shrink-0 items-center gap-2 border-b border-[var(--border-subtle)] px-5 max-md:px-4"
        style={{
          backgroundImage:
            "linear-gradient(140deg, color-mix(in oklab, var(--accent-soft) 62%, var(--surface-1)) 0%, var(--surface-1) 78%)",
        }}
      >
        <div class="min-w-0 flex-1">
          <span class="block font-mono text-[9px] font-semibold uppercase tracking-[0.18em] text-[var(--accent-text)]">
            {props.roomLabel ? `In ${props.roomLabel}` : "Conversation"}
          </span>
          <h2 class="m-0 mt-0.5 flex items-baseline gap-2 font-display text-[24px] font-bold leading-none tracking-[-0.035em] text-[var(--text-primary)]">
            Thread
            <span class="rounded-full border border-[var(--accent-border)] bg-[var(--surface-1)] px-1.5 py-0.5 font-mono text-[9px] font-semibold tabular-nums leading-none text-[var(--accent-text)]">
              {String(props.replies.length).padStart(2, "0")}
            </span>
          </h2>
        </div>
        <IconButton name="list-filter" label="All threads" size={15} class="max-md:size-10" onClick$={() => onShowList$()} />
        <IconButton name="x" label="Close thread" class="max-md:size-10" onClick$={() => onClose$()} />
      </header>

      <div class="min-h-0 flex-1 overflow-y-auto [scrollbar-width:thin]">
        {/* Parent message */}
        <div
          class="border-b border-[var(--border-subtle)] px-5 pb-4 pt-5"
          style={{
            backgroundImage:
              "linear-gradient(180deg, color-mix(in oklab, var(--surface-1) 72%, var(--accent-soft)) 0%, var(--surface-1) 100%)",
          }}
        >
          <div class="flex gap-3">
            <Avatar name={parentName} tone={parentAuthor?.tone} size={30} />
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-baseline gap-x-2">
                <span class="text-[13px] font-semibold leading-[1.5] text-[var(--text-primary)]">{parentName}</span>
                <span class="font-mono text-[9.5px] tabular-nums leading-[1.5] text-[var(--text-secondary)]">
                  {parent.time}
                </span>
                {parent.edited && (
                  <span class="font-mono text-[9px] uppercase tracking-[0.08em] text-[var(--text-secondary)]">
                    Edited
                  </span>
                )}
                {parent.pinned && (
                  <span class="inline-flex items-center gap-1 font-mono text-[9px] uppercase tracking-[0.08em] text-[var(--accent-text)]">
                    <Icon name="pin" size={10} />
                    Pinned
                  </span>
                )}
              </div>
              <div class="mt-1.5 whitespace-pre-wrap break-words text-[13.5px] leading-[1.65] text-[var(--text-primary)]">
                <RichText text={parent.text} />
              </div>
              {parent.attachments && parent.attachments.length > 0 && (
                <div class="mt-2.5 flex flex-col items-start gap-2">
                  {parent.attachments.map((a) => (
                    <AttachmentCard key={a.id} attachment={a} />
                  ))}
                </div>
              )}
              <QuietReactions message={parent} />
            </div>
          </div>
        </div>

        {/* Replies */}
        <div class="px-5 pb-5 pt-4">
          <div class="flex items-center gap-3 pb-3">
            <span class="font-mono text-[9px] font-semibold uppercase tracking-[0.18em] text-[var(--text-secondary)]">
              {props.replies.length} {props.replies.length === 1 ? "reply" : "replies"}
            </span>
            <span class="h-px flex-1 bg-[var(--border-subtle)]" />
          </div>

          {props.replies.length === 0 && (
            <p class="rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] bg-[var(--surface-0)] py-4 text-center text-[12px] text-[var(--text-secondary)]">
              No replies yet. Start the thread below.
            </p>
          )}

          <div class="space-y-4">
            {props.replies.map((reply) => {
              const author = props.users[reply.authorId];
              const name = author?.name ?? "Unknown member";
              return (
                <div key={reply.id} class={cx("flex gap-2.5", reply.pending && "opacity-60")}>
                  <Avatar name={name} tone={author?.tone} size={26} />
                  <div class="min-w-0 flex-1">
                    <div class="flex flex-wrap items-baseline gap-x-2">
                      <span class="text-[12.5px] font-semibold leading-[1.5] text-[var(--text-primary)]">{name}</span>
                      <span class="font-mono text-[9.5px] tabular-nums leading-[1.5] text-[var(--text-secondary)]">
                        {reply.time}
                      </span>
                      {reply.edited && (
                        <span class="font-mono text-[9px] uppercase tracking-[0.08em] text-[var(--text-secondary)]">
                          Edited
                        </span>
                      )}
                      {reply.pending && (
                        <span class="inline-flex items-center gap-1 font-mono text-[9px] uppercase tracking-[0.08em] text-[var(--text-tertiary)]">
                          <Spinner class="size-2.5" />
                          Sending
                        </span>
                      )}
                    </div>
                    {reply.deleted ? (
                      <p class="m-0 mt-0.5 text-[12.5px] leading-[1.6] text-[var(--text-tertiary)]">
                        This message was deleted
                      </p>
                    ) : (
                      <div class="mt-0.5 whitespace-pre-wrap break-words text-[13px] leading-[1.62] text-[var(--text-primary)]">
                        <RichText text={reply.text} />
                      </div>
                    )}
                    {reply.attachments && reply.attachments.length > 0 && (
                      <div class="mt-2 flex flex-col items-start gap-2">
                        {reply.attachments.map((a) => (
                          <AttachmentCard key={a.id} attachment={a} />
                        ))}
                      </div>
                    )}
                    <QuietReactions message={reply} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <ThreadComposer
        placeholder="Reply in thread"
        highlight={props.highlightComposer}
        onSend$={onSendReply$}
      />
    </PanelShell>
  );
});
