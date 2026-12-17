import {
  $,
  component$,
  useOnDocument,
  useSignal,
  useVisibleTask$,
  type QRL,
} from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import {
  Avatar,
  EMOJI,
  RichText,
  Spinner,
  cx,
  parseClock,
  type ChatAttachment,
  type ChatMessage,
  type ChatRoomKind,
  type ChatUser,
} from "./primitives";

export interface MessageListProps {
  messages: ChatMessage[];
  users: Record<string, ChatUser>;
  currentUserId: string;
  roomName: string;
  roomKind: ChatRoomKind;
  topic?: string;
  /** "bottom" keeps the latest message in view (live chat); "top" opens at the intro (gallery). */
  anchor?: "top" | "bottom";
  onOpenThread$: QRL<(messageId: string) => void>;
  onReply$?: QRL<(messageId: string) => void>;
  onReact$: QRL<(messageId: string, emoji: string) => void>;
}

/* ------------------------------------------------------------------ */
/* Attachments                                                         */
/* ------------------------------------------------------------------ */

const ImagePlaceholder = () => (
  <div
    class="relative h-[172px] w-full overflow-hidden border-b border-[var(--border-subtle)]"
    style={{
      background:
        "linear-gradient(140deg, color-mix(in oklab, var(--surface-2) 82%, var(--accent-soft)) 0%, var(--surface-1) 58%, color-mix(in oklab, var(--surface-1) 70%, var(--accent-soft)) 100%)",
    }}
    aria-hidden="true"
  >
    <span
      class="absolute left-[16%] top-[26%] size-24 rounded-full opacity-70 blur-[1px]"
      style={{
        background: "color-mix(in oklab, var(--accent) 26%, transparent)",
      }}
    />
    <span
      class="absolute left-[41%] top-[38%] size-16 rounded-full opacity-60"
      style={{
        background: "color-mix(in oklab, var(--success) 30%, transparent)",
      }}
    />
    <span
      class="absolute right-[14%] top-[18%] size-10 rounded-full opacity-60"
      style={{
        background: "color-mix(in oklab, var(--warning) 30%, transparent)",
      }}
    />
    <span class="absolute inset-x-[14%] bottom-[22%] h-px bg-[var(--border-strong)] opacity-60" />
    <div class="absolute bottom-3 left-4 right-4 flex items-end justify-between">
      <span class="font-display text-[15px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-secondary)]">
        unread, softly
      </span>
      <span class="font-mono text-[9px] uppercase tracking-[0.16em] text-[var(--text-tertiary)]">
        180 ms
      </span>
    </div>
  </div>
);

