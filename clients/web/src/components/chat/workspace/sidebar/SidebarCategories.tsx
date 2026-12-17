import { component$, useSignal, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx, type ChatCategory, type ChatRoom, type ChatUser, type ChatVoiceParticipant } from "../../primitives";
import { SidebarRoomRow } from "./SidebarRoomRow";

export interface SidebarCategoriesProps {
  categories: ChatCategory[];
  drawer?: boolean;
  users: Record<string, ChatUser>;
  activeRoomId: string | null;
  pendingRoomId?: string | null;
  connectedVoiceRoomId: string | null;
  voiceParticipants: Record<string, ChatVoiceParticipant[]>;
  onSelectRoom$: QRL<(roomId: string) => void>;
}

/** Collapsible channel groups inside the scrollable channel list. */
export const SidebarCategories = component$<SidebarCategoriesProps>((props) => {
  const collapsed = useSignal<Record<string, boolean>>({});
  const { drawer } = props;

  return (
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
                drawer ? "min-h-10" : "h-5",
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
            {!isCollapsed && (
              <div class="mt-0.5">
                {cat.rooms.map((room: ChatRoom) => (
                  <SidebarRoomRow
                    key={room.id}
                    room={room}
                    drawer={drawer}
                    activeRoomId={props.activeRoomId}
                    pendingRoomId={props.pendingRoomId}
                    connectedVoiceRoomId={props.connectedVoiceRoomId}
                    users={props.users}
                    voiceParticipants={props.voiceParticipants}
                    onSelectRoom$={props.onSelectRoom$}
                  />
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
});
