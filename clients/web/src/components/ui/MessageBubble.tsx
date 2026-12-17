import { component$, type JSXChildren, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Avatar, type AvatarPresence } from "./Avatar";
import { Spinner } from "./Spinner";
import { cx } from "./cx";

export interface BubbleReaction {
  emoji: string;
  count: number;
  mine?: boolean;
}

export interface BubbleReply {
  author: string;
  text: string;
}

export interface BubbleThread {
  count: number;
  lastAt?: string;
  unread?: boolean;
}

export interface MessageBubbleProps {
  author: string;
  /** Identity color for the avatar (data, not a style token). */
  authorColor?: string;
  presence?: AvatarPresence;
  /** Own messages align right and use the accent bubble. */
  own?: boolean;
  time: string;
  text?: string;
  edited?: boolean;
  deleted?: boolean;
  pending?: boolean;
  failed?: boolean;
  pinned?: boolean;
  replyTo?: BubbleReply;
  reactions?: BubbleReaction[];
  thread?: BubbleThread;
  /** Grouped follow-up: hides the author line and avatar. */
  compact?: boolean;
  showAvatar?: boolean;
  /** Rich content inside the bubble below the text, typically `<Attachment />` cards. */
  attachments?: JSXChildren;
  onReply$?: QRL<() => void>;
  onRetry$?: QRL<() => void>;
  onReaction$?: QRL<(index: number) => void>;
  onThread$?: QRL<() => void>;
  class?: string;
}

