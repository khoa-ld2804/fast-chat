import {
  $,
  component$,
  useOnDocument,
  useSignal,
  type QRL,
} from "@qwik.dev/core";
import { Icon, type IconName } from "~/components/Icon";
import { focusRing } from "~/components/ui/cx";
import { RichContent } from "../../RichContent";
import {
  Avatar,
  cx,
  type ChatMessage,
  type ChatUser,
} from "../../primitives";
import type { CustomEmojiDef } from "~/core/markdown";
import { MarkdownEditor } from "../composer/MarkdownEditor";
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

const HoverAction = component$<{
  icon: IconName;
  label: string;
  expanded?: boolean;
  onClick$?: QRL<(anchor: HTMLElement) => void>;
}>((props) => (
  <button
    type="button"
    title={props.label}
    aria-label={props.label}
    aria-expanded={props.expanded}
    onClick$={(_event, el) => props.onClick$?.(el as HTMLElement)}
    class={cx(
      "inline-flex size-[26px] items-center justify-center rounded-full text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]",
      props.expanded && "bg-[var(--surface-2)] text-[var(--text-primary)]",
    )}
  >
    <Icon name={props.icon} size={14} />
  </button>
));

export interface MessageRowProps {
  message: ChatMessage;
  author?: ChatUser;
  isOwn: boolean;
  grouped: boolean;
  pickerOpen: boolean;
  onTogglePicker$: QRL<(messageId: string, anchor: HTMLElement) => void>;
  onOpenThread$: QRL<(messageId: string) => void>;
  onReply$?: QRL<(messageId: string, quote?: string) => void>;
  onReact$: QRL<(messageId: string, emoji: string) => void>;
  /* Additive message actions (safe to omit). */
  onEdit$?: QRL<(messageId: string, text: string) => void>;
  onDelete$?: QRL<(messageId: string) => void>;
  onPin$?: QRL<(messageId: string) => void>;
  onCopyLink$?: QRL<(messageId: string) => void>;
  /* Teams layout: side by team + optional team tag for other-team rows. */
  teamSide?: "right" | "left";
  teamLabel?: string;
  onMention$?: QRL<(name: string) => void>;
  onChannel$?: QRL<(name: string) => void>;
  customEmojis?: readonly CustomEmojiDef[];
}

interface MenuItemProps {
  icon: IconName;
  label: string;
  danger?: boolean;
  disabled?: boolean;
  onClick$: QRL<() => void>;
}

const MenuItem = component$<MenuItemProps>((props) => (
  <button
    type="button"
    role="menuitem"
    disabled={props.disabled}
    onClick$={() => props.onClick$()}
    class={cx(
      "flex w-full items-center gap-2 rounded-[7px] px-2 py-1.5 text-left text-[11.5px] font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-40",
      props.danger
        ? "text-[var(--danger)] hover:bg-[var(--danger-soft,var(--surface-2))]"
        : "text-[var(--text-primary)] hover:bg-[var(--surface-2)]",
    )}
  >
    <Icon
      name={props.icon}
      size={13}
      class={props.danger ? "text-[var(--danger)]" : "text-[var(--text-tertiary)]"}
    />
    <span class="flex-1 truncate">{props.label}</span>
  </button>
));

