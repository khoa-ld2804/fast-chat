import {
  $,
  component$,
  useOnDocument,
  useSignal,
  useVisibleTask$,
  type QRL,
} from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Avatar } from "~/components/ui/Avatar";
import { cx } from "~/components/ui/cx";
import { avatarPresence } from "~/components/settings/presence";
import { FADE_MS, prefersReducedMotion } from "~/components/settings/reduced-motion";
import {
  PRESENCE_LABELS,
  type PresenceStatus,
} from "~/core/settings";
import { updateSettings, useSettings } from "~/data/settings/qwik";
import type { ChatUser } from "~/components/chat/primitives";
import type { SettingsSectionId } from "./sections";
import { ProfileMenuPanel, type NoteTone } from "./profile/ProfileMenuPanel";

export interface ProfileMenuProps {
  currentUser: ChatUser;
  /** Rendered inside the mobile off-canvas drawer: menu becomes a bottom sheet. */
  drawer?: boolean;
  micMuted?: boolean;
  onOpenSettings$: QRL<(section?: SettingsSectionId) => void>;
  onSignOut$: QRL<() => void>;
  onToast$?: QRL<(message: string) => void>;
  /** Workspace switcher dialog (falls back to local note when omitted). */
  onOpenWorkspaces$?: QRL<() => void>;
  /** Mirrors presence into the live workspace directory. */
  onPresenceChange$?: QRL<(presence: PresenceStatus, statusNote: string) => void>;
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* Fall through to the legacy path. */
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

/** Profile trigger + account menu (presence/status, profile, account, preferences, copy handle, sign out). */
export const ProfileMenu = component$<ProfileMenuProps>((props) => {
  const open = useSignal(false);
  const rootRef = useSignal<HTMLDivElement>();
  const triggerRef = useSignal<HTMLButtonElement>();
  const note = useSignal("");
  const noteTone = useSignal<NoteTone>("muted");
  const closing = useSignal(false);
  const closeTimer = useSignal<number | null>(null);
  const settings = useSettings();

  const dismissNow = $(() => {
    if (closeTimer.value !== null) {
      window.clearTimeout(closeTimer.value);
      closeTimer.value = null;
    }
    closing.value = false;
    open.value = false;
    note.value = "";
  });

  const close = $(() => {
    if (!open.value || closing.value) return;
    if (prefersReducedMotion()) {
      open.value = false;
      note.value = "";
      return;
    }
    closing.value = true;
    closeTimer.value = window.setTimeout(() => {
      closeTimer.value = null;
      closing.value = false;
      open.value = false;
      note.value = "";
    }, FADE_MS);
  });

  const closeAndFocus = $(() => {
    if (!open.value || closing.value) return;
    if (prefersReducedMotion()) {
      open.value = false;
      note.value = "";
      triggerRef.value?.focus();
      return;
    }
    closing.value = true;
    closeTimer.value = window.setTimeout(() => {
      closeTimer.value = null;
      closing.value = false;
      open.value = false;
      note.value = "";
      triggerRef.value?.focus();
    }, FADE_MS);
  });

  useOnDocument(
    "keydown",
    $((event) => {
      if (open.value && event.key === "Escape") {
        event.stopPropagation();
        closeAndFocus();
      }
    }),
  );

  useOnDocument(
    "pointerdown",
    $((event) => {
      const root = rootRef.value;
      if (!open.value || closing.value || !root) return;
      const target = event.target as Node | null;
      // Ignore events from nodes detached by a re-render (e.g. clicking a menu
      // item while settings state is still flushing) so the menu doesn't close
      // out from under the pointer.
      if (!target || !target.isConnected) return;
      if (typeof event.composedPath === "function" && event.composedPath().includes(root)) return;
      if (!root.contains(target)) close();
    }),
  );

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    cleanup(() => {
      if (closeTimer.value !== null) {
        window.clearTimeout(closeTimer.value);
        closeTimer.value = null;
      }
    });
  });

  const setPresence = $((presence: PresenceStatus) => {
    updateSettings({ profile: { presence } });
    props.onPresenceChange$?.(presence, settings.value.profile.statusNote ?? "");
  });

  const openSection = $((section: SettingsSectionId) => {
    dismissNow();
    triggerRef.value?.focus();
    props.onOpenSettings$(section);
  });

  const mockSwitch = $(() => {
    if (props.onOpenWorkspaces$) {
      dismissNow();
      triggerRef.value?.focus();
      props.onOpenWorkspaces$();
      return;
    }
    note.value = "Switching accounts or workspaces isn't part of this preview.";
    noteTone.value = "muted";
    props.onToast$?.("Account switching is a preview placeholder");
  });

  const copyHandle = $(async () => {
    const handle = settings.value.profile.handle || props.currentUser.handle || "alex";
    const ok = await copyText(`@${handle}`);
    if (ok) {
      note.value = `Copied @${handle}`;
      noteTone.value = "ok";
      props.onToast$?.(`Copied @${handle}`);
    } else {
      note.value = "Couldn't copy — select the handle manually.";
      noteTone.value = "error";
    }
  });

  const signOut = $(() => {
    dismissNow();
    props.onSignOut$();
  });

  const profile = settings.value.profile;
  const displayName = profile.displayName || props.currentUser.name;
  const handle = profile.handle || props.currentUser.handle || "alex";
  const statusLine = profile.statusNote || PRESENCE_LABELS[profile.presence];

  return (
    <div ref={rootRef} class="relative min-w-0 flex-1">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open.value}
        aria-label={`Open profile menu for ${displayName}`}
        title="Profile & account"
        onClick$={() => {
          if (closing.value) return;
          if (open.value) {
            close();
          } else {
            note.value = "";
            open.value = true;
          }
        }}
        class={cx(
          "flex w-full min-w-0 items-center gap-2.5 rounded-[var(--radius-sm)] py-1.5 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
          open.value ? "bg-[var(--surface-2)]" : "hover:bg-[var(--surface-2)]",
        )}
      >
        <Avatar
          name={displayName}
          tone={props.currentUser.tone ?? "accent"}
          size={30}
          presence={avatarPresence(profile.presence)}
          presenceRing="ring-[var(--surface-1)]"
        />
        <span class="min-w-0 flex-1">
          <span class="block truncate text-[12.5px] font-medium leading-tight text-[var(--text-primary)]">
            {displayName}
          </span>
          <span class="mt-0.5 block truncate text-[11px] leading-tight text-[var(--text-tertiary)]">
            {props.micMuted ? "Microphone muted" : statusLine}
          </span>
        </span>
        <Icon
          name="chevron-down"
          size={12}
          class={cx(
            "mr-1 shrink-0 text-[var(--text-tertiary)] transition-transform duration-150",
            open.value && "rotate-180",
          )}
        />
      </button>

      {open.value && (
        <ProfileMenuPanel
          drawer={props.drawer}
          closing={closing.value}
          displayName={displayName}
          handle={handle}
          statusNote={profile.statusNote}
          presence={profile.presence}
          tone={props.currentUser.tone}
          note={note.value}
          noteTone={noteTone.value}
          onSetPresence$={setPresence}
          onOpenSection$={openSection}
          onMockSwitch$={mockSwitch}
          onCopyHandle$={copyHandle}
          onSignOut$={signOut}
        />
      )}
    </div>
  );
});