export const AttachmentCard = component$<{ attachment: ChatAttachment }>(
  (props) => {
    const playing = useSignal(false);
    const a = props.attachment;

    if (a.kind === "image") {
      return (
        <div class="w-full max-w-[340px] overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)]">
          <ImagePlaceholder />
          <div class="flex items-center gap-2.5 px-3 py-2">
            <div class="min-w-0 flex-1">
              <div class="truncate text-[12px] font-medium leading-tight text-[var(--text-primary)]">
                {a.name}
              </div>
              {a.meta && (
                <div class="mt-0.5 truncate font-mono text-[10px] leading-tight text-[var(--text-tertiary)]">
                  {a.meta}
                </div>
              )}
            </div>
            <button
              type="button"
              title={`Download ${a.name}`}
              aria-label={`Download ${a.name}`}
              class="inline-flex size-7 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            >
              <Icon name="download" size={14} />
            </button>
          </div>
        </div>
      );
    }

    if (a.kind === "voice") {
      return (
        <div class="flex w-full max-w-[340px] items-center gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-1)] py-2 pl-2.5 pr-3">
          <button
            type="button"
            aria-label={
              playing.value ? "Pause voice message" : "Play voice message"
            }
            aria-pressed={playing.value}
            onClick$={() => (playing.value = !playing.value)}
            class="grid size-7 shrink-0 place-items-center rounded-full bg-[var(--accent)] text-[var(--text-on-accent)] transition-opacity duration-150 hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          >
            <Icon name={playing.value ? "pause" : "play"} size={12} />
          </button>
          <div
            class="flex h-6 min-w-0 flex-1 items-center gap-[3px] overflow-hidden"
            aria-hidden="true"
          >
            {Array.from({ length: 34 }).map((_, i) => (
              <span
                key={i}
                class={cx(
                  "w-[2px] shrink-0 rounded-full transition-colors duration-150",
                  i < 12 || playing.value
                    ? "bg-[var(--accent)] opacity-80"
                    : "bg-[var(--border-strong)]",
                )}
                style={{ height: `${4 + ((i * 7) % 13)}px` }}
              />
            ))}
          </div>
          <span class="shrink-0 font-mono text-[10px] tabular-nums text-[var(--text-tertiary)]">
            {a.duration ?? a.meta ?? "0:00"}
          </span>
        </div>
      );
    }

    return (
      <div class="flex w-full max-w-[360px] items-center gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-1)] py-2.5 pl-3 pr-2">
        <span class="grid size-8 shrink-0 place-items-center rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-2)] font-mono text-[8.5px] uppercase tracking-[0.08em] text-[var(--text-tertiary)]">
          {(a.name.split(".").pop() ?? "file").slice(0, 4)}
        </span>
        <div class="min-w-0 flex-1">
          <div class="truncate text-[12.5px] font-medium leading-tight text-[var(--text-primary)]">
            {a.name}
          </div>
          {a.meta && (
            <div class="mt-0.5 truncate font-mono text-[10px] leading-tight text-[var(--text-tertiary)]">
              {a.meta}
            </div>
          )}
        </div>
        <button
          type="button"
          title={`Download ${a.name}`}
          aria-label={`Download ${a.name}`}
          class="inline-flex size-7 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
        >
          <Icon name="download" size={14} />
        </button>
      </div>
    );
  },
);

/* ------------------------------------------------------------------ */
/* Message row                                                         */
/* ------------------------------------------------------------------ */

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
    class="inline-flex size-[26px] items-center justify-center rounded-[5px] text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
  >
    <Icon name={icon} size={14} />
  </button>
);