/** Chat message row: own or other, with reply quote, attachments, reactions, thread summary and send states. */
export const MessageBubble = component$<MessageBubbleProps>((props) => {
  const { onReply$, onRetry$, onReaction$, onThread$ } = props;
  const own = props.own === true;
  const avatarShown = !own && !props.compact && props.showAvatar !== false;
  const bubbleTone = props.deleted
    ? "border border-dashed border-[var(--border-subtle)] bg-transparent text-[var(--text-tertiary)] shadow-none"
    : own
      ? "bg-[var(--bubble-mine-bg)] text-[var(--bubble-mine-fg)]"
      : "border border-[var(--border-subtle)] bg-[var(--bubble-other-bg)] text-[var(--bubble-other-fg)]";
  const bubbleShape = own
    ? "rounded-[var(--radius-lg)] rounded-br-[var(--radius-sm)] shadow-[var(--shadow-1)]"
    : "rounded-[var(--radius-lg)] rounded-tl-[var(--radius-sm)] shadow-[var(--shadow-1)]";
  const hasAttachments = Boolean(props.attachments);

  return (
    <div
      class={cx(
        "group flex w-full gap-2.5 max-md:gap-2",
        own ? "flex-row-reverse" : "flex-row",
        !own && props.compact && "pl-[42px]",
        props.class,
      )}
    >
      {avatarShown ? (
        <Avatar
          name={props.author}
          color={props.authorColor}
          presence={props.presence}
          size="md"
          class="mt-0.5"
        />
      ) : !own && !props.compact ? (
        <span aria-hidden="true" class="w-8 shrink-0" />
      ) : null}

      <div
        class={cx(
          "flex min-w-0 max-w-[min(560px,85%)] flex-col",
          own ? "items-end" : "items-start",
        )}
      >
        {!props.compact ? (
          <div class="mb-1 flex items-center gap-1.5 px-0.5 text-[12px] leading-none max-md:min-w-0">
            <span class="font-display text-[13px] font-semibold tracking-[-0.01em] text-[var(--text-primary)] max-md:min-w-0 max-md:truncate">
              {props.author}
            </span>
            <span class="shrink-0 font-mono text-[10px] text-[var(--text-secondary)] tabular-nums">{props.time}</span>
            {props.pinned ? (
              <span class="inline-flex items-center gap-0.5 text-[var(--accent-text)]" title="Pinned">
                <Icon name="pin" size={12} />
                <span class="sr-only">Pinned</span>
              </span>
            ) : null}
          </div>
        ) : null}

        <div class={cx("flex min-w-0 max-w-full items-center gap-1.5", own ? "flex-row-reverse" : "flex-row")}>
          <div
            title={props.compact ? `${props.author} · ${props.time}` : undefined}
            class={cx("min-w-0 max-w-full", bubbleShape, bubbleTone)}
          >
            {props.deleted ? (
              <p class="flex items-center gap-1.5 px-3.5 py-2 font-mono text-[10.5px] uppercase tracking-[0.08em] leading-relaxed max-md:px-3">
                <Icon name="trash-2" size={13} />
                This message was deleted
              </p>
            ) : (
              <>
                {props.replyTo ? (
                  <div
                    class={cx(
                      "mx-2 mt-2 flex items-start gap-2 rounded-[var(--radius-sm)] border-l-2 px-2.5 py-1.5 text-[12px] leading-snug max-md:mx-1.5 max-md:mt-1.5 max-md:px-2",
                      own
                        ? "border-current/50 bg-current/10 opacity-90"
                        : "border-[var(--accent-border)] bg-[var(--surface-1)] text-[var(--text-secondary)]",
                    )}
                  >
                    <div class="min-w-0">
                      <p
                        class={cx(
                          "font-display text-[12.5px] font-semibold tracking-[-0.01em]",
                          own ? "" : "text-[var(--accent-text)]",
                        )}
                      >
                        {props.replyTo.author}
                      </p>
                      <p class="mt-0.5 line-clamp-2 opacity-90">{props.replyTo.text}</p>
                    </div>
                  </div>
                ) : null}

                {props.text || hasAttachments ? (
                  <div class={cx(props.text ? "px-3.5 pt-2 pb-2 max-md:px-3" : "", hasAttachments && !props.text && "p-2 max-md:p-1.5", hasAttachments && props.text && "pb-2 max-md:pb-2")}>
                    {props.text ? (
                      <p class="text-[13.5px] leading-relaxed break-words whitespace-pre-wrap">
                        {props.text}
                        {props.edited ? (
                          <span class="ml-1.5 text-[11px] whitespace-nowrap opacity-70">(edited)</span>
                        ) : null}
                      </p>
                    ) : null}
                    {hasAttachments ? (
                      <div class={cx("flex min-w-0 max-w-full flex-wrap gap-2 max-md:gap-1.5", props.text && "mt-2 max-md:mt-1.5")}>{props.attachments}</div>
                    ) : null}
                  </div>
                ) : null}
              </>
            )}
          </div>

          {!props.deleted && props.onReply$ ? (
            <div class="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100 max-md:opacity-100">
              <button
                type="button"
                aria-label="Reply"
                title="Reply"
                onClick$={() => onReply$?.()}
                class="grid h-7 w-7 place-items-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)] max-md:h-9 max-md:w-9"
              >
                <Icon name="reply" size={14} />
              </button>
            </div>
          ) : null}
        </div>

        {props.pending ? (
          <span class="mt-1 inline-flex items-center gap-1.5 px-0.5 font-mono text-[9.5px] uppercase tracking-[0.08em] text-[var(--text-secondary)]">
            <Spinner size="xs" />
            Sending…
          </span>
        ) : null}

        {props.failed ? (
          <span class="mt-1 inline-flex items-center gap-1.5 px-0.5 text-[11.5px] font-medium text-[var(--danger)]">
            <Icon name="alert-circle" size={13} />
            Not delivered
            {props.onRetry$ ? (
              <button
                type="button"
                onClick$={() => onRetry$?.()}
                class="rounded-[var(--radius-sm)] px-1.5 py-0.5 font-medium underline decoration-[var(--danger)]/40 underline-offset-2 transition-colors duration-150 hover:bg-[var(--danger-soft)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)] max-md:px-2 max-md:py-1"
              >
                Retry
              </button>
            ) : null}
          </span>
        ) : null}

        {props.reactions && props.reactions.length > 0 ? (
          <div class="mt-1.5 flex flex-wrap items-center gap-1">
            {props.reactions.map((reaction, index) => (
              <button
                key={`${reaction.emoji}-${index}`}
                type="button"
                aria-pressed={reaction.mine === true}
                aria-label={`${reaction.emoji} ${reaction.count} reactions`}
                onClick$={() => onReaction$?.(index)}
                class={cx(
                  "inline-flex h-6 items-center gap-1 rounded-full border px-2 text-[12px] leading-none shadow-[var(--shadow-1)] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)] max-md:h-8 max-md:px-2.5",
                  reaction.mine
                    ? "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
                    : "border-[var(--border-subtle)] bg-[var(--surface-1)] text-[var(--text-secondary)] hover:bg-[var(--surface-2)]",
                )}
              >
                <span aria-hidden="true" class="text-[13px]">
                  {reaction.emoji}
                </span>
                <span class="font-mono text-[10px] font-medium tabular-nums">{reaction.count}</span>
              </button>
            ))}
          </div>
        ) : null}

        {props.thread && props.thread.count > 0 ? (
          <button
            type="button"
            onClick$={() => onThread$?.()}
            class="mt-1.5 inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-1 text-[11.5px] font-semibold text-[var(--accent-text)] transition-colors duration-150 hover:bg-[var(--surface-2)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)] max-md:min-h-9 max-md:px-3 max-md:py-1.5"
          >
            <Icon name="message-square" size={13} />
            <span>
              {props.thread.count} {props.thread.count === 1 ? "reply" : "replies"}
            </span>
            {props.thread.lastAt ? (
              <span class="font-mono text-[9.5px] font-normal tabular-nums text-[var(--text-secondary)]">
                · last {props.thread.lastAt}
              </span>
            ) : null}
            {props.thread.unread ? (
              <span class="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" aria-label="Unread replies" />
            ) : null}
          </button>
        ) : null}
      </div>
    </div>
  );
});
