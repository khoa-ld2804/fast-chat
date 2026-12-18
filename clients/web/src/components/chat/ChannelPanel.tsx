import { $, component$, useSignal, useTask$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { IconButton, cx, type ChatRoom, type ChatUser } from "./primitives";
import { ChannelMembers } from "./workspace/channel/ChannelMembers";
import { ChannelOverview } from "./workspace/channel/ChannelOverview";
import { ChannelSettings } from "./workspace/channel/ChannelSettings";
import type { ChannelNotifyMode } from "./workspace/channel/types";

export type { ChannelNotifyMode };

export interface ChannelPanelProps {
  room: ChatRoom;
  members: ChatUser[];
  currentUserId: string;
  pinnedCount: number;
  notify: ChannelNotifyMode;
  onClose$: QRL<() => void>;
  onSaveTopic$: QRL<(topic: string) => void>;
  onSetNotify$: QRL<(mode: ChannelNotifyMode) => void>;
  onOpenSearch$: QRL<() => void>;
  onCopyLink$: QRL<() => void>;
  onInvite$?: QRL<() => void>;
  onLeave$: QRL<() => void>;
}

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "members", label: "Members" },
  { id: "settings", label: "Settings" },
] as const;

type PanelTab = (typeof TABS)[number]["id"];

export const ChannelPanel = component$<ChannelPanelProps>((props) => {
  const tab = useSignal<PanelTab>("overview");
  const editingTopic = useSignal(false);
  const draftTopic = useSignal(props.room.topic ?? "");
  const memberFilter = useSignal("");

  const isDm = props.room.kind === "dm";
  const roomIcon = isDm ? "at-sign" : props.room.kind === "voice" ? "volume-2" : "hash";
  const displayName = isDm ? `@${props.room.name}` : `#${props.room.name}`;
  const noun = isDm ? "Conversation" : "Channel";
  const roomNoun = isDm ? "conversation" : "channel";

  // Reset local panel state when the active room changes or the topic is saved.
  useTask$(({ track }) => {
    track(() => props.room.id);
    track(() => props.room.topic);
    draftTopic.value = props.room.topic ?? "";
    editingTopic.value = false;
    memberFilter.value = "";
  });

  const startTopicEdit = $(() => {
    draftTopic.value = props.room.topic ?? "";
    editingTopic.value = true;
  });

  const cancelTopicEdit = $(() => {
    draftTopic.value = props.room.topic ?? "";
    editingTopic.value = false;
  });

  const saveTopic = $(() => {
    props.onSaveTopic$(draftTopic.value.trim());
    editingTopic.value = false;
  });

  const setDraftTopic = $((value: string) => {
    draftTopic.value = value;
  });

  const setMemberFilter = $((value: string) => {
    memberFilter.value = value;
  });

  const openMembersTab = $(() => {
    tab.value = "members";
  });

  const topicText =
    props.room.topic?.trim() ||
    (isDm ? "Direct conversation" : "No topic set yet. Give this channel a short purpose.");

  return (
    <aside
      aria-label={`${noun} details and settings`}
      class="ui-overlay flex h-full w-[var(--panel-w)] shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--surface-1)] shadow-[var(--shadow-2)] max-lg:absolute max-lg:inset-0 max-lg:z-40 max-lg:w-full max-lg:border-l-0 max-lg:shadow-none"
    >
      <header class="flex h-[var(--header-h)] shrink-0 items-center gap-3 border-b border-[var(--border-subtle)] px-5 max-md:gap-2.5 max-md:px-4">
        <span
          aria-hidden="true"
          class="grid size-8 shrink-0 place-items-center rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-2)] text-[var(--text-secondary)]"
        >
          <Icon name={roomIcon} size={15} />
        </span>
        <div class="min-w-0 flex-1">
          <span class="block text-[11px] leading-none font-medium text-[var(--text-secondary)]">
            {noun} details
          </span>
          <h2 class="m-0 mt-1 truncate font-display text-[21px] leading-none font-bold tracking-[-0.035em] text-[var(--text-primary)] max-md:text-[19px]">
            {displayName}
          </h2>
        </div>
        <IconButton
          name="x"
          label={`Close ${roomNoun} details`}
          size={16}
          class="max-md:size-10"
          onClick$={() => props.onClose$()}
        />
      </header>

      <div
        role="tablist"
        aria-label={`${noun} details sections`}
        class="flex shrink-0 items-center gap-5 border-b border-[var(--border-subtle)] px-5 max-md:gap-4 max-md:px-4"
      >
        {TABS.map((item) => {
          const active = tab.value === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick$={() => {
                tab.value = item.id;
              }}
              class={cx(
                "-mb-px inline-flex h-10 items-center gap-1.5 border-b-2 text-[12px] transition-colors duration-150",
                active
                  ? "border-[var(--accent)] font-semibold text-[var(--text-primary)]"
                  : "border-transparent font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
              )}
            >
              {item.label}
              {item.id === "members" && (
                <span
                  class={cx(
                    "inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1.5 font-mono text-[9.5px] tabular-nums leading-none",
                    active
                      ? "bg-[var(--accent-soft)] text-[var(--accent-text)]"
                      : "bg-[var(--surface-2)] text-[var(--text-tertiary)]",
                  )}
                >
                  {props.members.length}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div class="min-h-0 flex-1 overflow-y-auto px-4 py-4 [scrollbar-width:thin] max-md:px-3.5 max-md:py-3.5">
        {tab.value === "overview" && (
          <ChannelOverview
            members={props.members}
            pinnedCount={props.pinnedCount}
            noun={noun}
            roomNoun={roomNoun}
            editingTopic={editingTopic.value}
            draftTopic={draftTopic.value}
            topicText={topicText}
            onStartTopicEdit$={startTopicEdit}
            onDraftTopicInput$={setDraftTopic}
            onCancelTopicEdit$={cancelTopicEdit}
            onSaveTopic$={saveTopic}
            onOpenMembersTab$={openMembersTab}
            onOpenSearch$={props.onOpenSearch$}
            onCopyLink$={props.onCopyLink$}
            onInvite$={!isDm ? props.onInvite$ : undefined}
          />
        )}

        {tab.value === "members" && (
          <ChannelMembers
            members={props.members}
            currentUserId={props.currentUserId}
            filter={memberFilter.value}
            onFilterInput$={setMemberFilter}
          />
        )}

        {tab.value === "settings" && (
          <ChannelSettings
            roomName={props.room.name}
            isDm={isDm}
            roomNoun={roomNoun}
            displayName={displayName}
            notify={props.notify}
            onSetNotify$={props.onSetNotify$}
            onCopyLink$={props.onCopyLink$}
            onInvite$={!isDm ? props.onInvite$ : undefined}
            onLeave$={props.onLeave$}
          />
        )}
      </div>

      <footer class="shrink-0 border-t border-[var(--border-subtle)] bg-[var(--surface-0)] px-5 py-3 max-md:px-4 max-md:pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <p class="m-0 text-[10.5px] leading-relaxed text-[var(--text-secondary)]">
          Changes apply to this preview session and reset on reload.
        </p>
      </footer>
    </aside>
  );
});