interface MessageRowProps {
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

const DayDivider = ({ day }: { day: string }) => (
  <div
    class="flex items-center gap-2 px-3 py-1.5 sm:px-4 sm:py-2"
    role="separator"
    aria-label={day}
  >
    <span class="h-px flex-1 bg-[var(--border-subtle)]" />
    <span class="font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-[var(--text-tertiary)]">
      {day}
    </span>
    <span class="h-px flex-1 bg-[var(--border-subtle)]" />
  </div>
);

const MessageRow = (props: MessageRowProps) => {
  const { onOpenThread$, onReply$, onReact$, isOwn } = props;
  const m = props.message;
  const authorName = props.author?.name ?? "Unknown member";

  if (m.deleted) {
    return (
      <div class="mt-2 flex gap-2 px-3 sm:gap-2.5 sm:px-4">
        <div class="w-8 shrink-0" aria-hidden="true" />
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
        "absolute -top-2.5 right-2 z-20 flex items-center gap-0.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-0.5 shadow-[var(--shadow-1)] transition-opacity duration-150 sm:right-3",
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
        class="inline-flex size-[26px] items-center justify-center rounded-[5px] text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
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
            "inline-flex h-8 items-center gap-1.5 rounded-full border px-2 text-[11px] leading-none transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] sm:h-[24px] sm:px-2",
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
        "-ml-0.5 mt-1 inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] px-2 text-[11px] transition-colors duration-150 hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] sm:h-5 sm:px-1",
        m.thread.unread
          ? "text-[var(--accent-text)]"
          : "text-[var(--text-secondary)]",
      )}
    >
      <Icon name="message-square" size={12} class="shrink-0" />
      <span class="font-medium">
        {m.thread.count} {m.thread.count === 1 ? "reply" : "replies"}
      </span>
      <span class="text-[var(--text-tertiary)]">·</span>
      <span class="font-mono text-[10px] tabular-nums text-[var(--text-tertiary)]">
        {m.thread.lastAt}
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
    <span class="ml-1 inline-flex items-center gap-1 font-mono text-[9.5px] uppercase tracking-[0.08em] text-[var(--text-tertiary)]">
      {m.pending && (
        <>
          <Spinner class="size-2.5" />
          Sending
        </>
      )}
      {m.failed && (
        <span class="inline-flex items-center gap-1 normal-case tracking-normal text-[var(--danger)]">
          <Icon name="alert-circle" size={11} />
          Not delivered · Retry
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
            <Avatar name={authorName} tone={props.author?.tone} size={32} />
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
};

/* ------------------------------------------------------------------ */
/* Message list                                                        */
/* ------------------------------------------------------------------ */

interface MessageRowView {
  message: ChatMessage;
  author?: ChatUser;
  grouped: boolean;
  showDay: boolean;
  day: string;
}

function estimateRowHeight(row: MessageRowView): number {
  const m = row.message;
  if (m.deleted) return 30;
  let height = row.showDay ? 86 : 54;
  if (m.replyTo) height += 18;
  if (m.attachments?.length)
    height += m.attachments.some((a) => a.kind === "image") ? 234 : 70;
  if (m.reactions?.length) height += 26;
  if (m.thread) height += 22;
  if ((m.text?.length ?? 0) > 92) height += 22;
  return height;
}

interface MessageScrollerProps {
  rows: MessageRowView[];
  currentUserId: string;
  roomName: string;
  roomKind: ChatRoomKind;
  topic?: string;
  eyebrow: string;
  icon: string;
  anchor: "top" | "bottom";
  onOpenThread$: QRL<(messageId: string) => void>;
  onReply$?: QRL<(messageId: string) => void>;
  onReact$: QRL<(messageId: string, emoji: string) => void>;
}

/**
 * Windowed message list: only the visible slice (+overscan) is rendered and
 * measured, so long rooms stay smooth while keeping exact variable heights.
 */
const MessageScroller = component$<MessageScrollerProps>((props) => {
  const scrollRef = useSignal<HTMLDivElement>();
  const contentRef = useSignal<HTMLDivElement>();
  const headerRef = useSignal<HTMLDivElement>();
  const scrollTop = useSignal(0);
  const viewportH = useSignal(760);
  const ready = useSignal(false);
  const pinned = useSignal(props.anchor !== "top");
  const heights = useSignal<Record<string, number>>({});
  const picker = useSignal<{ id: string; top: number; left: number } | null>(
    null,
  );

  useOnDocument(
    "pointerdown",
    $((event) => {
      if (!picker.value) return;
      const target = event.target as Element | null;
      if (target?.closest("[data-reaction-picker],[data-reaction-toggle]"))
        return;
      picker.value = null;
    }),
  );

  useOnDocument(
    "keydown",
    $((event) => {
      if ((event as KeyboardEvent).key === "Escape" && picker.value)
        picker.value = null;
    }),
  );

  useOnDocument(
    "wheel",
    $(() => {
      if (picker.value) picker.value = null;
    }),
  );

  useOnDocument(
    "touchmove",
    $(() => {
      if (picker.value) picker.value = null;
    }),
  );

  const rows = props.rows;
  const count = rows.length;
  const measured = heights.value;
  const offsets = new Array<number>(count);
  let total = 0;
  for (let i = 0; i < count; i += 1) {
    offsets[i] = total;
    total += measured[rows[i]!.message.id] ?? estimateRowHeight(rows[i]!);
  }
  const headerH = measured.__header ?? 94;
  const maxScroll = Math.max(0, total + headerH - viewportH.value);
  const top =
    props.anchor === "top"
      ? scrollTop.value
      : ready.value
        ? scrollTop.value
        : maxScroll;
  const viewTop = Math.max(0, top - headerH);
  const viewBottom = viewTop + viewportH.value;
  const overscan = 420;
  let start = 0;
  while (start < count) {
    const h =
      measured[rows[start]!.message.id] ?? estimateRowHeight(rows[start]!);
    if (offsets[start]! + h >= viewTop - overscan) break;
    start += 1;
  }
  let end = start;
  while (end < count && offsets[end]! <= viewBottom + overscan) end += 1;
  if (end < start) end = start;
  const topPad = start > 0 ? offsets[start]! : 0;
  const bottomPad = end < count ? Math.max(0, total - offsets[end]!) : 0;
  const visible = rows.slice(start, end);

  // Observe sizes + scroll on the client; never runs during SSR.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    const el = scrollRef.value;
    const content = contentRef.value;
    const header = headerRef.value;
    if (!el || !content || !header) return;

    let raf = 0;
    let scrollRaf = 0;
    let disposed = false;

    const toBottom = () => {
      if (props.anchor === "top" || !pinned.value) return;
      el.scrollTop = el.scrollHeight;
      scrollTop.value = el.scrollTop;
    };

    const commitHeights = (updates: Array<[string, number]>) => {
      const next = { ...heights.value };
      let changed = false;
      for (const [key, raw] of updates) {
        const value = Math.round(raw * 100) / 100;
        if (Math.abs((next[key] ?? -1) - value) > 0.5) {
          next[key] = value;
          changed = true;
        }
      }
      if (changed) {
        heights.value = next;
        if (pinned.value) {
          window.requestAnimationFrame(() => {
            if (!disposed) toBottom();
          });
        }
      }
    };

    const rowObserver = new ResizeObserver((entries) => {
      const updates: Array<[string, number]> = [];
      for (const entry of entries) {
        const target = entry.target as HTMLElement;
        if (target === header) {
          updates.push(["__header", entry.contentRect.height]);
        } else if (target.dataset.mid) {
          updates.push([target.dataset.mid, entry.contentRect.height]);
        }
      }
      if (updates.length) commitHeights(updates);
    });
    rowObserver.observe(header);

    const observeRows = (root: HTMLElement) => {
      if (root.dataset.mid) rowObserver.observe(root);
      root
        .querySelectorAll<HTMLElement>("[data-mid]")
        .forEach((node) => rowObserver.observe(node));
    };

    const rowMutation = new MutationObserver((records) => {
      for (const record of records) {
        record.removedNodes.forEach((node) => {
          if (node instanceof HTMLElement) rowObserver.unobserve(node);
        });
        record.addedNodes.forEach((node) => {
          if (node instanceof HTMLElement) observeRows(node);
        });
      }
    });
    rowMutation.observe(content, { childList: true, subtree: true });
    observeRows(content);

    const viewObserver = new ResizeObserver(() => {
      const h = el.clientHeight;
      if (h > 0 && Math.abs(h - viewportH.value) > 1) {
        viewportH.value = h;
        if (pinned.value) window.requestAnimationFrame(toBottom);
      }
    });
    viewObserver.observe(el);

    const onScroll = () => {
      if (scrollRaf) return;
      scrollRaf = window.requestAnimationFrame(() => {
        scrollRaf = 0;
        if (disposed) return;
        scrollTop.value = el.scrollTop;
        if (props.anchor !== "top") {
          pinned.value = el.scrollHeight - el.scrollTop - el.clientHeight < 56;
        }
      });
    };
    el.addEventListener("scroll", onScroll, { passive: true });

    if (el.clientHeight > 0) viewportH.value = el.clientHeight;
    ready.value = true;
    if (props.anchor !== "top") {
      pinned.value = true;
      window.requestAnimationFrame(() => {
        if (!disposed) toBottom();
      });
    } else {
      scrollTop.value = el.scrollTop;
    }

    cleanup(() => {
      disposed = true;
      if (raf) window.cancelAnimationFrame(raf);
      if (scrollRaf) window.cancelAnimationFrame(scrollRaf);
      rowObserver.disconnect();
      rowMutation.disconnect();
      viewObserver.disconnect();
      el.removeEventListener("scroll", onScroll);
    });
  });

  // Keep live rooms pinned to the newest message while the user is at bottom.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    track(() => props.rows.length);
    if (props.anchor === "top") return;
    const el = scrollRef.value;
    if (!el || !pinned.value) return;
    const id = window.requestAnimationFrame(() => {
      if (!pinned.value) return;
      el.scrollTop = el.scrollHeight;
      scrollTop.value = el.scrollTop;
    });
    cleanup(() => window.cancelAnimationFrame(id));
  });

