import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import {
  IconButton,
  PresenceDot,
  cx,
  presenceLabel,
  type ChatRoomKind,
  type PresenceState,
} from "./primitives";

export interface ChatHeaderProps {
  name: string;
  kind: ChatRoomKind;
  topic?: string;
  memberCount?: number;
  pinnedCount: number;
  threadOpen: boolean;
  detailsOpen: boolean;
  dmPresence?: PresenceState;
  onToggleThreads$: QRL<() => void>;
  onToggleDetails$: QRL<() => void>;
  onOpenSearch$: QRL<() => void>;
  /** Mobile-only menu trigger that opens the workspace sidebar drawer. */
  onOpenSidebar$?: QRL<() => void>;
}

export const ChatHeader = component$<ChatHeaderProps>((props) => {
  const { onToggleThreads$, onToggleDetails$, onOpenSearch$ } = props;
  const icon = props.kind === "dm" ? "at-sign" : props.kind === "voice" ? "volume-2" : "hash";

  return (
    <header class="flex h-[var(--header-h)] shrink-0 items-center gap-1.5 border-b border-[var(--border-subtle)] bg-transparent px-2.5 sm:gap-3 sm:px-4">
      {props.onOpenSidebar$ && (
        <button
          type="button"
          title="Open navigation"
          aria-label="Open navigation"
          onClick$={() => props.onOpenSidebar$?.()}
          class="-ml-1 inline-flex size-10 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] md:hidden"
        >
          <Icon name="menu" size={18} />
        </button>
      )}

      <div class="flex min-w-0 flex-1 items-center gap-2 sm:gap-2.5">
        <div class="flex min-w-0 shrink items-center gap-1.5 sm:gap-2 md:shrink-0">
          <Icon name={icon} size={15} class="shrink-0 text-[var(--accent-text)]" />
          <h1 class="m-0 truncate font-display text-[16px] font-bold leading-none tracking-[-0.03em] text-[var(--text-primary)] sm:text-[19px]">
            {props.name}
          </h1>
        </div>

        <span class="hidden h-4 w-px shrink-0 bg-[var(--border-strong)] sm:block" aria-hidden="true" />

        {props.kind === "dm" ? (
          <div class="hidden min-w-0 flex-1 items-center gap-2 text-[12px] text-[var(--text-tertiary)] md:flex">
            <span class="flex shrink-0 items-center gap-1.5">
              <PresenceDot presence={props.dmPresence ?? "offline"} />
              <span>{presenceLabel(props.dmPresence ?? "offline")}</span>
            </span>
            {props.topic && <span class="hidden min-w-0 truncate md:inline">· {props.topic}</span>}
          </div>
        ) : (
          <p class="m-0 hidden min-w-0 flex-1 truncate text-[12px] leading-none text-[var(--text-secondary)] md:block">
            {props.topic}
          </p>
        )}
      </div>

      <div class="flex shrink-0 items-center gap-0.5 sm:gap-1">
        {typeof props.memberCount === "number" && (
          <span class="mr-2 hidden items-center gap-1.5 font-mono text-[10.5px] tabular-nums leading-none text-[var(--text-tertiary)] lg:inline-flex">
            <Icon name="users" size={13} />
            {props.memberCount}
          </span>
        )}

        {props.pinnedCount > 0 && (
          <span
            title={`${props.pinnedCount} pinned ${props.pinnedCount === 1 ? "message" : "messages"}`}
            class="mr-1 hidden h-8 items-center gap-1.5 px-1.5 font-mono text-[10.5px] tabular-nums leading-none text-[var(--text-tertiary)] sm:inline-flex"
          >
            <Icon name="pin" size={13} />
            {props.pinnedCount}
          </span>
        )}

        <button
          type="button"
          title={props.threadOpen ? "Close threads" : "Open threads"}
          aria-label={props.threadOpen ? "Close threads" : "Open threads"}
          aria-pressed={props.threadOpen}
          onClick$={() => onToggleThreads$()}
          class={cx(
            "inline-flex size-8 items-center justify-center gap-1.5 rounded-full border text-[11.5px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] sm:h-7 sm:w-auto sm:justify-start sm:px-2.5",
            props.threadOpen
              ? "border-[var(--accent-border)] bg-[var(--accent-soft)] font-semibold text-[var(--accent-text)]"
              : "border-transparent text-[var(--text-secondary)] hover:border-[var(--border-subtle)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
          )}
        >
          <Icon
            name="message-square"
            size={14}
            class={props.threadOpen ? "text-[var(--accent-text)]" : "text-[var(--text-tertiary)]"}
          />
          <span class="hidden sm:inline">Threads</span>
        </button>

        <IconButton name="search" label="Search messages" size={15} onClick$={() => onOpenSearch$()} />
        <IconButton
          name="panel-right"
          label={props.detailsOpen ? "Close channel details" : "Open channel details"}
          size={15}
          active={props.detailsOpen}
          onClick$={() => onToggleDetails$()}
        />
        <div class="mx-0.5 h-4 w-px bg-[var(--border-subtle)]" aria-hidden="true" />
        <IconButton
          name="more-horizontal"
          label="Channel options"
          size={15}
          active={props.detailsOpen}
          onClick$={() => onToggleDetails$()}
        />
      </div>
    </header>
  );
});
