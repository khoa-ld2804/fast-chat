import {
  $,
  component$,
  useOnDocument,
  useSignal,
  useVisibleTask$,
  type QRL,
} from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx, focusRing } from "~/components/ui/cx";
import { useMessageLayout } from "~/data/appearance/design";
import { teamLabelFor, teamForUser, teamSideFor } from "~/core/appearance/teams";
import type { CustomEmojiDef } from "~/core/markdown";
import type {
  ChatMessage,
  ChatRoomKind,
  ConnectionState,
  ChatUser,
} from "../../primitives";
import { DayDivider, MessageRow } from "./MessageRow";
import { ReactionPicker } from "./ReactionPicker";

export interface MessageRowView {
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
  if (m.text?.includes("```")) height += 76;
  return height;
}

interface SelectionReply {
  messageId: string;
  quote: string;
  top: number;
  left: number;
}

function selectionQuote(raw: string): string {
  const clean = raw.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  return clean.length > 280 ? `${clean.slice(0, 279).trimEnd()}…` : clean;
}

function messageElementFor(node: Node | null): HTMLElement | null {
  if (!node) return null;
  const el = node instanceof Element ? node : node.parentElement;
  return el?.closest<HTMLElement>("[data-mid]") ?? null;
}

export interface MessageScrollerProps {
  rows: MessageRowView[];
  currentUserId: string;
  roomName: string;
  roomKind: ChatRoomKind;
  topic?: string;
  eyebrow: string;
  icon: string;
  anchor: "top" | "bottom";
  onOpenThread$: QRL<(messageId: string) => void>;
  onReply$?: QRL<(messageId: string, quote?: string) => void>;
  onReact$: QRL<(messageId: string, emoji: string) => void>;
  /* Additive product features (safe to omit). */
  onEdit$?: QRL<(messageId: string, text: string) => void>;
  onDelete$?: QRL<(messageId: string) => void>;
  onPin$?: QRL<(messageId: string) => void>;
  onCopyLink$?: QRL<(messageId: string) => void>;
  onMention$?: QRL<(name: string) => void>;
  onChannel$?: QRL<(name: string) => void>;
  customEmojis?: readonly CustomEmojiDef[];
  typingUsers?: readonly ChatUser[];
  connectionState?: ConnectionState;
}

/**
 * Windowed message list: only the visible slice (+overscan) is rendered and
 * measured, so long rooms stay smooth while keeping exact variable heights.
 */