  const togglePicker = $((messageId: string, anchor: HTMLElement) => {
    if (picker.value?.id === messageId) {
      picker.value = null;
      return;
    }
    const rect = anchor.getBoundingClientRect();
    const width = 228;
    const height = 200;
    const left = Math.max(
      8,
      Math.min(rect.right - width, window.innerWidth - width - 8),
    );
    const top =
      rect.bottom + 8 + height > window.innerHeight - 8
        ? Math.max(8, rect.top - height - 8)
        : rect.bottom + 8;
    picker.value = { id: messageId, top, left };
  });

  const activePicker = picker.value;
  const pickerMessage = activePicker
    ? rows.find((row) => row.message.id === activePicker.id)?.message
    : undefined;
  const mineEmojis = new Set(
    (pickerMessage?.reactions ?? []).filter((r) => r.mine).map((r) => r.emoji),
  );

  return (
    <>
      <div
        ref={scrollRef}
        class="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto bg-transparent"
        role="log"
        aria-label={`Messages in ${props.roomName}`}
      >
        <div ref={contentRef} class="w-full pb-2 pt-0">
          <div
            ref={headerRef}
            class="border-b border-[var(--border-subtle)] px-3 pb-2.5 pt-3 sm:px-4 sm:pb-3 sm:pt-4"
          >
            <span class="font-mono text-[9px] font-semibold uppercase tracking-[0.16em] text-[var(--accent-text)]">
              {props.eyebrow}
            </span>
            <h2 class="mt-1.5 flex items-baseline gap-2 font-display text-[21px] font-bold leading-[1.05] tracking-[-0.035em] text-[var(--text-primary)] sm:text-[26px]">
              {props.roomKind !== "dm" && (
                <span
                  class="font-semibold text-[var(--accent)]"
                  aria-hidden="true"
                >
                  {props.icon === "hash" ? "#" : ""}
                </span>
              )}
              <span class="min-w-0 truncate">{props.roomName}</span>
            </h2>
            <p class="mt-1 max-w-[72ch] text-[12.5px] leading-[1.5] text-[var(--text-secondary)]">
              {props.topic ??
                (props.roomKind === "dm"
                  ? `The beginning of your correspondence with ${props.roomName}.`
                  : `The beginning of ${props.roomName}.`)}
            </p>
          </div>

          {topPad > 0 && (
            <div aria-hidden="true" style={{ height: `${topPad}px` }} />
          )}

          {visible.map((row) => (
            <div
              key={row.message.id}
              class="msg-vrow"
              data-mid={row.message.id}
            >
              {row.showDay && <DayDivider day={row.day} />}
              <MessageRow
                message={row.message}
                author={row.author}
                isOwn={row.message.authorId === props.currentUserId}
                grouped={row.grouped}
                pickerOpen={activePicker?.id === row.message.id}
                onTogglePicker$={togglePicker}
                onOpenThread$={props.onOpenThread$}
                onReply$={props.onReply$}
                onReact$={props.onReact$}
              />
            </div>
          ))}

          {bottomPad > 0 && (
            <div aria-hidden="true" style={{ height: `${bottomPad}px` }} />
          )}
        </div>
      </div>

      {activePicker && (
        <div
          data-reaction-picker
          role="dialog"
          aria-label="Add a reaction"
          class="fixed z-[70] w-[228px] rounded-[var(--radius-lg)] border border-[var(--border-strong)] bg-[var(--surface-1)] p-2 shadow-[var(--shadow-2)]"
          style={{
            top: `${activePicker.top}px`,
            left: `${activePicker.left}px`,
          }}
        >
          <div class="px-1 pb-1.5 font-mono text-[9px] font-semibold uppercase tracking-[0.16em] text-[var(--text-tertiary)]">
            React — pick several
          </div>
          <div class="grid grid-cols-6 gap-0.5">
            {EMOJI.map((emoji) => {
              const mine = mineEmojis.has(emoji);
              return (
                <button
                  key={emoji}
                  type="button"
                  aria-label={`React with ${emoji}`}
                  aria-pressed={mine}
                  title={mine ? `Remove ${emoji}` : `React with ${emoji}`}
                  onClick$={() => props.onReact$(activePicker.id, emoji)}
                  class={cx(
                    "inline-flex size-8 items-center justify-center rounded-[var(--radius-sm)] text-[16px] leading-none transition-colors duration-150 hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
                    mine &&
                      "bg-[var(--accent-soft)] ring-1 ring-[var(--accent-border)]",
                  )}
                >
                  {emoji}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
});

export const MessageList = component$<MessageListProps>((props) => {
  const { onOpenThread$, onReply$, onReact$, currentUserId } = props;
  const icon =
    props.roomKind === "dm"
      ? "at-sign"
      : props.roomKind === "voice"
        ? "volume-2"
        : "hash";

  if (props.messages.length === 0) {
    return (
      <div class="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto bg-transparent px-5 py-10 text-center sm:px-6">
        <span class="grid size-10 place-items-center rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-1)] text-[var(--text-tertiary)]">
          <Icon name={icon} size={17} />
        </span>
        <h2 class="mt-4 font-display text-[24px] font-semibold leading-tight tracking-[-0.035em] text-[var(--text-primary)] sm:text-[30px]">
          {props.roomKind === "dm"
            ? `A quiet page with ${props.roomName}`
            : `A quiet start to ${props.roomName}`}
        </h2>
        <p class="mt-2 max-w-[46ch] text-[13px] leading-relaxed text-[var(--text-tertiary)]">
          {props.topic ?? "No messages here yet. Write the first line below."}
        </p>
      </div>
    );
  }

  const rows: MessageRowView[] = [];
  let prev: ChatMessage | undefined;
  let prevDay = "";
  for (const m of props.messages) {
    const day = m.day ?? "Today";
    const showDay = day !== prevDay;
    let grouped = false;
    if (
      prev &&
      !showDay &&
      !m.deleted &&
      !prev.deleted &&
      !m.replyTo &&
      prev.authorId === m.authorId &&
      !prev.thread
    ) {
      const a = parseClock(prev.time);
      const b = parseClock(m.time);
      grouped = a === null || b === null || (b >= a && b - a <= 8);
    }
    rows.push({
      message: m,
      author: props.users[m.authorId],
      grouped,
      showDay,
      day,
    });
    prev = m;
    prevDay = day;
  }

  const eyebrow =
    props.roomKind === "dm"
      ? "Direct message"
      : props.roomKind === "voice"
        ? "Voice room"
        : "Channel";

  return (
    <MessageScroller
      rows={rows}
      currentUserId={currentUserId}
      roomName={props.roomName}
      roomKind={props.roomKind}
      topic={props.topic}
      eyebrow={eyebrow}
      icon={icon}
      anchor={props.anchor === "top" ? "top" : "bottom"}
      onOpenThread$={onOpenThread$}
      onReply$={onReply$}
      onReact$={onReact$}
    />
  );
});
