import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { ProfileMenu, SettingsGear, type SettingsSectionId } from "~/preview-settings";
import { cx, type ChatUser } from "../../primitives";

export interface SidebarFooterProps {
  currentUser: ChatUser;
  drawer?: boolean;
  micMuted: boolean;
  deafened: boolean;
  onToggleMic$: QRL<() => void>;
  onToggleDeafen$: QRL<() => void>;
  onOpenSettings$: QRL<(section?: SettingsSectionId) => void>;
  onSignOut$: QRL<() => void>;
  onToast$?: QRL<(message: string) => void>;
  onOpenWorkspaces$?: QRL<() => void>;
  onPresenceChange$?: QRL<(presence: ChatUser["presence"], statusNote: string) => void>;
}

/** User footer: profile menu, microphone mute and audio deafen controls. */
export const SidebarFooter = component$<SidebarFooterProps>((props) => {
  const { onToggleMic$, onToggleDeafen$ } = props;

  return (
    <div
      class={cx(
        "mx-1.5 mb-1.5 flex shrink-0 items-center gap-1 border-t border-[var(--border-subtle)] px-2 pt-1",
        props.drawer ? "h-[56px]" : "h-[48px]",
      )}
    >
      <ProfileMenu
        currentUser={props.currentUser}
        drawer={props.drawer}
        micMuted={props.micMuted}
        onOpenSettings$={props.onOpenSettings$}
        onSignOut$={props.onSignOut$}
        onOpenWorkspaces$={props.onOpenWorkspaces$}
        onPresenceChange$={props.onPresenceChange$}
        onToast$={props.onToast$}
      />

      <button
        type="button"
        title={props.micMuted ? "Unmute microphone" : "Mute microphone"}
        aria-label={props.micMuted ? "Unmute microphone" : "Mute microphone"}
        aria-pressed={props.micMuted}
        onClick$={() => onToggleMic$()}
        class={cx(
          "relative inline-flex shrink-0 items-center justify-center rounded-[var(--radius-sm)] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
          props.drawer ? "size-10" : "size-7",
          props.micMuted
            ? "bg-[var(--surface-2)] text-[var(--text-primary)]"
            : "text-[var(--text-tertiary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
        )}
      >
        <Icon name={props.micMuted ? "mic-off" : "mic"} size={15} />
      </button>

      <button
        type="button"
        title={props.deafened ? "Undeafen" : "Deafen"}
        aria-label={props.deafened ? "Undeafen" : "Deafen"}
        aria-pressed={props.deafened}
        onClick$={() => onToggleDeafen$()}
        class={cx(
          "relative inline-flex shrink-0 items-center justify-center rounded-[var(--radius-sm)] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
          props.drawer ? "size-10" : "size-7",
          props.deafened
            ? "bg-[var(--surface-2)] text-[var(--text-primary)]"
            : "text-[var(--text-tertiary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
        )}
      >
        <Icon name="headphones" size={15} />
        {props.deafened && (
          <span
            class="pointer-events-none absolute left-1/2 top-1/2 h-[1.5px] w-[17px] -translate-x-1/2 -translate-y-1/2 rotate-[-45deg] rounded-full bg-[var(--accent)]"
            aria-hidden="true"
          />
        )}
      </button>

      <SettingsGear drawer={props.drawer} onOpenSettings$={props.onOpenSettings$} />
    </div>
  );
});
