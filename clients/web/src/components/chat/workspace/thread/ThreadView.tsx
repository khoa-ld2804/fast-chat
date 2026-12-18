import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import type { SendModeId } from "~/lib/send-strategy";
import type { CustomEmojiDef } from "~/core/markdown";
import { RichContent } from "../../RichContent";
import { AttachmentCard } from "../messages/AttachmentCard";
import {
  Avatar,
  IconButton,
  Spinner,
  cx,
  type ChatMessage,
  type ChatUser,
} from "../../primitives";
import { ThreadComposer } from "./ThreadComposer";
import { PanelShell, QuietReactions } from "./ThreadShell";

export interface ThreadViewProps {
  parent: ChatMessage;
  replies: ChatMessage[];
  roomLabel?: string;
  highlightComposer?: boolean;
  sendMode?: SendModeId;
  users: Record<string, ChatUser>;
  onClose$: QRL<() => void>;
  onShowList$: QRL<() => void>;
  onSendReply$: QRL<(text: string) => void>;
  onMention$?: QRL<(name: string) => void>;
  onChannel$?: QRL<(name: string) => void>;
  customEmojis?: readonly CustomEmojiDef[];
}

export const ThreadView = component$<ThreadViewProps>((props) => {
  const { onClose$, onShowList$, onSendReply$ } = props;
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
              <div class="mt-1.5 break-words text-[length:var(--font-size-message,13.5px)] leading-[1.65] text-[var(--text-primary)]">
                <RichContent
                  text={parent.text}
                  onMention$={props.onMention$}
                  onChannel$={props.onChannel$}
                  options={{ customEmoji: props.customEmojis ? [...props.customEmojis] : undefined }}
                />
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
                <div key={reply.id} class={cx("thread-reply flex gap-2.5", reply.pending && "opacity-60")}>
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
                      <div class="mt-0.5 break-words text-[length:calc(var(--font-size-message,13.5px)_-_0.5px)] leading-[1.62] text-[var(--text-primary)]">
                        <RichContent
                          text={reply.text}
                          onMention$={props.onMention$}
                          onChannel$={props.onChannel$}
                          options={{ customEmoji: props.customEmojis ? [...props.customEmojis] : undefined }}
                        />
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
        sendMode={props.sendMode}
        onSend$={onSendReply$}
      />
    </PanelShell>
  );
});
