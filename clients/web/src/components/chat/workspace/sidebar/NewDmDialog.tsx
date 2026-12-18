import { component$, useSignal, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Avatar } from "~/components/ui/Avatar";
import { Dialog } from "~/components/ui/Dialog";
import { Input } from "~/components/ui/Input";
import { cx } from "~/components/ui/cx";
import type { ChatRoom, ChatUser } from "../../primitives";

export interface NewDmDialogProps {
  workspaceName: string;
  currentUser: ChatUser;
  users: Record<string, ChatUser>;
  rooms: ChatRoom[];
  onOpenRoom$: QRL<(roomId: string) => void>;
  onCreateDm$: QRL<(userId: string) => void>;
  onClose$: QRL<() => void>;
}

/** Start a direct message: opens an existing DM or creates a new mock one. */
export const NewDmDialog = component$<NewDmDialogProps>((props) => {
  const query = useSignal("");
  const normalized = query.value.trim().toLowerCase();
  const currentPresence = props.currentUser.presence;

  const members = Object.values(props.users)
    .filter((user) => user.id !== props.currentUser.id)
    .filter((user) => {
      if (!normalized) return true;
      return (
        user.name.toLowerCase().includes(normalized) ||
        (user.handle ?? "").toLowerCase().includes(normalized) ||
        (user.role ?? "").toLowerCase().includes(normalized)
      );
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const existingDm = (user: ChatUser): ChatRoom | undefined =>
    props.rooms.find(
      (room) =>
        room.kind === "dm" &&
        (room.userId === user.id ||
          (room.memberIds?.includes(user.id) && room.name === user.name)),
    );

  return (
    <Dialog
      open={true}
      onOpenChange$={(open) => {
        if (!open) props.onClose$();
      }}
      title="New direct message"
      description={`Message someone in ${props.workspaceName}. Direct messages stay between you and them.`}
      size="lg"
    >
      <div class="flex flex-col gap-3">
        <Input
          type="search"
          placeholder="Search people by name, handle or role"
          aria-label="Search people"
          value={query.value}
          onValue$={(value) => {
            query.value = value;
          }}
          leading={<Icon name="search" size={14} />}
        />
        {members.length === 0 ? (
          <p class="m-0 rounded-[var(--radius-md)] border border-dashed border-[var(--border-strong)] px-4 py-6 text-center text-[12.5px] text-[var(--text-secondary)]">
            No members match “{query.value.trim()}”.
          </p>
        ) : (
          <ul class="m-0 flex max-h-[min(420px,50dvh)] list-none flex-col gap-1 overflow-y-auto p-0">
            {members.map((user) => {
              const existing = existingDm(user);
              return (
                <li key={user.id}>
                  <button
                    type="button"
                    onClick$={() => {
                      if (existing) props.onOpenRoom$(existing.id);
                      else props.onCreateDm$(user.id);
                    }}
                    class={cx(
                      "flex w-full items-center gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3 py-2.5 text-left transition-colors duration-150 hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
                    )}
                  >
                    <Avatar
                      name={user.name}
                      tone={user.tone}
                      presence={
                        user.presence === "idle" ? "away" : user.presence === "dnd" ? "busy" : user.presence
                      }
                      size={34}
                    />
                    <span class="min-w-0 flex-1">
                      <span class="block truncate text-[13px] font-semibold text-[var(--text-primary)]">
                        {user.name}
                      </span>
                      <span class="mt-0.5 block truncate text-[11.5px] text-[var(--text-secondary)]">
                        {user.handle ? `@${user.handle}` : user.role || "Member"}
                        {user.id === props.currentUser.id ? ` · ${currentPresence}` : ""}
                      </span>
                    </span>
                    <span class="shrink-0 font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--text-tertiary)]">
                      {existing ? "Open DM" : "Message"}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Dialog>
  );
});
