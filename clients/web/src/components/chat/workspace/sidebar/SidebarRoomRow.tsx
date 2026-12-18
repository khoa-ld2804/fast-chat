import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import {
  Avatar,
  cx,
  type ChatRoom,
  type ChatUser,
  type ChatVoiceParticipant,
} from "../../primitives";

export interface SidebarRoomRowProps {
  room: ChatRoom;
  drawer?: boolean;
  activeRoomId: string | null;
  pendingRoomId?: string | null;
  connectedVoiceRoomId: string | null;
  users: Record<string, ChatUser>;
  voiceParticipants: Record<string, ChatVoiceParticipant[]>;
  onSelectRoom$: QRL<(roomId: string) => void>;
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

function rowClass(active: boolean, unread: boolean, drawer: boolean | undefined, pending = false): string {
  return cx(
    rowBase,
    drawer && "min-h-10",
    pending
      ? "bg-[var(--surface-2)] font-medium text-[var(--text-secondary)]"
      : active
        ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent-text)]"
        : unread
          ? "text-[var(--text-primary)] hover:bg-[var(--surface-2)]"
          : "text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
  );
}

const UnreadDot = () => <span class="ml-auto size-1.5 rounded-full bg-[var(--accent)]" aria-label="Unread" />;

export const SidebarRoomRow = component$<SidebarRoomRowProps>((props) => {
  const room = props.room;
  const { onSelectRoom$, drawer } = props;

  if (room.kind === "voice") {
    const connected = props.connectedVoiceRoomId === room.id;
    const pending = props.pendingRoomId === room.id;
    const participants = props.voiceParticipants[room.id] ?? [];
    return (
      <div>
        <button
          type="button"
          aria-current={connected ? "page" : undefined}
          aria-busy={pending ? "true" : undefined}
          data-room-pending={pending ? "true" : undefined}
          onClick$={() => onSelectRoom$(room.id)}
          class={cx(rowClass(connected, (room.unread ?? 0) > 0, drawer, pending), connected && !pending && "font-medium")}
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
            <UnreadDot />
          ) : null}
        </button>
        {participants.length > 0 && (
          <ul class="mb-1 mt-0.5 space-y-px pl-9 pr-4">
            {participants.map((p) => (
              <li
                key={p.user.id}
                class={cx(
                  "flex items-center gap-2 text-[11.5px] text-[var(--text-tertiary)]",
                  drawer ? "min-h-8" : "h-6",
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
        type="button"
        aria-current={active ? "page" : undefined}
        aria-busy={pending ? "true" : undefined}
        data-room-pending={pending ? "true" : undefined}
        onClick$={() => onSelectRoom$(room.id)}
        class={rowClass(active, unread, drawer, pending)}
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
          <UnreadDot />
        ) : null}
      </button>
    );
  }

  const active = props.activeRoomId === room.id;
  const pending = props.pendingRoomId === room.id;
  const unread = (room.unread ?? 0) > 0;
  return (
    <button
      type="button"
      aria-current={active ? "page" : undefined}
      aria-busy={pending ? "true" : undefined}
      data-room-pending={pending ? "true" : undefined}
      onClick$={() => onSelectRoom$(room.id)}
      class={cx(rowClass(active, unread, drawer, pending), unread && !pending && "font-medium")}
    >
      {active && !pending && <ActiveBar />}
      <Icon
        name={
          room.id === "announcements"
            ? "bell"
            : room.kind === "forum"
              ? "message-square"
              : room.kind === "document"
                ? "file-text"
                : "hash"
        }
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
        <UnreadDot />
      ) : null}
    </button>
  );
});