export const MessageScroller = component$<MessageScrollerProps>((props) => {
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
  const selectionReply = useSignal<SelectionReply | null>(null);

  const hideSelectionReply = $(() => {
    if (selectionReply.value) selectionReply.value = null;
  });

  const syncSelectionReply = $(() => {
    if (!props.onReply$) return hideSelectionReply();
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return hideSelectionReply();
    const range = sel.getRangeAt(0);
    const startEl = messageElementFor(range.startContainer);
    const endEl = messageElementFor(range.endContainer);
    const commonEl = messageElementFor(range.commonAncestorContainer);
    const content = contentRef.value;
    if (!startEl || startEl !== endEl || startEl !== commonEl || !content?.contains(startEl)) {
      return hideSelectionReply();
    }
    const quote = selectionQuote(sel.toString());
    const messageId = startEl.dataset.mid;
    if (!quote || !messageId) return hideSelectionReply();
    const rect = range.getBoundingClientRect();
    const width = 176;
    const left = Math.max(
      8,
      Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 8),
    );
    const top =
      rect.top - 40 >= 8
        ? rect.top - 40
        : Math.min(rect.bottom + 8, Math.max(8, window.innerHeight - 42));
    selectionReply.value = {
      messageId,
      quote,
      top: Math.max(8, Math.round(top)),
      left: Math.round(left),
    };
  });

  useOnDocument(
    "pointerdown",
    $((event) => {
      const target = event.target as Element | null;
      if (
        selectionReply.value &&
        !target?.closest("[data-selection-reply]")
      ) {
        selectionReply.value = null;
      }
      if (!picker.value) return;
      if (target?.closest("[data-reaction-picker],[data-reaction-toggle],[data-emoji-popover]"))
        return;
      picker.value = null;
    }),
  );

  useOnDocument("selectionchange", $(() => syncSelectionReply()));

  useOnDocument(
    "keydown",
    $((event) => {
      if ((event as KeyboardEvent).key !== "Escape") return;
      if (picker.value) picker.value = null;
      if (selectionReply.value) selectionReply.value = null;
    }),
  );

  useOnDocument(
    "scroll",
    $(() => {
      hideSelectionReply();
    }),
    { capture: true },
  );

  useOnDocument(
    "wheel",
    $(() => {
      if (picker.value) picker.value = null;
      hideSelectionReply();
    }),
  );

  useOnDocument(
    "touchmove",
    $(() => {
      if (picker.value) picker.value = null;
      hideSelectionReply();
    }),
  );

  const messageLayout = useMessageLayout();
  const teams = messageLayout.value === "teams";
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
    const width = 304;
    const height = 388;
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
  const mineEmojis = (pickerMessage?.reactions ?? [])
    .filter((r) => r.mine)
    .map((r) => r.emoji);

  const pinnedRow = rows.find((row) => row.message.pinned && !row.message.deleted);
  const typers = props.typingUsers ?? [];
  const typingLabel =
    typers.length === 0
      ? ""
      : typers.length === 1
        ? `${typers[0]!.name} is typing…`
        : typers.length === 2
          ? `${typers[0]!.name} and ${typers[1]!.name} are typing…`
          : `${typers[0]!.name} and ${typers.length - 1} others are typing…`;
  const connection = props.connectionState ?? "connected";

  const jumpToPinned = $(() => {
    const id = pinnedRow?.message.id;
    if (!id) return;
    const el = document.getElementById(`msg-${id}`);
    if (el) {
      const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
      if (!reduce && typeof el.animate === "function") {
        el.animate(
          [
            { backgroundColor: "color-mix(in srgb, var(--accent) 18%, transparent)" },
            { backgroundColor: "transparent" },
          ],
          { duration: 1100, easing: "ease-out" },
        );
      }
    }
  });

  return (
    <>
      {connection !== "connected" && (
        <div
          role="status"
          aria-live="polite"
          data-connection-banner={connection}
          class={cx(
            "flex shrink-0 items-center justify-center gap-2 border-b px-3 py-1.5 text-[11px] font-medium",
            connection === "offline"
              ? "border-[var(--warning-border,var(--border-subtle))] bg-[var(--warning-soft,var(--surface-2))] text-[var(--warning)]"
              : "border-[var(--border-subtle)] bg-[var(--surface-2)] text-[var(--text-secondary)]",
          )}
        >
          {connection === "reconnecting" ? (
            <span
              class="inline-block size-2.5 animate-spin rounded-full border-[1.5px] border-current border-t-transparent"
              aria-hidden="true"
            />
          ) : (
            <Icon name="alert-circle" size={12} aria-hidden="true" />
          )}
          <span>
            {connection === "offline"
              ? "You're offline — showing recent messages"
              : "Reconnecting… new messages may be delayed"}
          </span>
        </div>
      )}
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
            <span class="text-[11px] leading-none font-medium text-[var(--text-secondary)]">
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
            {pinnedRow && (
              <button
                type="button"
                data-pinned-banner
                onClick$={jumpToPinned}
                title="Jump to pinned message"
                class={cx(
                  "mt-2 flex w-full max-w-[520px] items-center gap-2 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-1)] px-2.5 py-1.5 text-left text-[11px] text-[var(--text-secondary)] transition-colors duration-150 hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]",
                  focusRing,
                )}
              >
                <Icon name="pin" size={12} class="shrink-0 text-[var(--accent-text)]" />
                <span class="shrink-0 font-semibold text-[var(--accent-text)]">Pinned</span>
                <span class="min-w-0 flex-1 truncate">
                  {pinnedRow.message.text.replace(/[*_`~#>]/g, "").slice(0, 120) || "Pinned message"}
                </span>
              </button>
            )}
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
                grouped={teams ? false : row.grouped}
                teamSide={
                  teams ? teamSideFor(row.message.authorId, props.currentUserId) : undefined
                }
                teamLabel={
                  teams
                    ? teamLabelFor(teamForUser(row.message.authorId)) ?? undefined
                    : undefined
                }
                pickerOpen={activePicker?.id === row.message.id}
                onTogglePicker$={togglePicker}
                onOpenThread$={props.onOpenThread$}
                onReply$={props.onReply$}
                onReact$={props.onReact$}
                onEdit$={props.onEdit$}
                onDelete$={props.onDelete$}
                onPin$={props.onPin$}
                onCopyLink$={props.onCopyLink$}
                onMention$={props.onMention$}
                onChannel$={props.onChannel$}
                customEmojis={props.customEmojis}
              />
            </div>
          ))}

          {bottomPad > 0 && (
            <div aria-hidden="true" style={{ height: `${bottomPad}px` }} />
          )}
        </div>
      </div>

      {typers.length > 0 && (
        <div
          data-typing-indicator
          aria-live="polite"
          class="flex h-6 shrink-0 items-center gap-1.5 px-4 text-[11px] text-[var(--text-secondary)]"
        >
          <span class="inline-flex items-end gap-0.5" aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                class="inline-block size-1 animate-bounce rounded-full bg-[var(--accent)]"
                style={{ animationDelay: `${i * 0.14}s`, animationDuration: "0.9s" }}
              />
            ))}
          </span>
          <span>{typingLabel}</span>
        </div>
      )}

      {selectionReply.value && (
        <div
          class="fixed z-50"
          style={{
            top: `${selectionReply.value.top}px`,
            left: `${selectionReply.value.left}px`,
            maxWidth: "calc(100vw - 16px)",
          }}
        >
          <button
            type="button"
            data-selection-reply
            aria-label="Reply to selection"
            title="Reply to selection"
            onPointerDown$={(event) => event.preventDefault()}
            onClick$={() => {
              const active = selectionReply.value;
              if (!active) return;
              selectionReply.value = null;
              window.getSelection()?.removeAllRanges();
              props.onReply$?.(active.messageId, active.quote);
            }}
            class={cx(
              "ui-pop-in inline-flex h-8 max-w-full items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--surface-1)] px-3 text-[11.5px] font-semibold text-[var(--text-primary)] shadow-[var(--shadow-2)] transition-colors duration-150 hover:bg-[var(--surface-2)]",
              focusRing,
            )}
          >
            <Icon name="reply" size={13} class="shrink-0 text-[var(--accent-text)]" />
            <span class="truncate">Reply to selection</span>
          </button>
        </div>
      )}

      {activePicker && (
        <ReactionPicker
          messageId={activePicker.id}
          top={activePicker.top}
          left={activePicker.left}
          mineEmojis={mineEmojis}
          onReact$={props.onReact$}
          customEmojis={props.customEmojis}
          onClose$={() => {
            picker.value = null;
          }}
        />
      )}
    </>
  );
});
