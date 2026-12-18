import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { GradientMark } from "~/components/ui/GradientMark";
import { Kbd, type ChatRoomKind } from "./primitives";

export interface EmptyStateRoom {
  id: string;
  name: string;
  kind: ChatRoomKind;
  unread?: number;
}

export interface EmptyStateViewProps {
  primaryRoom?: EmptyStateRoom;
  dmRoom?: EmptyStateRoom;
  recentRooms: EmptyStateRoom[];
  onOpenRoom$: QRL<(roomId: string) => void>;
  onOpenSearch$: QRL<() => void>;
}

const kindMeta: Record<
  ChatRoomKind,
  { icon: "hash" | "at-sign" | "volume-2" | "message-square" | "file-text"; label: string }
> = {
  text: { icon: "hash", label: "Channel" },
  dm: { icon: "at-sign", label: "Direct message" },
  voice: { icon: "volume-2", label: "Voice room" },
  forum: { icon: "message-square", label: "Forum" },
  document: { icon: "file-text", label: "Document" },
};

const capLabel = "text-[12px] leading-none font-semibold text-[var(--text-primary)]";

export const EmptyStateView = component$<EmptyStateViewProps>((props) => {
  const { primaryRoom, dmRoom, recentRooms, onOpenRoom$, onOpenSearch$ } = props;
  return (
    <div class="flex min-h-0 min-w-0 flex-1 overflow-y-auto bg-[var(--surface-0)] px-5 py-6 [scrollbar-width:thin] sm:px-8 sm:py-8 max-md:px-3.5 max-md:py-4">
      <div class="m-auto w-full max-w-[620px]">
        <div class="overflow-hidden rounded-[var(--radius-2xl)] border border-[var(--border-strong)] bg-[var(--surface-1)]">
          <div class="border-b border-[var(--border-subtle)] px-6 pb-7 pt-7 sm:px-9 sm:pb-8 sm:pt-8 max-md:px-4 max-md:pb-5 max-md:pt-5">
            <div class="text-center">
              <div class="flex justify-center">
                <GradientMark rule />
              </div>
              <h1 class="mt-4 font-display text-[38px] font-bold leading-[0.98] tracking-[-0.045em] text-[var(--text-primary)] sm:text-[46px] max-md:mt-3 max-md:text-[31px]">
                No conversation selected.
              </h1>
              <p class="mx-auto mt-3.5 max-w-[46ch] text-[13.5px] leading-relaxed text-[var(--text-secondary)] max-md:mt-2.5 max-md:text-[13px]">
                Choose a room or a person from the left, or begin somewhere new. Unread threads will be waiting where
                you left them.
              </p>
            </div>

            <div class="relative mt-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-3 max-md:mt-5 max-md:gap-x-3 max-md:gap-y-2.5">
              {primaryRoom && (
                <button
                  type="button"
                  onClick$={() => onOpenRoom$(primaryRoom.id)}
                  class="inline-flex h-10 items-center gap-2 rounded-full bg-[var(--accent)] px-5 text-[13px] font-semibold text-[var(--text-on-accent)] transition-colors duration-150 hover:bg-[var(--accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                >
                  Open #{primaryRoom.name}
                  <Icon name="chevron-right" size={13} />
                </button>
              )}
              <button
                type="button"
                onClick$={() => onOpenSearch$()}
                class="inline-flex h-10 items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-0)] px-4 text-[12.5px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
              >
                <Icon name="search" size={13} class="text-[var(--accent-text)]" />
                Search messages
                <Kbd class="ml-0.5 border-transparent">⌘K</Kbd>
              </button>
              {dmRoom && (
                <button
                  type="button"
                  onClick$={() => onOpenRoom$(dmRoom.id)}
                  class="inline-flex h-10 items-center gap-2 rounded-full px-3 text-[12.5px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                >
                  Message {dmRoom.name}
                </button>
              )}
            </div>
          </div>

          <div class="px-6 py-6 sm:px-9 sm:py-7 max-md:px-4 max-md:py-5">
            {recentRooms.length > 0 && (
              <section aria-label="Recent conversations">
                <div class="flex items-center justify-between gap-3 pb-3">
                  <h2 class={capLabel}>Jump back in</h2>
                  <span class="inline-flex h-5 min-w-5 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-0)] px-1.5 font-mono text-[10px] font-medium tabular-nums text-[var(--text-secondary)]">
                    {String(recentRooms.length).padStart(2, "0")}
                  </span>
                </div>
                <div class="grid gap-2.5 max-md:gap-2 sm:grid-cols-2">
                  {recentRooms.map((room) => {
                    const meta = kindMeta[room.kind];
                    return (
                      <button
                        key={room.id}
                        type="button"
                        onClick$={() => onOpenRoom$(room.id)}
                        class="group flex h-[58px] items-center gap-3 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3.5 text-left transition-colors duration-150 hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--focus-ring)] max-md:h-[52px]"
                      >
                        <Icon
                          name={meta.icon}
                          size={13}
                          class="shrink-0 text-[var(--text-tertiary)] transition-colors duration-150 group-hover:text-[var(--accent-text)]"
                        />
                        <span class="min-w-0 flex-1">
                          <span class="block truncate font-display text-[16.5px] font-semibold leading-tight tracking-[-0.02em] text-[var(--text-primary)]">
                            {room.name}
                          </span>
                          <span class="mt-0.5 block text-[11px] leading-tight text-[var(--text-tertiary)]">
                            {meta.label}
                          </span>
                        </span>
                        {(room.unread ?? 0) > 0 && (
                          <span class="size-1.5 shrink-0 rounded-full bg-[var(--accent)]" aria-label="Unread" />
                        )}
                        <Icon
                          name="chevron-right"
                          size={13}
                          class="shrink-0 text-[var(--text-tertiary)] opacity-0 transition-opacity duration-150 group-hover:opacity-100"
                        />
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            <section class={recentRooms.length > 0 ? "mt-7 max-md:mt-5" : ""} aria-label="Keyboard shortcuts">
              <div class="pb-2">
                <h2 class={capLabel}>Keyboard</h2>
              </div>
              <dl class="m-0">
                <div class="flex items-center justify-between gap-3 border-t border-[var(--border-subtle)] py-2.5">
                  <dt class="text-[12px] text-[var(--text-secondary)]">Search messages</dt>
                  <dd class="m-0 flex items-center gap-1">
                    <Kbd>⌘K</Kbd>
                  </dd>
                </div>
                <div class="flex items-center justify-between gap-3 border-t border-[var(--border-subtle)] py-2.5">
                  <dt class="text-[12px] text-[var(--text-secondary)]">Close a panel or dialog</dt>
                  <dd class="m-0 flex items-center gap-1">
                    <Kbd>Esc</Kbd>
                  </dd>
                </div>
                <div class="flex items-center justify-between gap-3 border-t border-[var(--border-subtle)] py-2.5">
                  <dt class="text-[12px] text-[var(--text-secondary)]">Send a message</dt>
                  <dd class="m-0 flex items-center gap-1.5">
                    <Kbd>Enter</Kbd>
                    <span class="hidden text-[11px] text-[var(--text-tertiary)] sm:inline">
                      Shift + Enter for a new line
                    </span>
                  </dd>
                </div>
              </dl>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
});
