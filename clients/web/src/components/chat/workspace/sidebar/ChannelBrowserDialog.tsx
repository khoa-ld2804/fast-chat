import { component$, useSignal, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Button } from "~/components/ui/Button";
import { Dialog } from "~/components/ui/Dialog";
import { Input } from "~/components/ui/Input";
import type { ChatRoom, ChatUser } from "../../primitives";

export interface ChannelBrowserDialogProps {
  workspaceName: string;
  rooms: ChatRoom[];
  currentUser: ChatUser;
  activeRoomId: string | null;
  onOpenRoom$: QRL<(roomId: string) => void>;
  onJoinRoom$: QRL<(roomId: string) => void>;
  onCreateChannel$: QRL<() => void>;
  onCreateDm$: QRL<() => void>;
  onClose$: QRL<() => void>;
}

const kindLabel: Record<string, string> = {
  text: "Channel",
  voice: "Voice",
  dm: "Direct message",
  forum: "Forum",
  document: "Document",
} as Record<ChatRoom["kind"], string>;

/** Browse / join workspace channels and jump into DMs. */
export const ChannelBrowserDialog = component$<ChannelBrowserDialogProps>((props) => {
  const query = useSignal("");
  const normalized = query.value.trim().toLowerCase();

  const channels = props.rooms
    .filter((room) => room.kind !== "dm")
    .filter((room) => {
      if (!normalized) return true;
      return (
        room.name.toLowerCase().includes(normalized) ||
        (room.topic ?? "").toLowerCase().includes(normalized) ||
        kindLabel[room.kind].toLowerCase().includes(normalized)
      );
    })
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name));

  const joined = (room: ChatRoom): boolean =>
    !room.memberIds || room.memberIds.includes(props.currentUser.id);

  return (
    <Dialog
      open={true}
      onOpenChange$={(open) => {
        if (!open) props.onClose$();
      }}
      title="Browse channels"
      description={`Find a channel to join in ${props.workspaceName}, or start a new one.`}
      size="lg"
    >
      <div class="flex flex-col gap-3">
        <Input
          type="search"
          placeholder="Search channels by name or topic"
          aria-label="Search channels"
          value={query.value}
          onValue$={(value) => {
            query.value = value;
          }}
          leading={<Icon name="search" size={14} />}
        />
        <div class="flex items-center justify-between gap-2 max-sm:flex-wrap">
          <span class="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--text-tertiary)]">
            {channels.length} {channels.length === 1 ? "channel" : "channels"}
          </span>
          <div class="flex items-center gap-1.5">
            <Button variant="secondary" size="sm" onClick$={() => props.onCreateChannel$()}>
              <Icon name="plus" size={13} />
              New channel
            </Button>
            <Button variant="ghost" size="sm" onClick$={() => props.onCreateDm$()}>
              <Icon name="message-square" size={13} />
              New message
            </Button>
          </div>
        </div>

        {channels.length === 0 ? (
          <p class="m-0 rounded-[var(--radius-md)] border border-dashed border-[var(--border-strong)] px-4 py-6 text-center text-[12.5px] text-[var(--text-secondary)]">
            No channels match “{query.value.trim()}”. Try another search or create one.
          </p>
        ) : (
          <ul class="m-0 flex max-h-[min(420px,50dvh)] list-none flex-col gap-1 overflow-y-auto p-0">
            {channels.map((room) => {
              const isActive = room.id === props.activeRoomId;
              const hasJoined = joined(room);
              const iconName =
                room.kind === "voice"
                  ? "volume-2"
                  : room.kind === "forum"
                    ? "message-square"
                    : room.kind === "document"
                      ? "file-text"
                      : "hash";
              return (
                <li
                  key={room.id}
                  class="flex items-center gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3 py-2.5"
                >
                  <span
                    aria-hidden="true"
                    class="flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--surface-2)] text-[var(--text-secondary)]"
                  >
                    <Icon name={iconName} size={15} />
                  </span>
                  <div class="min-w-0 flex-1">
                    <div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span class="min-w-0 break-words text-[13px] font-semibold text-[var(--text-primary)]">
                        {room.kind === "voice" ? room.name : `#${room.name}`}
                      </span>
                      <span class="rounded-[var(--radius-sm)] bg-[var(--surface-2)] px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.08em] text-[var(--text-tertiary)]">
                        {kindLabel[room.kind]}
                      </span>
                      {isActive && (
                        <span class="font-mono text-[9.5px] font-semibold uppercase tracking-[0.08em] text-[var(--accent-text)]">
                          Open
                        </span>
                      )}
                    </div>
                    <p class="m-0 mt-0.5 break-words text-[11.5px] leading-snug text-[var(--text-secondary)]">
                      {room.topic?.trim() || "No topic yet."}
                      {typeof room.memberCount === "number" ? ` · ${room.memberCount} members` : ""}
                    </p>
                  </div>
                  {hasJoined ? (
                    <Button
                      variant={isActive ? "subtle" : "secondary"}
                      size="sm"
                      disabled={isActive}
                      onClick$={() => props.onOpenRoom$(room.id)}
                    >
                      {isActive ? "Viewing" : "Open"}
                    </Button>
                  ) : (
                    <Button variant="primary" size="sm" onClick$={() => props.onJoinRoom$(room.id)}>
                      Join
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Dialog>
  );
});
