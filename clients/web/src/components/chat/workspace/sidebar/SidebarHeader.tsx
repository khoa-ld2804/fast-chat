import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Kbd, cx } from "../../primitives";

export interface SidebarMastheadProps {
  workspaceName: string;
  drawer?: boolean;
  onClose$?: QRL<() => void>;
  onOpenSearch$: QRL<() => void>;
  threadCount: number;
  mentionCount: number;
  threadActive: boolean;
  onOpenThreads$: QRL<() => void>;
  onOpenMentions$: QRL<() => void>;
  onOpenWorkspaces$?: QRL<() => void>;
  onBrowseChannels$?: QRL<() => void>;
  onCreateChannel$?: QRL<() => void>;
  onCreateDm$?: QRL<() => void>;
}

/** Workspace masthead, quiet search trigger and the Threads/Mentions shortcuts. */
export const SidebarHeader = component$<SidebarMastheadProps>((props) => {
  const { onOpenSearch$, onOpenThreads$, onOpenMentions$ } = props;
  const initial = props.workspaceName.trim().slice(0, 1).toUpperCase() || "C";

  return (
    <>
      {/* Masthead */}
      <div class="flex h-[var(--header-h)] shrink-0 items-center px-3">
        <button
          type="button"
          title={`${props.workspaceName} workspace — switch or create`}
          aria-label={`${props.workspaceName} workspace menu`}
          aria-haspopup="dialog"
          onClick$={() => props.onOpenWorkspaces$?.()}
          class={cx(
            "flex min-w-0 flex-1 items-center gap-3 rounded-[var(--radius-sm)] py-1 text-left transition-colors duration-150 hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
            props.drawer && "min-h-10",
          )}
        >
          <span
            class="grid size-8 shrink-0 place-items-center rounded-[9px] bg-[var(--accent)] font-display text-[16px] font-bold leading-none text-[var(--text-on-accent)]"
            aria-hidden="true"
          >
            {initial}
          </span>
          <span class="min-w-0 flex-1">
            <span class="block text-[9px] font-semibold uppercase leading-none tracking-[0.14em] text-[var(--text-tertiary)]">
              Workspace
            </span>
            <span class="mt-0.5 flex items-center gap-1.5 font-display text-[16px] font-bold leading-none tracking-[-0.02em] text-[var(--text-primary)]">
              <span class="truncate">{props.workspaceName}</span>
              <Icon name="chevron-down" size={12} class="shrink-0 text-[var(--text-tertiary)]" />
            </span>
          </span>
        </button>
        {props.onClose$ && (
          <button
            type="button"
            title="Close navigation"
            aria-label="Close navigation"
            onClick$={() => props.onClose$?.()}
            class="ml-1 inline-flex size-10 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          >
            <Icon name="x" size={17} />
          </button>
        )}
      </div>

      {/* Quiet search trigger */}
      <div class="px-3">
        <button
          type="button"
          onClick$={() => onOpenSearch$()}
          class={cx(
            "flex w-full items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-2.5 text-left text-[12px] text-[var(--text-tertiary)] transition-colors duration-150 hover:border-[var(--accent-border)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
            props.drawer ? "h-10" : "h-8",
          )}
        >
          <Icon name="search" size={14} class="shrink-0" />
          <span class="flex-1">Search</span>
          <Kbd class="border-transparent px-0">⌘K</Kbd>
        </button>
      </div>

      {(props.onBrowseChannels$ || props.onCreateChannel$ || props.onCreateDm$) && (
        <div class="mt-2 flex items-center gap-1 px-3">
          <button
            type="button"
            onClick$={() => props.onBrowseChannels$?.()}
            aria-haspopup="dialog"
            class={cx(
              "flex min-w-0 flex-1 items-center gap-1.5 rounded-[var(--radius-sm)] border border-transparent px-1.5 text-left text-[11.5px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:border-[var(--border-subtle)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
              props.drawer ? "h-9" : "h-7",
            )}
          >
            <Icon name="list-filter" size={13} class="shrink-0 text-[var(--text-tertiary)]" />
            <span class="min-w-0 flex-1 truncate">Browse channels</span>
          </button>
          <button
            type="button"
            title="Create channel"
            aria-label="Create channel"
            aria-haspopup="dialog"
            onClick$={() => props.onCreateChannel$?.()}
            class={cx(
              "inline-flex shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
              props.drawer ? "size-9" : "size-7",
            )}
          >
            <Icon name="plus" size={14} />
          </button>
          <button
            type="button"
            title="New direct message"
            aria-label="New direct message"
            aria-haspopup="dialog"
            onClick$={() => props.onCreateDm$?.()}
            class={cx(
              "inline-flex shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
              props.drawer ? "size-9" : "size-7",
            )}
          >
            <Icon name="message-square" size={13} />
          </button>
        </div>
      )}

      {/* Compact quick nav */}
      <nav aria-label="Shortcuts" class="mt-1.5 px-1.5">
        <button
          type="button"
          onClick$={() => onOpenThreads$()}
          class={cx(
            "flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2.5 text-[12.5px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]",
            props.drawer ? "h-10" : "h-7",
            props.threadActive
              ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent-text)]"
              : "text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
          )}
        >
          <Icon
            name="message-square"
            size={14}
            class={props.threadActive ? "text-[var(--accent-text)]" : "text-[var(--text-tertiary)]"}
          />
          <span class={cx("flex-1 text-left", props.threadActive && "font-medium")}>Threads</span>
          {props.threadCount > 0 && (
            <span class="font-mono text-[10px] tabular-nums text-[var(--text-tertiary)]">{props.threadCount}</span>
          )}
        </button>
        <button
          type="button"
          onClick$={() => onOpenMentions$()}
          class={cx(
            "flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2.5 text-[12.5px] text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]",
            props.drawer ? "h-10" : "h-7",
          )}
        >
          <Icon name="at-sign" size={14} class="text-[var(--text-tertiary)]" />
          <span class="flex-1 text-left">Mentions</span>
          {props.mentionCount > 0 && (
            <span class="inline-flex items-center gap-1.5 font-mono text-[10px] tabular-nums text-[var(--accent-text)]">
              <span class="size-1 rounded-full bg-[var(--accent)]" aria-hidden="true" />
              {props.mentionCount}
            </span>
          )}
        </button>
        <a
          href="/projects/"
          class={cx(
            "flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2.5 text-[12.5px] text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]",
            props.drawer ? "h-10" : "h-7",
          )}
        >
          <Icon name="folder" size={14} class="text-[var(--text-tertiary)]" />
          <span class="flex-1 text-left">Projects</span>
        </a>
      </nav>
    </>
  );
});
