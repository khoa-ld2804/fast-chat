import { $, component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import {
  Avatar,
  RichText,
  Spinner,
  cx,
  type ChatMessage,
  type ChatUser,
} from "../../primitives";
import { AttachmentCard } from "./AttachmentCard";

export const DayDivider = ({ day }: { day: string }) => (
  <div
    class="flex items-center gap-2 px-3 py-1.5 sm:px-4 sm:py-2"
    role="separator"
    aria-label={day}
  >
    <span class="h-px flex-1 bg-[var(--border-subtle)]" />
    <span class="text-[10.5px] font-medium text-[var(--text-tertiary)]">
      {day}
    </span>
    <span class="h-px flex-1 bg-[var(--border-subtle)]" />
  </div>
);

const HoverAction = ({
  icon,
  label,
  onClick$,
}: {
  icon: "smile" | "reply" | "message-square" | "more-horizontal";
  label: string;
  onClick$?: QRL<() => void>;
}) => (
  <button
    type="button"
    title={label}
    aria-label={label}
    onClick$={onClick$}
    class="inline-flex size-[26px] items-center justify-center rounded-full text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
  >
    <Icon name={icon} size={14} />
  </button>
);

export interface MessageRowProps {
  message: ChatMessage;
  author?: ChatUser;
  isOwn: boolean;
  grouped: boolean;
  pickerOpen: boolean;
  onTogglePicker$: QRL<(messageId: string, anchor: HTMLElement) => void>;
  onOpenThread$: QRL<(messageId: string) => void>;
  onReply$?: QRL<(messageId: string) => void>;
  onReact$: QRL<(messageId: string, emoji: string) => void>;
}

export const MessageRow = component$<MessageRowProps>((props) => {
  const { onOpenThread$, onReply$, onReact$, isOwn } = props;
  const m = props.message;
  const authorName = props.author?.name ?? "Unknown member";

  if (m.deleted) {
    return (
      <div class="mt-2 flex gap-2 px-3 sm:gap-2.5 sm:px-4">
        <div class="w-[30px] shrink-0" aria-hidden="true" />
        <div class="flex items-center gap-1.5 py-0.5 text-[12px] text-[var(--text-tertiary)]">
          <Icon name="alert-circle" size={12} />
          This message was deleted
        </div>
      </div>
    );
  }

  const actions = (
    <div
      class={cx(
        "absolute -top-2.5 right-2 z-20 flex items-center gap-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-1)] p-0.5 transition-opacity duration-150 sm:right-3",
        props.pickerOpen
          ? "pointer-events-auto opacity-100"
          : "pointer-events-none opacity-0 focus-within:pointer-events-auto focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100",
      )}
    >
      <button
        type="button"
        data-reaction-toggle
        title={props.pickerOpen ? "Close reaction picker" : "Add reaction"}
        aria-label={props.pickerOpen ? "Close reaction picker" : "Add reaction"}
        aria-expanded={props.pickerOpen}
        onClick$={$((_event, el) => props.onTogglePicker$(m.id, el))}
        class="inline-flex size-[26px] items-center justify-center rounded-full text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
      >
        <Icon name="smile" size={14} />
      </button>
      <HoverAction
        icon="reply"
        label="Reply"
        onClick$={$(() => onReply$?.(m.id))}
      />
      <HoverAction
        icon="message-square"
        label="Reply in thread"
        onClick$={$(() => onOpenThread$(m.id))}
      />
      <HoverAction icon="more-horizontal" label="More actions" />
    </div>
  );

  const replyRef = m.replyTo && (
    <div class="msg-reply">
      <Icon name="reply" size={11} class="shrink-0" />
      <span class="msg-reply-author">{m.replyTo.author}</span>
      <span class="msg-reply-text">{m.replyTo.text}</span>
    </div>
  );

  const attachments = m.attachments && m.attachments.length > 0 && (
    <div class="mt-1.5 flex flex-col items-start gap-1.5">
      {m.attachments.map((a) => (
        <AttachmentCard key={a.id} attachment={a} />
      ))}
    </div>
  );

  const reactions = m.reactions && m.reactions.length > 0 && (
    <div class="mt-1 flex flex-wrap items-center gap-1">
      {m.reactions.map((r) => (
        <button
          key={r.emoji}
          type="button"
          aria-pressed={!!r.mine}
          aria-label={`${r.emoji} ${r.count} reactions`}
          title={r.mine ? "Remove your reaction" : "Add your reaction"}
          onClick$={() => onReact$(m.id, r.emoji)}
          class={cx(
            "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] leading-none transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] sm:h-6 sm:px-2",
            r.mine
              ? "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
              : "border-[var(--border-subtle)] bg-[var(--surface-1)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]",
          )}
        >
          <span class="text-[12px] leading-none" aria-hidden="true">
            {r.emoji}
          </span>
          <span class="font-mono text-[10px] tabular-nums leading-none">
            {r.count}
          </span>
        </button>
      ))}
    </div>
  );

  const threadLink = m.thread && m.thread.count > 0 && (
    <button
      type="button"
      onClick$={() => onOpenThread$(m.id)}
      class={cx(
        "-ml-0.5 mt-1 inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[11.5px] transition-colors duration-150 hover:bg-[var(--surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] sm:h-6 sm:px-2",
        m.thread.unread
          ? "text-[var(--accent-text)]"
          : "text-[var(--text-secondary)]",
      )}
    >
      <Icon name="message-square" size={12} class="shrink-0" />
      <span class="font-medium">
        {m.thread.count} {m.thread.count === 1 ? "reply" : "replies"}
      </span>
      <span class="font-mono text-[10px] tabular-nums text-[var(--text-tertiary)]">
        last {m.thread.lastAt}
      </span>
      {m.thread.unread && (
        <span
          class="size-1 rounded-full bg-[var(--accent)]"
          aria-label="Unread replies"
        />
      )}
    </button>
  );

  const status = (m.pending || m.failed || m.edited) && (
    <span class="ml-1 inline-flex items-center gap-1 text-[10.5px] font-medium text-[var(--text-tertiary)]">
      {m.pending && (
        <>
          <Spinner class="size-2.5" />
          Sending
        </>
      )}
      {m.failed && (
        <span class="inline-flex items-center gap-1 text-[var(--danger)]">
          <Icon name="alert-circle" size={11} />
          Not delivered. Retry
        </span>
      )}
      {m.edited && !m.pending && !m.failed && "Edited"}
    </span>
  );

  return (
    <div
      class={cx(
        "msg-row group relative",
        isOwn && "msg-own",
        props.grouped ? "msg-grouped" : "msg-lead",
      )}
      data-own={isOwn ? "true" : "false"}
    >
      {actions}
      <div class="msg-row-inner">
        {props.grouped ? (
          <div class="msg-avatar msg-avatar-grouped" aria-hidden="true">
            <span class="msg-group-time">{m.time}</span>
          </div>
        ) : (
          <div class="msg-avatar">
            <Avatar name={authorName} tone={props.author?.tone} size={30} />
          </div>
        )}
        <div class="msg-body">
          {!props.grouped && (
            <div class="msg-meta">
              <span class="msg-author">{authorName}</span>
              {isOwn && <span class="msg-you">you</span>}
              <span class="msg-time">{m.time}</span>
              {status}
            </div>
          )}
          <div class="msg-bubble">
            {replyRef}
            {m.text && (
              <div class="msg-text">
                <RichText text={m.text} onAccent={isOwn} />
              </div>
            )}
          </div>
          {attachments}
          {reactions}
          {threadLink && <div class="msg-thread">{threadLink}</div>}
        </div>
      </div>
    </div>
  );
});
