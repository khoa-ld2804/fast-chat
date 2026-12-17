import { component$, useSignal, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { ProfileMenu, SettingsGear, type SettingsSectionId } from "~/preview-settings";
import {
  Avatar,
  Kbd,
  cx,
  type ChatCategory,
  type ChatRoom,
  type ChatUser,
  type ChatVoiceParticipant,
} from "./primitives";

export interface SidebarProps {
  workspaceName: string;
  categories: ChatCategory[];
  users: Record<string, ChatUser>;
  currentUser: ChatUser;
  activeRoomId: string | null;
  /** Target room currently loading (preview fetch simulation); shows a pending row. */
  pendingRoomId?: string | null;
  connectedVoiceRoomId: string | null;
  voiceParticipants: Record<string, ChatVoiceParticipant[]>;
  threadCount: number;
  mentionCount: number;
  threadActive: boolean;
  micMuted: boolean;
  deafened: boolean;
  onSelectRoom$: QRL<(roomId: string) => void>;
  onOpenSearch$: QRL<() => void>;
  onOpenThreads$: QRL<() => void>;
  onOpenMentions$: QRL<() => void>;
  onToggleMic$: QRL<() => void>;
  onToggleDeafen$: QRL<() => void>;
  onOpenSettings$: QRL<(section?: SettingsSectionId) => void>;
  onSignOut$: QRL<() => void>;
  onToast$?: QRL<(message: string) => void>;
  /** Rendered inside the mobile off-canvas drawer: fills its container and enlarges touch targets. */
  drawer?: boolean;
  /** Drawer-only close affordance next to the workspace masthead. */
  onClose$?: QRL<() => void>;
}

const rowBase =
  "relative flex h-[var(--row-h)] w-full items-center gap-1.5 pl-3 pr-4 text-left text-[12.5px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]";

const ActiveBar = () => (
  <span class="absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-r-full bg-[var(--accent)]" aria-hidden="true" />
);

/** Tiny pending indicator shown in place of unread/mention badges while a room loads. */
const PendingIndicator = () => (
  <span
    aria-hidden="true"
    class="ml-auto inline-flex h-3 min-w-3 shrink-0 items-center justify-center text-[11px] leading-none text-[var(--accent-text)]"
  >
    <span class="room-pending-spinner block size-2.5 rounded-full border-[1.5px] border-current border-t-transparent" />
    <span class="room-pending-dots hidden leading-none">…</span>
  </span>
);

export const Sidebar = component$<SidebarProps>((props) => {
  const {
    onSelectRoom$,
    onOpenSearch$,
    onOpenThreads$,
    onOpenMentions$,
    onToggleMic$,
    onToggleDeafen$,
  } = props;
  const collapsed = useSignal<Record<string, boolean>>({});

  const rowClass = (active: boolean, unread: boolean, pending = false) =>
    cx(
      rowBase,
      props.drawer && "min-h-10",
      pending
        ? "bg-[var(--surface-2)] font-medium text-[var(--text-secondary)]"
        : active
          ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent-text)]"
          : unread
            ? "text-[var(--text-primary)] hover:bg-[var(--surface-2)]"
            : "text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
    );

  const renderRoom = (room: ChatRoom) => {
    if (room.kind === "voice") {
      const connected = props.connectedVoiceRoomId === room.id;
      const pending = props.pendingRoomId === room.id;
      const participants = props.voiceParticipants[room.id] ?? [];
      return (
        <div key={room.id}>
          <button
            type="button"
            aria-current={connected ? "page" : undefined}
            aria-busy={pending ? "true" : undefined}
            data-room-pending={pending ? "true" : undefined}
            onClick$={() => onSelectRoom$(room.id)}
            class={cx(rowClass(connected, (room.unread ?? 0) > 0, pending), connected && !pending && "font-medium")}
          >
            {connected && !pending && <ActiveBar />}
            <Icon
              name="volume-2"
              size={13}
              class={cx(
                "shrink-0",
                pending
                  ? "text-[var(--text-tertiary)]"
                  : connected
                    ? "text-[var(--accent-text)]"
                    : "text-[var(--text-tertiary)]",
              )}
            />
            <span class="min-w-0 flex-1 truncate">{room.name}</span>
            {pending ? (
              <PendingIndicator />
            ) : (room.mentions ?? 0) > 0 ? (
              <span class="ml-auto font-mono text-[10px] tabular-nums text-[var(--accent-text)]">{room.mentions}</span>
            ) : (room.unread ?? 0) > 0 ? (
              <span class="ml-auto size-1.5 rounded-full bg-[var(--accent)]" aria-label="Unread" />
            ) : null}
          </button>
          {participants.length > 0 && (
            <ul class="mb-1 mt-0.5 space-y-px pl-9 pr-4">
              {participants.map((p) => (
                <li
                  key={p.user.id}
                  class={cx(
                    "flex items-center gap-2 text-[11.5px] text-[var(--text-tertiary)]",
                    props.drawer ? "min-h-8" : "h-6",
                  )}
                >
                  <Avatar name={p.user.name} tone={p.user.tone} size={18} presenceRing="ring-[var(--surface-1)]" />
                  <span class="min-w-0 flex-1 truncate">{p.user.name}</span>
                  <Icon
                    name={p.muted ? "mic-off" : "mic"}
                    size={11}
                    class={cx("shrink-0", p.muted ? "text-[var(--text-tertiary)] opacity-60" : "text-[var(--text-tertiary)]")}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
      );
    }

    if (room.kind === "dm") {
      const peer = props.users[room.userId ?? ""];
      const name = peer?.name ?? room.name;
      const active = props.activeRoomId === room.id;
      const pending = props.pendingRoomId === room.id;
      const unread = (room.unread ?? 0) > 0;
      return (
        <button
          key={room.id}
          type="button"
          aria-current={active ? "page" : undefined}
          aria-busy={pending ? "true" : undefined}
          data-room-pending={pending ? "true" : undefined}
          onClick$={() => onSelectRoom$(room.id)}
          class={rowClass(active, unread, pending)}
        >
          {active && !pending && <ActiveBar />}
          <Avatar
            name={name}
            tone={peer?.tone}
            size={21}
            presence={peer?.presence}
            presenceRing="ring-[var(--surface-1)]"
          />
          <span class="min-w-0 flex-1 truncate">{name}</span>
          {pending ? (
            <PendingIndicator />
          ) : (room.mentions ?? 0) > 0 ? (
            <span class="ml-auto font-mono text-[10px] tabular-nums text-[var(--accent-text)]">{room.mentions}</span>
          ) : unread ? (
            <span class="ml-auto size-1.5 rounded-full bg-[var(--accent)]" aria-label="Unread" />
          ) : null}
        </button>
      );
    }

    const active = props.activeRoomId === room.id;
    const pending = props.pendingRoomId === room.id;
    const unread = (room.unread ?? 0) > 0;
    return (
      <button
        key={room.id}
        type="button"
        aria-current={active ? "page" : undefined}
        aria-busy={pending ? "true" : undefined}
        data-room-pending={pending ? "true" : undefined}
        onClick$={() => onSelectRoom$(room.id)}
        class={cx(rowClass(active, unread, pending), unread && !pending && "font-medium")}
      >
        {active && !pending && <ActiveBar />}
        <Icon
          name={room.id === "announcements" ? "bell" : "hash"}
          size={13}
          class={cx(
            "shrink-0",
            pending
              ? "text-[var(--text-tertiary)]"
              : active
                ? "text-[var(--accent-text)]"
                : "text-[var(--text-tertiary)]",
          )}
        />
        <span class="min-w-0 flex-1 truncate">{room.name}</span>
        {pending ? (
          <PendingIndicator />
        ) : (room.mentions ?? 0) > 0 ? (
          <span class="ml-auto font-mono text-[10px] tabular-nums text-[var(--accent-text)]">{room.mentions}</span>
        ) : unread ? (
          <span class="ml-auto size-1.5 rounded-full bg-[var(--accent)]" aria-label="Unread" />
        ) : null}
      </button>
    );
  };

  const initial = props.workspaceName.trim().slice(0, 1).toUpperCase() || "C";

  return (
    <aside
      aria-label="Workspace navigation"
      class={cx(
        "chat-sidebar flex h-full shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--surface-1)]",
        props.drawer ? "w-full overscroll-contain" : "w-[var(--sidebar-w)]",
      )}
      style={{
        backgroundImage:
          "linear-gradient(180deg, color-mix(in oklab, var(--accent) 10%, var(--surface-1)) 0%, var(--surface-1) 240px)",
      }}
    >
      {/* Masthead */}
      <div class="flex h-[var(--header-h)] shrink-0 items-center px-3">
        <button
          type="button"
          title={`${props.workspaceName} workspace`}
          class={cx(
            "flex min-w-0 flex-1 items-center gap-3 rounded-[var(--radius-sm)] py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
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
      </nav>

      {/* Channels */}
      <div
        class="mt-1.5 min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain pb-2"
        data-channel-list="true"
        aria-busy={props.pendingRoomId ? "true" : undefined}
      >
        {props.categories.map((cat) => {
          const isCollapsed = !!collapsed.value[cat.id];
          return (
            <section key={cat.id} class="mt-3 first:mt-1">
              <button
                type="button"
                aria-expanded={!isCollapsed}
                onClick$={() => (collapsed.value = { ...collapsed.value, [cat.id]: !isCollapsed })}
                class={cx(
                  "group flex w-full items-center gap-1.5 pl-3 pr-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]",
                  props.drawer ? "min-h-10" : "h-5",
                )}
              >
                <Icon
                  name={isCollapsed ? "chevron-right" : "chevron-down"}
                  size={10}
                  class="shrink-0 text-[var(--text-tertiary)] opacity-70 transition-opacity group-hover:opacity-100"
                />
                <span class="flex-1 text-[9.5px] font-semibold uppercase leading-none tracking-[0.14em] text-[var(--text-secondary)]">
                  {cat.label}
                </span>
              </button>
              {!isCollapsed && <div class="mt-0.5">{cat.rooms.map(renderRoom)}</div>}
            </section>
          );
        })}
      </div>

      {/* User footer */}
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
    </aside>
  );
});
