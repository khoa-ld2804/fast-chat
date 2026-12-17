import { $, component$, useSignal, useTask$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import {
  Avatar,
  IconButton,
  cx,
  presenceLabel,
  type ChatRoom,
  type ChatUser,
} from "./primitives";

export type ChannelNotifyMode = "all" | "mentions" | "none";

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
  onLeave$: QRL<() => void>;
}

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "members", label: "Members" },
  { id: "settings", label: "Settings" },
] as const;

type PanelTab = (typeof TABS)[number]["id"];

const NOTIFY_OPTIONS: readonly {
  id: ChannelNotifyMode;
  label: string;
  description: string;
}[] = [
  {
    id: "all",
    label: "All messages",
    description: "Notify for every new message here.",
  },
  {
    id: "mentions",
    label: "Only mentions",
    description: "Just @mentions and replies to you.",
  },
  {
    id: "none",
    label: "Muted",
    description: "No notifications. Unread counts still appear.",
  },
];

const sectionLabel =
  "font-mono text-[9px] font-semibold uppercase tracking-[0.18em] text-[var(--text-secondary)]";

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

  const query = memberFilter.value.trim().toLowerCase();
  const visibleMembers = query
    ? props.members.filter((member) =>
        [member.name, member.handle ?? "", member.role ?? ""].some((value) =>
          value.toLowerCase().includes(query),
        ),
      )
    : props.members;
  const previewMembers = props.members.slice(0, 5);
  const topicText =
    props.room.topic?.trim() ||
    (isDm ? "Direct conversation" : "No topic set yet. Give this channel a short purpose.");

  const openMembersTab = $(() => {
    tab.value = "members";
  });

  return (
    <aside
      aria-label={`${noun} details and settings`}
      class="ui-overlay flex h-full w-[var(--panel-w)] shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--surface-1)] shadow-[var(--shadow-2)] max-lg:absolute max-lg:inset-0 max-lg:z-40 max-lg:w-full max-lg:border-l-0 max-lg:shadow-none"
    >
      <header
        class="flex h-[var(--header-h)] shrink-0 items-center gap-3 border-b border-[var(--border-subtle)] px-5 max-md:gap-2.5 max-md:px-4"
        style={{
          backgroundImage:
            "linear-gradient(140deg, color-mix(in oklab, var(--accent-soft) 62%, var(--surface-1)) 0%, var(--surface-1) 78%)",
        }}
      >
        <span
          aria-hidden="true"
          class="grid size-10 shrink-0 place-items-center rounded-[var(--radius-md)] border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)] shadow-[var(--shadow-1)]"
        >
          <Icon name={roomIcon} size={17} />
        </span>
        <div class="min-w-0 flex-1">
          <span class="block font-mono text-[9px] font-semibold uppercase tracking-[0.18em] text-[var(--accent-text)]">
            {noun} details
          </span>
          <h2 class="m-0 mt-1 truncate font-display text-[24px] leading-none font-bold tracking-[-0.035em] text-[var(--text-primary)] max-md:text-[21px]">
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
                "-mb-px inline-flex h-10 items-center gap-1.5 border-b-2 text-[12px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
                active
                  ? "border-[var(--accent)] font-semibold text-[var(--text-primary)]"
                  : "border-transparent font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
              )}
            >
              {item.label}
              {item.id === "members" && (
                <span
                  class={cx(
                    "rounded-full px-1.5 py-0.5 font-mono text-[9px] tabular-nums leading-none",
                    active ? "bg-[var(--accent-soft)] text-[var(--accent-text)]" : "text-[var(--text-tertiary)]",
                  )}
                >
                  {props.members.length}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div class="min-h-0 flex-1 overflow-y-auto px-5 py-5 [scrollbar-width:thin] max-md:px-4 max-md:py-4">
        {tab.value === "overview" && (
          <div class="flex flex-col gap-5">
            <section aria-labelledby="channel-topic-label">
              <div class="flex items-center justify-between gap-2">
                <span id="channel-topic-label" class="text-[11px] font-semibold tracking-[0.08em] text-[var(--text-secondary)] uppercase">
                  Topic
                </span>
                {!editingTopic.value && (
                  <button
                    type="button"
                    onClick$={startTopicEdit}
                    class="rounded-[var(--radius-sm)] px-1.5 py-0.5 text-[11.5px] font-medium text-[var(--accent-text)] transition-colors duration-150 hover:bg-[var(--accent-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] max-md:px-2.5 max-md:py-1.5"
                  >
                    Edit
                  </button>
                )}
              </div>

              <div class="mt-2 rounded-[var(--radius-lg)] border border-l-[3px] border-[var(--border-subtle)] border-l-[var(--accent-border)] bg-[var(--surface-0)] p-3.5 shadow-[var(--shadow-1)]">
                {editingTopic.value ? (
                  <div>
                    <textarea
                      rows={3}
                      maxLength={160}
                      value={draftTopic.value}
                      aria-label={`${noun} topic`}
                      placeholder={`What is this ${roomNoun} about?`}
                      onInput$={(_, el) => {
                        draftTopic.value = el.value;
                      }}
                      class="block w-full resize-none rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 py-2 text-[12.5px] leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent-border)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)] max-md:text-[16px]"
                    />
                    <div class="mt-2 flex items-center justify-between gap-2">
                      <span class="font-mono text-[10px] tabular-nums text-[var(--text-tertiary)]">
                        {draftTopic.value.length}/160
                      </span>
                      <div class="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick$={cancelTopicEdit}
                          class="inline-flex h-7 items-center rounded-[var(--radius-sm)] px-2.5 text-[11.5px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] max-md:h-9 max-md:px-3"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick$={saveTopic}
                          class="inline-flex h-7 items-center rounded-full bg-[var(--accent)] px-3.5 text-[11.5px] font-semibold text-[var(--text-on-accent)] shadow-[var(--shadow-1)] transition-colors duration-150 hover:bg-[var(--accent-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] max-md:h-9 max-md:px-4"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <p class="m-0 text-[13px] leading-relaxed text-[var(--text-primary)]">
                    {topicText}
                  </p>
                )}
              </div>
            </section>

            <section aria-labelledby="channel-at-a-glance-label">
              <span id="channel-at-a-glance-label" class={sectionLabel}>
                At a glance
              </span>
              <div class="mt-2.5 grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick$={openMembersTab}
                  class="group flex flex-col items-start rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3.5 py-3 text-left shadow-[var(--shadow-1)] transition-colors duration-150 hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                >
                  <span class="flex w-full items-center justify-between gap-2">
                    <span class="font-display text-[27px] font-bold leading-none tracking-[-0.04em] tabular-nums text-[var(--text-primary)]">
                      {props.members.length}
                    </span>
                    <Icon
                      name="chevron-right"
                      size={13}
                      class="text-[var(--text-tertiary)] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[var(--accent-text)]"
                    />
                  </span>
                  <span class="mt-2 font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-[var(--text-secondary)]">
                    Members
                  </span>
                </button>

                <div class="flex flex-col items-start rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3.5 py-3 shadow-[var(--shadow-1)]">
                  <span class="font-display text-[27px] font-bold leading-none tracking-[-0.04em] tabular-nums text-[var(--text-primary)]">
                    {props.pinnedCount}
                  </span>
                  <span class="mt-2 font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-[var(--text-secondary)]">
                    Pinned
                  </span>
                </div>
              </div>
            </section>

            <section aria-labelledby="channel-people-label">
              <div class="flex items-center justify-between gap-2">
                <span id="channel-people-label" class={sectionLabel}>
                  People
                </span>
                <button
                  type="button"
                  onClick$={openMembersTab}
                  class="rounded-[var(--radius-sm)] px-1.5 py-0.5 text-[11.5px] font-medium text-[var(--accent-text)] transition-colors duration-150 hover:bg-[var(--accent-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                >
                  View all
                </button>
              </div>
              <div class="mt-2.5 flex items-center gap-2 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3.5 py-3">
                <div class="flex min-w-0 flex-1 items-center -space-x-2">
                  {previewMembers.map((member) => (
                    <span
                      key={member.id}
                      class="inline-flex rounded-full ring-2 ring-[var(--surface-0)]"
                    >
                      <Avatar
                        name={member.name}
                        tone={member.tone}
                        size={26}
                        presenceRing="ring-[var(--surface-0)]"
                      />
                    </span>
                  ))}
                </div>
                <span class="shrink-0 text-[11.5px] text-[var(--text-tertiary)]">
                  {props.members.length > previewMembers.length
                    ? `+${props.members.length - previewMembers.length} more`
                    : `${props.members.length} in this ${roomNoun}`}
                </span>
              </div>
            </section>

            <section aria-labelledby="channel-actions-label" class="flex flex-col gap-1.5">
              <span id="channel-actions-label" class={sectionLabel}>
                Quick actions
              </span>
              <button
                type="button"
                onClick$={() => props.onOpenSearch$()}
                class="flex h-10 w-full items-center gap-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3 text-left text-[12.5px] font-medium text-[var(--text-secondary)] shadow-[var(--shadow-1)] transition-colors duration-150 hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
              >
                <Icon name="search" size={14} class="shrink-0 text-[var(--accent-text)]" />
                <span class="min-w-0 flex-1 truncate">Search in {roomNoun}</span>
                <span class="font-mono text-[10px] text-[var(--text-secondary)]">⌘K</span>
              </button>
              <button
                type="button"
                onClick$={() => props.onCopyLink$()}
                class="flex h-10 w-full items-center gap-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3 text-left text-[12.5px] font-medium text-[var(--text-secondary)] shadow-[var(--shadow-1)] transition-colors duration-150 hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
              >
                <Icon name="copy" size={14} class="shrink-0 text-[var(--accent-text)]" />
                <span class="min-w-0 flex-1 truncate">Copy {roomNoun} link</span>
              </button>
            </section>
          </div>
        )}

        {tab.value === "members" && (
          <div class="flex flex-col gap-4">
            <label class="relative block">
              <span class="sr-only">Filter members</span>
              <Icon
                name="search"
                size={14}
                class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--text-tertiary)]"
              />
              <input
                type="search"
                value={memberFilter.value}
                placeholder={`Filter ${props.members.length} members…`}
                onInput$={(_, el) => {
                  memberFilter.value = el.value;
                }}
                class="h-9 w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] pr-3 pl-8 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent-border)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)] max-md:h-10 max-md:text-[16px]"
              />
            </label>

            {visibleMembers.length === 0 ? (
              <p class="rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] px-3 py-6 text-center text-[12px] text-[var(--text-secondary)]">
                No members match “{memberFilter.value.trim()}”.
              </p>
            ) : (
              <ul class="flex flex-col">
                {visibleMembers.map((member) => (
                  <li
                    key={member.id}
                    class="flex items-center gap-3 border-b border-[var(--border-subtle)] py-2.5 last:border-b-0"
                  >
                    <Avatar
                      name={member.name}
                      tone={member.tone}
                      size={30}
                      presence={member.presence}
                      presenceRing="ring-[var(--surface-1)]"
                    />
                    <span class="flex min-w-0 flex-1 flex-col">
                      <span class="flex items-center gap-1.5 truncate text-[12.5px] leading-tight font-semibold text-[var(--text-primary)]">
                        <span class="truncate">{member.name}</span>
                        {member.id === props.currentUserId && (
                          <span class="shrink-0 rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-1.5 py-px font-mono text-[8.5px] font-semibold uppercase tracking-[0.08em] text-[var(--accent-text)]">
                            you
                          </span>
                        )}
                      </span>
                      <span class="mt-0.5 truncate text-[11px] leading-snug text-[var(--text-secondary)]">
                        {member.role ?? `@${member.handle ?? member.id}`}
                      </span>
                    </span>
                    <span class="shrink-0 text-right font-mono text-[9.5px] font-medium uppercase tracking-[0.08em] text-[var(--text-secondary)]">
                      {presenceLabel(member.presence)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {tab.value === "settings" && (
          <div class="flex flex-col gap-5">
            <section aria-labelledby="channel-notify-label">
              <span id="channel-notify-label" class={sectionLabel}>
                Notifications
              </span>
              <div class="mt-2.5 flex flex-col gap-2" role="radiogroup" aria-labelledby="channel-notify-label">
                {NOTIFY_OPTIONS.map((option) => {
                  const active = props.notify === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick$={() => props.onSetNotify$(option.id)}
                      class={cx(
                        "flex items-start gap-3 rounded-[var(--radius-md)] border px-3 py-2.5 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
                        active
                          ? "border-[var(--accent-border)] bg-[var(--accent-soft)]"
                          : "border-[var(--border-subtle)] bg-[var(--surface-0)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-2)]",
                      )}
                    >
                      <span
                        aria-hidden="true"
                        class={cx(
                          "mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border",
                          active
                            ? "border-[var(--accent-text)] text-[var(--accent-text)]"
                            : "border-[var(--border-strong)] text-transparent",
                        )}
                      >
                        <span class="size-2 rounded-full bg-current" />
                      </span>
                      <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span
                          class={cx(
                            "text-[12.5px] leading-tight font-semibold",
                            active ? "text-[var(--accent-text)]" : "text-[var(--text-primary)]",
                          )}
                        >
                          {option.label}
                        </span>
                        <span class="text-[11px] leading-snug text-[var(--text-secondary)]">
                          {option.description}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            <section aria-labelledby="channel-share-label" class="border-t border-[var(--border-subtle)] pt-4">
              <span id="channel-share-label" class={sectionLabel}>
                Share
              </span>
              <button
                type="button"
                onClick$={() => props.onCopyLink$()}
                class="mt-2.5 flex w-full items-center gap-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3 py-2.5 text-left shadow-[var(--shadow-1)] transition-colors duration-150 hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
              >
                <Icon name="copy" size={14} class="shrink-0 text-[var(--accent-text)]" />
                <span class="flex min-w-0 flex-1 flex-col">
                  <span class="text-[12.5px] leading-tight font-semibold text-[var(--text-primary)]">
                    Copy {roomNoun} link
                  </span>
                  <span class="mt-0.5 truncate font-mono text-[10px] text-[var(--text-secondary)]">
                    {displayName}
                  </span>
                </span>
                <Icon name="chevron-right" size={13} class="shrink-0 text-[var(--text-tertiary)]" />
              </button>
            </section>

            <section aria-labelledby="channel-danger-label" class="border-t border-[var(--border-subtle)] pt-4">
              <span id="channel-danger-label" class={sectionLabel}>
                {isDm ? "Conversation" : "Membership"}
              </span>
              <p class="mt-2 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                {isDm
                  ? "Close this conversation to hide it from your direct messages list."
                  : `Leave #${props.room.name}. You will stop receiving updates from this channel.`}
              </p>
              <button
                type="button"
                onClick$={() => props.onLeave$()}
                class="mt-2.5 inline-flex h-9 items-center gap-2 rounded-full border border-[var(--danger)] bg-[var(--surface-0)] px-3.5 text-[12px] font-semibold text-[var(--danger)] transition-colors duration-150 hover:bg-[var(--danger-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
              >
                <Icon name={isDm ? "x" : "log-out"} size={13} />
                {isDm ? "Close conversation" : "Leave channel"}
              </button>
            </section>
          </div>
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