export const MessageRow = component$<MessageRowProps>((props) => {
  const {
    onOpenThread$,
    onReply$,
    onReact$,
    onTogglePicker$,
    onEdit$,
    onDelete$,
    onPin$,
    onCopyLink$,
    isOwn,
  } = props;
  const m = props.message;
  const authorName = props.author?.name ?? "Unknown member";

  const menuOpen = useSignal(false);
  const menuUp = useSignal(false);
  const moreRef = useSignal<HTMLDivElement>();
  const editing = useSignal(false);
  const editText = useSignal("");
  const copied = useSignal<"" | "text" | "link">("");

  useOnDocument(
    "click",
    $((event) => {
      if (!menuOpen.value) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("[data-msg-menu]") || target?.closest("[data-msg-more]")) return;
      menuOpen.value = false;
    }),
  );

  if (m.deleted) {
    return (
      <div
        id={`msg-${m.id}`}
        data-deleted-tombstone
        class="msg-row msg-tombstone flex items-center gap-2 px-3 py-1.5 text-[12px] text-[var(--text-tertiary)] sm:px-4"
      >
        <span class="inline-flex size-[30px] shrink-0 items-center justify-center" aria-hidden="true">
          <Icon name="trash-2" size={13} />
        </span>
        <span class="inline-flex items-center gap-1.5 italic">
          This message was deleted
        </span>
      </div>
    );
  }

  const startEdit = $(() => {
    menuOpen.value = false;
    editText.value = m.text;
    editing.value = true;
  });

  const cancelEdit = $(() => {
    editing.value = false;
    editText.value = "";
  });

  const saveEdit = $(() => {
    const value = editText.value.trim();
    if (!value) return;
    if (value !== m.text.trim()) onEdit$?.(m.id, value);
    editing.value = false;
    editText.value = "";
  });

  const copyText = $(async () => {
    menuOpen.value = false;
    try {
      await navigator.clipboard.writeText(m.text);
      copied.value = "text";
      window.setTimeout(() => {
        copied.value = "";
      }, 1500);
    } catch {
      copied.value = "";
    }
  });

  const copyLink = $(async () => {
    menuOpen.value = false;
    if (onCopyLink$) {
      onCopyLink$(m.id);
      return;
    }
    try {
      const href = `${window.location.origin}${window.location.pathname}#msg-${m.id}`;
      await navigator.clipboard.writeText(href);
      copied.value = "link";
      window.setTimeout(() => {
        copied.value = "";
      }, 1500);
    } catch {
      copied.value = "";
    }
  });

  const togglePin = $(() => {
    menuOpen.value = false;
    onPin$?.(m.id);
  });

  const deleteMessage = $(() => {
    menuOpen.value = false;
    onDelete$?.(m.id);
  });

  const onEditInput = $((value: string) => {
    editText.value = value;
  });

  const onEditEscape = $(() => {
    cancelEdit();
  });

  const onEditSubmit = $(() => {
    saveEdit();
  });

  const actions = (
    <div
      class={cx(
        "absolute -top-2.5 z-20 flex items-center gap-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-1)] p-0.5 shadow-[var(--shadow-1)] transition-opacity duration-150",
        isOwn
          ? "right-full mr-2 max-sm:right-0 max-sm:-top-8 max-sm:mr-0"
          : "left-full ml-2 max-sm:left-auto max-sm:-top-8 max-sm:right-0 max-sm:ml-0",
        props.pickerOpen || menuOpen.value
          ? "pointer-events-auto opacity-100"
          : "pointer-events-none opacity-0 focus-within:pointer-events-auto focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100",
      )}
    >
      <span data-reaction-toggle class="inline-flex">
        <HoverAction
          icon="smile"
          label={props.pickerOpen ? "Close reaction picker" : "Add reaction"}
          expanded={props.pickerOpen}
          onClick$={$((anchor: HTMLElement) => onTogglePicker$(m.id, anchor))}
        />
      </span>
      <HoverAction
        icon="message-square"
        label="Reply in thread"
        onClick$={$(() => onOpenThread$(m.id))}
      />
      <div ref={moreRef} data-msg-more class="relative">
        <HoverAction
          icon="more-horizontal"
          label="More actions"
          expanded={menuOpen.value}
          onClick$={$(() => {
            if (!menuOpen.value) {
              const rect = moreRef.value?.getBoundingClientRect();
              menuUp.value = Boolean(
                rect && window.innerHeight - rect.bottom < 230 && rect.top > 230,
              );
            }
            menuOpen.value = !menuOpen.value;
          })}
        />
        {menuOpen.value && (
          <div
            data-msg-menu
            role="menu"
            aria-label="Message actions"
            class={cx(
              "ui-pop-in absolute right-0 z-40 w-[186px] rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface-1)] p-1 shadow-[var(--shadow-2)]",
              menuUp.value ? "bottom-[calc(100%+6px)]" : "top-[calc(100%+6px)]",
            )}
          >
            {isOwn && onEdit$ && (
              <MenuItem icon="edit" label="Edit message" onClick$={startEdit} />
            )}
            <MenuItem
              icon={copied.value === "text" ? "check" : "copy"}
              label={copied.value === "text" ? "Copied text" : "Copy text"}
              onClick$={copyText}
            />
            <MenuItem
              icon={copied.value === "link" ? "check" : "share"}
              label={copied.value === "link" ? "Link copied" : "Copy link"}
              onClick$={copyLink}
            />
            {onPin$ && (
              <MenuItem
                icon="pin"
                label={m.pinned ? "Unpin message" : "Pin message"}
                onClick$={togglePin}
              />
            )}
            {isOwn && onDelete$ && (
              <div class="my-1 border-t border-[var(--border-subtle)]" role="separator" />
            )}
            {isOwn && onDelete$ && (
              <MenuItem icon="trash-2" label="Delete message" danger onClick$={deleteMessage} />
            )}
          </div>
        )}
      </div>
    </div>
  );

  const replyPreview = m.replyTo
    ? m.replyTo.quote
      ? `“${m.replyTo.quote}”`
      : m.replyTo.text
    : "";
  const replyRef = m.replyTo && (
    <div
      class="msg-reply"
      title={replyPreview}
      data-reply-quote={m.replyTo.quote ? "true" : undefined}
    >
      <Icon name="reply" size={11} class="shrink-0" />
      <span class="msg-reply-author">{m.replyTo.author}</span>
      <span class="msg-reply-text">{replyPreview}</span>
    </div>
  );

  const quickReply = onReply$ && (
    <button
      type="button"
      title="Reply"
      aria-label="Reply"
      data-quick-reply
      onClick$={() => onReply$(m.id)}
      class={cx(
        "inline-flex h-6 shrink-0 items-center gap-1 rounded-full border border-current/20 px-1.5 text-[10.5px] font-medium leading-none text-current opacity-65 transition-opacity duration-150 hover:bg-[color-mix(in_srgb,currentColor_10%,transparent)] hover:opacity-100 focus-visible:opacity-100",
        focusRing,
      )}
    >
      <Icon name="reply" size={12} />
      <span class="hidden sm:inline">Reply</span>
    </button>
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

  const status = (
    <span class="msg-status inline-flex items-center gap-1 font-mono text-[9.5px] uppercase tracking-[0.06em] text-[var(--text-tertiary)]">
      {m.pinned && (
        <span class="msg-pinned-chip inline-flex items-center gap-1 text-[var(--accent-text)]" title="Pinned message">
          <Icon name="pin" size={10} />
          Pinned
        </span>
      )}
      {m.pending && (
        <>
          <span class="inline-block size-2 rounded-full border border-current border-t-transparent animate-spin" aria-hidden="true" />
          Sending
        </>
      )}
      {m.failed && (
        <span class="inline-flex items-center gap-1 text-[var(--danger)]">
          <Icon name="alert-circle" size={11} />
          Not delivered
        </span>
      )}
      {m.edited && !m.pending && !m.failed && "Edited"}
      {copied.value && (
        <span class="inline-flex items-center gap-1 text-[var(--success)]" role="status">
          <Icon name="check" size={10} />
          {copied.value === "link" ? "Link copied" : "Copied"}
        </span>
      )}
    </span>
  );

  return (
    <div
      id={`msg-${m.id}`}
      class={cx(
        "msg-row group relative",
        isOwn && "msg-own",
        props.grouped ? "msg-grouped" : "msg-lead",
      )}
      data-own={isOwn ? "true" : "false"}
      data-team-side={props.teamSide}
      data-pinned={m.pinned ? "true" : undefined}
    >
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
              {!isOwn && props.teamSide === "left" && props.teamLabel && (
                <span class="msg-team">{props.teamLabel}</span>
              )}
              <span class="msg-time">{m.time}</span>
              {status}
            </div>
          )}
          {props.grouped && (m.pinned || m.edited) && (
            <div class="msg-meta msg-meta-grouped">{status}</div>
          )}
          <div class="msg-bubble-wrap">
            <div class={cx("msg-bubble", editing.value && "msg-bubble-editing")}>
            {replyRef}
            {editing.value ? (
              <div
                data-inline-edit
                class="mt-1 rounded-[12px] border border-[var(--accent-border)] bg-[var(--surface-1)]"
              >
                <MarkdownEditor
                  value={editText.value}
                  ariaLabel="Edit message"
                  placeholder="Edit message…"
                  maxLength={2000}
                  customEmojis={props.customEmojis}
                  onInput$={onEditInput}
                  onSubmit$={onEditSubmit}
                  onEscape$={onEditEscape}
                />
                <div class="flex items-center justify-end gap-1.5 px-2.5 pb-2 pt-1">
                  <button
                    type="button"
                    onClick$={cancelEdit}
                    class={cx(
                      "inline-flex h-7 items-center rounded-[7px] px-2.5 text-[11px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
                      focusRing,
                    )}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    data-inline-edit-save
                    disabled={!editText.value.trim() || editText.value.trim() === m.text.trim()}
                    onClick$={saveEdit}
                    class={cx(
                      "inline-flex h-7 items-center rounded-[7px] bg-[var(--accent)] px-2.5 text-[11px] font-semibold text-[var(--text-on-accent)] transition-colors duration-150 hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-45",
                      focusRing,
                    )}
                  >
                    Save changes
                  </button>
                </div>
                <div class="px-2.5 pb-2 text-[10px] text-[var(--text-tertiary)]">
                  Markdown supported · Enter saves · Esc cancels
                </div>
              </div>
            ) : (
              <div class="flex min-w-0 items-start gap-1.5">
                {quickReply}
                {m.text && (
                  <div class="msg-text msg-rich-text min-w-0 flex-1 whitespace-normal">
                    <RichContent
                      text={m.text}
                      onAccent={isOwn}
                      onMention$={props.onMention$}
                      onChannel$={props.onChannel$}
                      options={{ customEmoji: props.customEmojis ? [...props.customEmojis] : undefined }}
                    />
                  </div>
                )}
              </div>
            )}
            </div>
            {!editing.value && actions}
          </div>
          {attachments}
          {reactions}
          {threadLink && <div class="msg-thread">{threadLink}</div>}
        </div>
      </div>
    </div>
  );
});
