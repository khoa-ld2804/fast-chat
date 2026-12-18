import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { focusRing } from "~/components/ui/cx";
import { cx } from "../../primitives";
import { sectionLabel, type ChannelNotifyMode } from "./types";

export interface ChannelSettingsProps {
  roomName: string;
  isDm: boolean;
  roomNoun: string;
  displayName: string;
  notify: ChannelNotifyMode;
  onSetNotify$: QRL<(mode: ChannelNotifyMode) => void>;
  onCopyLink$: QRL<() => void>;
  onInvite$?: QRL<() => void>;
  onLeave$: QRL<() => void>;
}

const NOTIFY_OPTIONS: readonly {
  id: ChannelNotifyMode;
  label: string;
  description: string;
}[] = [
  {
    id: "all",
    label: "All messages",
    description: "Notify for every new message here.",
  },
  {
    id: "mentions",
    label: "Only mentions",
    description: "Just @mentions and replies to you.",
  },
  {
    id: "none",
    label: "Muted",
    description: "No notifications. Unread counts still appear.",
  },
];

export const ChannelSettings = component$<ChannelSettingsProps>((props) => {
  return (
    <div class="flex flex-col gap-5">
      <section aria-labelledby="channel-notify-label">
        <span id="channel-notify-label" class={sectionLabel}>
          Notifications
        </span>
        <div class="mt-2.5 flex flex-col gap-2" role="radiogroup" aria-labelledby="channel-notify-label">
          {NOTIFY_OPTIONS.map((option) => {
            const active = props.notify === option.id;
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick$={() => props.onSetNotify$(option.id)}
                class={cx(
                  `flex items-start gap-3 rounded-[var(--radius-md)] border px-3 py-2.5 text-left transition-colors duration-150 ${focusRing}`,
                  active
                    ? "border-[var(--accent-border)] bg-[var(--accent-soft)]"
                    : "border-[var(--border-subtle)] bg-[var(--surface-0)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-2)]",
                )}
              >
                <span
                  aria-hidden="true"
                  class={cx(
                    "mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border",
                    active
                      ? "border-[var(--accent-text)] text-[var(--accent-text)]"
                      : "border-[var(--border-strong)] text-transparent",
                  )}
                >
                  <span class="size-2 rounded-full bg-current" />
                </span>
                <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span
                    class={cx(
                      "text-[12.5px] leading-tight font-semibold",
                      active ? "text-[var(--accent-text)]" : "text-[var(--text-primary)]",
                    )}
                  >
                    {option.label}
                  </span>
                  <span class="text-[11px] leading-snug text-[var(--text-secondary)]">
                    {option.description}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="channel-share-label" class="border-t border-[var(--border-subtle)] pt-4">
        <span id="channel-share-label" class={sectionLabel}>
          Share
        </span>
        <button
          type="button"
          onClick$={() => props.onCopyLink$()}
          class={`mt-2.5 flex w-full items-center gap-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3 py-2.5 text-left transition-colors duration-150 hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] ${focusRing}`}
        >
          <Icon name="copy" size={14} class="shrink-0 text-[var(--accent-text)]" />
          <span class="flex min-w-0 flex-1 flex-col">
            <span class="text-[12.5px] leading-tight font-semibold text-[var(--text-primary)]">
              Copy {props.roomNoun} link
            </span>
            <span class="mt-0.5 truncate font-mono text-[10px] text-[var(--text-secondary)]">
              {props.displayName}
            </span>
          </span>
          <Icon name="chevron-right" size={13} class="shrink-0 text-[var(--text-tertiary)]" />
        </button>
        {props.onInvite$ && (
          <button
            type="button"
            onClick$={() => props.onInvite$?.()}
            class={`mt-1.5 flex w-full items-center gap-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3 py-2.5 text-left transition-colors duration-150 hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] ${focusRing}`}
          >
            <Icon name="user-plus" size={14} class="shrink-0 text-[var(--accent-text)]" />
            <span class="flex min-w-0 flex-1 flex-col">
              <span class="text-[12.5px] leading-tight font-semibold text-[var(--text-primary)]">
                Invite people
              </span>
              <span class="mt-0.5 truncate text-[10.5px] text-[var(--text-secondary)]">
                Copy an invite link or pick members
              </span>
            </span>
            <Icon name="chevron-right" size={13} class="shrink-0 text-[var(--text-tertiary)]" />
          </button>
        )}
      </section>

      <section aria-labelledby="channel-danger-label" class="border-t border-[var(--border-subtle)] pt-4">
        <span id="channel-danger-label" class={sectionLabel}>
          {props.isDm ? "Conversation" : "Membership"}
        </span>
        <p class="mt-2 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
          {props.isDm
            ? "Close this conversation to hide it from your direct messages list."
            : `Leave #${props.roomName}. You will stop receiving updates from this channel.`}
        </p>
        <button
          type="button"
          onClick$={() => props.onLeave$()}
          class={`mt-2.5 inline-flex h-9 items-center gap-2 rounded-full border border-[var(--danger)] bg-[var(--surface-0)] px-4 text-[12px] font-semibold text-[var(--danger)] transition-colors duration-150 hover:bg-[var(--danger-soft)] ${focusRing}`}
        >
          <Icon name={props.isDm ? "x" : "log-out"} size={13} />
          {props.isDm ? "Close conversation" : "Leave channel"}
        </button>
      </section>
    </div>
  );
});
