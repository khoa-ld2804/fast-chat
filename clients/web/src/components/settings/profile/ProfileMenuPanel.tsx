import { component$, useSignal, useVisibleTask$, type QRL } from "@qwik.dev/core";
import { Icon, type IconName } from "~/components/Icon";
import { Avatar } from "~/components/ui/Avatar";
import { cx } from "~/components/ui/cx";
import { avatarPresence } from "~/components/settings/presence";
import type { SettingsSectionId } from "~/components/settings/sections";
import type { PresenceStatus } from "~/core/settings";
import type { Tone } from "~/components/chat/primitives";
import { ProfileStatusList } from "./ProfileStatusList";

export type NoteTone = "muted" | "ok" | "error";

export interface ProfileMenuPanelProps {
  drawer?: boolean;
  closing: boolean;
  displayName: string;
  handle: string;
  statusNote: string;
  presence: PresenceStatus;
  tone?: Tone;
  note: string;
  noteTone: NoteTone;
  onSetPresence$: QRL<(presence: PresenceStatus) => void>;
  onOpenSection$: QRL<(section: SettingsSectionId) => void>;
  onMockSwitch$: QRL<() => void>;
  onCopyHandle$: QRL<() => void>;
  onSignOut$: QRL<() => void>;
}

const menuItem =
  "flex w-full items-center gap-2.5 rounded-[var(--radius-sm)] px-2.5 py-2 text-left text-[12.5px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]";

interface MenuItemDef {
  id: string;
  label: string;
  icon: IconName;
  section?: SettingsSectionId;
}

const ITEMS: readonly MenuItemDef[] = [
  { id: "edit-profile", label: "Edit profile", icon: "edit", section: "account" },
  { id: "account", label: "Account settings", icon: "settings", section: "account" },
  { id: "preferences", label: "Preferences", icon: "sliders", section: "appearance" },
];

/** Floating profile menu (or bottom sheet in the mobile drawer). */
export const ProfileMenuPanel = component$<ProfileMenuPanelProps>((props) => {
  const panelRef = useSignal<HTMLDivElement>();

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(() => {
    panelRef.value?.focus();
  });

  return (
    <div
      ref={panelRef}
      role="menu"
      aria-label="Profile and account"
      tabIndex={-1}
      class={cx(
        "ui-pop-in z-[65] overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface-1)] shadow-[var(--shadow-2)] focus:outline-none",
        props.closing && "ui-fade-out",
        props.drawer
          ? "fixed inset-x-3 bottom-3 w-auto pb-[env(safe-area-inset-bottom)]"
          : "absolute bottom-[calc(100%+10px)] left-[-4px] w-[250px] max-w-[calc(100vw-24px)]",
      )}
    >
      <div class="flex items-center gap-3 border-b border-[var(--border-subtle)] bg-[var(--surface-0)] px-3.5 py-3">
        <Avatar
          name={props.displayName}
          tone={props.tone ?? "accent"}
          size={36}
          presence={avatarPresence(props.presence)}
          presenceRing="ring-[var(--surface-0)]"
        />
        <div class="min-w-0">
          <div class="truncate text-[13px] font-semibold leading-tight text-[var(--text-primary)]">
            {props.displayName}
          </div>
          <div class="mt-0.5 truncate font-mono text-[11px] text-[var(--text-secondary)]">
            @{props.handle}
          </div>
          {props.statusNote ? (
            <div class="mt-0.5 truncate text-[11px] text-[var(--text-tertiary)]">
              {props.statusNote}
            </div>
          ) : null}
        </div>
      </div>

      <div class="border-b border-[var(--border-subtle)] px-3 py-2.5">
        <div class="px-0.5 text-[11px] font-semibold text-[var(--text-secondary)]">Status</div>
        <ProfileStatusList presence={props.presence} onSelect$={props.onSetPresence$} />
      </div>

      <div class="flex flex-col gap-0.5 p-1.5">
        {ITEMS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="menuitem"
            onClick$={() => props.onOpenSection$(item.section ?? "account")}
            class={cx(menuItem, "text-[var(--text-primary)] hover:bg-[var(--surface-2)]")}
          >
            <Icon name={item.icon} size={14} class="shrink-0 text-[var(--text-tertiary)]" />
            <span class="flex-1 truncate">{item.label}</span>
          </button>
        ))}
        <button
          type="button"
          role="menuitem"
          title="Switch workspace or account"
          onClick$={() => props.onMockSwitch$()}
          class={cx(menuItem, "text-[var(--text-primary)] hover:bg-[var(--surface-2)]")}
        >
          <Icon name="users" size={14} class="shrink-0 text-[var(--text-tertiary)]" />
          <span class="flex-1 truncate">Switch workspace or account</span>
          <span class="shrink-0 rounded-full bg-[var(--surface-2)] px-1.5 py-0.5 font-mono text-[9px] text-[var(--text-tertiary)]">
            mock
          </span>
        </button>
        <button
          type="button"
          role="menuitem"
          onClick$={() => props.onCopyHandle$()}
          class={cx(menuItem, "text-[var(--text-primary)] hover:bg-[var(--surface-2)]")}
        >
          <Icon name="copy" size={14} class="shrink-0 text-[var(--text-tertiary)]" />
          <span class="flex-1 truncate">Copy handle</span>
          <span class="shrink-0 font-mono text-[10.5px] text-[var(--text-tertiary)]">
            @{props.handle}
          </span>
        </button>
      </div>

      {props.note ? (
        <p
          role="status"
          aria-live="polite"
          class={cx(
            "m-0 border-t border-[var(--border-subtle)] px-3.5 py-2 text-[11px] leading-snug",
            props.noteTone === "ok"
              ? "text-[var(--success)]"
              : props.noteTone === "error"
                ? "text-[var(--danger)]"
                : "text-[var(--text-secondary)]",
          )}
        >
          {props.note}
        </p>
      ) : null}

      <div class="border-t border-[var(--border-subtle)] p-1.5">
        <button
          type="button"
          role="menuitem"
          onClick$={() => props.onSignOut$()}
          class={cx(menuItem, "text-[var(--danger)] hover:bg-[var(--danger-soft)]")}
        >
          <Icon name="log-out" size={14} class="shrink-0" />
          <span class="flex-1 truncate">Sign out</span>
        </button>
      </div>
    </div>
  );
});
