import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx } from "~/components/ui/cx";
import { PRESENCE_OPTIONS, type PresenceStatus } from "~/core/settings";
import { presenceDot } from "~/components/settings/presence";

export interface ProfileStatusListProps {
  presence: PresenceStatus;
  onSelect$: QRL<(presence: PresenceStatus) => void>;
}

/** Presence radio grid inside the profile menu (Online / Away / DND / Invisible). */
export const ProfileStatusList = component$<ProfileStatusListProps>((props) => (
  <div role="group" aria-label="Presence" class="mt-1.5 grid grid-cols-2 gap-1">
    {PRESENCE_OPTIONS.map((option) => {
      const active = props.presence === option.id;
      return (
        <button
          key={option.id}
          type="button"
          role="menuitemradio"
          aria-checked={active}
          title={option.hint}
          onClick$={() => props.onSelect$(option.id)}
          class={cx(
            "inline-flex h-7 items-center gap-1.5 rounded-[var(--radius-sm)] border px-2 text-left text-[11.5px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
            active
              ? "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
              : "border-[var(--border-subtle)] bg-[var(--surface-0)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]",
          )}
        >
          <span
            aria-hidden="true"
            class={cx("size-1.5 shrink-0 rounded-full", presenceDot[option.id])}
          />
          <span class="truncate">{option.label}</span>
          {active ? (
            <Icon name="check" size={10} strokeWidth={2.5} class="ml-auto shrink-0" />
          ) : null}
        </button>
      );
    })}
  </div>
));
