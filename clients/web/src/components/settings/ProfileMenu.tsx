import {
  $,
  component$,
  isBrowser,
  useOnDocument,
  useSignal,
  useVisibleTask$,
  type QRL,
} from "@qwik.dev/core";
import { Icon, type IconName } from "~/components/Icon";
import { Avatar } from "~/components/ui/Avatar";
import { cx } from "~/components/ui/cx";
import {
  PRESENCE_LABELS,
  PRESENCE_OPTIONS,
  updateSettings,
  useSettings,
  type PresenceStatus,
} from "~/lib/settings";
import type { ChatUser } from "~/components/chat/primitives";
import type { SettingsSectionId } from "./sections";

export interface ProfileMenuProps {
  currentUser: ChatUser;
  /** Rendered inside the mobile off-canvas drawer: menu becomes a bottom sheet. */
  drawer?: boolean;
  micMuted?: boolean;
  onOpenSettings$: QRL<(section?: SettingsSectionId) => void>;
  onSignOut$: QRL<() => void>;
  onToast$?: QRL<(message: string) => void>;
}

const presenceDot: Record<PresenceStatus, string> = {
  online: "bg-[var(--success)]",
  idle: "bg-[var(--warning)]",
  dnd: "bg-[var(--danger)]",
  offline: "bg-[var(--text-tertiary)]",
};

const avatarPresence = (presence: PresenceStatus): "online" | "away" | "busy" | "offline" =>
  presence === "idle" ? "away" : presence === "dnd" ? "busy" : presence;

const menuItem =
  "flex w-full items-center gap-2.5 rounded-[var(--radius-sm)] px-2.5 py-2 text-left text-[12.5px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]";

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

interface MenuItemDef {
  id: string;
  label: string;
  icon: IconName;
  section?: SettingsSectionId;
  danger?: boolean;
}

const ITEMS: readonly MenuItemDef[] = [
  { id: "edit-profile", label: "Edit profile", icon: "edit", section: "account" },
  { id: "account", label: "Account settings", icon: "settings", section: "account" },
  { id: "preferences", label: "Preferences", icon: "sliders", section: "appearance" },
];

/** Profile trigger + account menu (presence/status, profile, account, preferences, copy handle, sign out). */
export const ProfileMenu = component$<ProfileMenuProps>((props) => {
  const open = useSignal(false);
  const rootRef = useSignal<HTMLDivElement>();
  const triggerRef = useSignal<HTMLButtonElement>();
  const panelRef = useSignal<HTMLDivElement>();
  const note = useSignal("");
  const noteTone = useSignal<"muted" | "ok" | "error">("muted");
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
    const reduced =
      !isBrowser ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      document.documentElement.dataset.motion === "reduced";
    if (reduced) {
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
    }, 130);
  });

  const closeAndFocus = $(() => {
    if (!open.value || closing.value) return;
    const reduced =
      !isBrowser ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      document.documentElement.dataset.motion === "reduced";
    if (reduced) {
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
    }, 130);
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
  useVisibleTask$(({ track, cleanup }) => {
    cleanup(() => {
      if (closeTimer.value !== null) {
        window.clearTimeout(closeTimer.value);
        closeTimer.value = null;
      }
    });
    if (!track(() => open.value)) return;
    panelRef.value?.focus();
  });

  const setPresence = $((presence: PresenceStatus) => {
    updateSettings({ profile: { presence } });
  });

  const openSection = $((section: SettingsSectionId) => {
    dismissNow();
    triggerRef.value?.focus();
    props.onOpenSettings$(section);
  });

  const mockSwitch = $(() => {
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
          open.value
            ? "bg-[var(--surface-2)]"
            : "hover:bg-[var(--surface-2)]",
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
        <div
          ref={panelRef}
          role="menu"
          aria-label="Profile and account"
          tabIndex={-1}
          class={cx(
            "ui-pop-in z-[65] overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface-1)] shadow-[var(--shadow-2)] focus:outline-none",
            closing.value && "ui-fade-out",
            props.drawer
              ? "fixed inset-x-3 bottom-3 w-auto pb-[env(safe-area-inset-bottom)]"
              : "absolute bottom-[calc(100%+10px)] left-[-4px] w-[250px] max-w-[calc(100vw-24px)]",
          )}
        >
          <div class="flex items-center gap-3 border-b border-[var(--border-subtle)] bg-[var(--surface-0)] px-3.5 py-3">
            <Avatar
              name={displayName}
              tone={props.currentUser.tone ?? "accent"}
              size={36}
              presence={avatarPresence(profile.presence)}
              presenceRing="ring-[var(--surface-0)]"
            />
            <div class="min-w-0">
              <div class="truncate text-[13px] font-semibold leading-tight text-[var(--text-primary)]">
                {displayName}
              </div>
              <div class="mt-0.5 truncate font-mono text-[11px] text-[var(--text-secondary)]">
                @{handle}
              </div>
              {profile.statusNote ? (
                <div class="mt-0.5 truncate text-[11px] text-[var(--text-tertiary)]">
                  {profile.statusNote}
                </div>
              ) : null}
            </div>
          </div>

          <div class="border-b border-[var(--border-subtle)] px-3 py-2.5">
            <div class="px-0.5 text-[11px] font-semibold text-[var(--text-secondary)]">Status</div>
            <div role="group" aria-label="Presence" class="mt-1.5 grid grid-cols-2 gap-1">
              {PRESENCE_OPTIONS.map((option) => {
                const active = profile.presence === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    title={option.hint}
                    onClick$={() => setPresence(option.id)}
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
          </div>

          <div class="flex flex-col gap-0.5 p-1.5">
            {ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                onClick$={() => openSection(item.section ?? "account")}
                class={cx(
                  menuItem,
                  "text-[var(--text-primary)] hover:bg-[var(--surface-2)]",
                )}
              >
                <Icon name={item.icon} size={14} class="shrink-0 text-[var(--text-tertiary)]" />
                <span class="flex-1 truncate">{item.label}</span>
              </button>
            ))}
            <button
              type="button"
              role="menuitem"
              title="Switch workspace or account"
              onClick$={() => mockSwitch()}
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
              onClick$={() => copyHandle()}
              class={cx(menuItem, "text-[var(--text-primary)] hover:bg-[var(--surface-2)]")}
            >
              <Icon name="copy" size={14} class="shrink-0 text-[var(--text-tertiary)]" />
              <span class="flex-1 truncate">Copy handle</span>
              <span class="shrink-0 font-mono text-[10.5px] text-[var(--text-tertiary)]">
                @{handle}
              </span>
            </button>
          </div>

          {note.value ? (
            <p
              role="status"
              aria-live="polite"
              class={cx(
                "m-0 border-t border-[var(--border-subtle)] px-3.5 py-2 text-[11px] leading-snug",
                noteTone.value === "ok"
                  ? "text-[var(--success)]"
                  : noteTone.value === "error"
                    ? "text-[var(--danger)]"
                    : "text-[var(--text-secondary)]",
              )}
            >
              {note.value}
            </p>
          ) : null}

          <div class="border-t border-[var(--border-subtle)] p-1.5">
            <button
              type="button"
              role="menuitem"
              onClick$={() => signOut()}
              class={cx(
                menuItem,
                "text-[var(--danger)] hover:bg-[var(--danger-soft)]",
              )}
            >
              <Icon name="log-out" size={14} class="shrink-0" />
              <span class="flex-1 truncate">Sign out</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
});
