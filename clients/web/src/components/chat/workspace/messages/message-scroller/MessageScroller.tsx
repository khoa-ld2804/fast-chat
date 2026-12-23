/* Windowed message list container: scroll/measurement lifecycle and composition. */
import {
  $,
  component$,
  useOnDocument,
  useSignal,
  useVisibleTask$,
} from "@qwik.dev/core";
import { useMessageLayout } from "~/data/appearance/design";
import { ReactionPicker } from "../ReactionPicker";
import { ConnectionStatusBanner } from "./ConnectionStatusBanner";
import { computeMessageWindow } from "./messageLayout";
import { MessageListRow } from "./MessageListRow";
import { RoomHeaderContent } from "./RoomHeaderContent";
import { SelectionReplyPopover } from "./SelectionReplyPopover";
import {
  messageElementFor,
  selectionQuote,
  selectionReplyPosition,
  type SelectionReply,
} from "./selectionReply";
import type { MessageScrollerProps } from "./types";
import { TypingIndicator } from "./TypingIndicator";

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
    const { top, left } = selectionReplyPosition(rect);
    selectionReply.value = {
      messageId,
      quote,
      top,
      left,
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
  const { topPad, bottomPad, visible } = computeMessageWindow({
    rows,
    measured: heights.value,
    anchor: props.anchor,
    scrollTop: scrollTop.value,
    ready: ready.value,
    viewportH: viewportH.value,
  });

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
        <ConnectionStatusBanner connection={connection} />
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
            <RoomHeaderContent
              eyebrow={props.eyebrow}
              roomName={props.roomName}
              roomKind={props.roomKind}
              icon={props.icon}
              topic={props.topic}
              pinnedRow={pinnedRow}
              onJumpToPinned$={jumpToPinned}
            />
          </div>

          {topPad > 0 && (
            <div aria-hidden="true" style={{ height: `${topPad}px` }} />
          )}

          {visible.map((row) => (
            <MessageListRow
              key={row.message.id}
              row={row}
              currentUserId={props.currentUserId}
              teams={teams}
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
          ))}

          {bottomPad > 0 && (
            <div aria-hidden="true" style={{ height: `${bottomPad}px` }} />
          )}
        </div>
      </div>

      {typers.length > 0 && <TypingIndicator typingUsers={typers} />}

      {selectionReply.value && (
        <SelectionReplyPopover
          selection={selectionReply.value}
          onReply$={props.onReply$}
          onDismiss$={hideSelectionReply}
        />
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
