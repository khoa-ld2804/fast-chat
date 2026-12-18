import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { focusRing } from "~/components/ui/cx";
import { Avatar, type ChatUser } from "../../primitives";
import { sectionLabel } from "./types";

export interface ChannelOverviewProps {
  members: ChatUser[];
  pinnedCount: number;
  noun: string;
  roomNoun: string;
  editingTopic: boolean;
  draftTopic: string;
  topicText: string;
  onStartTopicEdit$: QRL<() => void>;
  onDraftTopicInput$: QRL<(value: string) => void>;
  onCancelTopicEdit$: QRL<() => void>;
  onSaveTopic$: QRL<() => void>;
  onOpenMembersTab$: QRL<() => void>;
  onOpenSearch$: QRL<() => void>;
  onCopyLink$: QRL<() => void>;
  onInvite$?: QRL<() => void>;
}

export const ChannelOverview = component$<ChannelOverviewProps>((props) => {
  const previewMembers = props.members.slice(0, 5);

  return (
    <div class="flex flex-col gap-5">
      <section aria-labelledby="channel-topic-label">
        <div class="flex items-center justify-between gap-2">
          <span id="channel-topic-label" class={sectionLabel}>
            Topic
          </span>
          {!props.editingTopic && (
            <button
              type="button"
              onClick$={() => props.onStartTopicEdit$()}
              class={`rounded-full px-2 py-0.5 text-[11.5px] font-medium text-[var(--accent-text)] transition-colors duration-150 hover:bg-[var(--accent-soft)] max-md:px-2.5 max-md:py-1.5 ${focusRing}`}
            >
              Edit
            </button>
          )}
        </div>

        <div class="mt-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] p-3.5">
          {props.editingTopic ? (
            <div>
              <textarea
                rows={3}
                maxLength={160}
                value={props.draftTopic}
                aria-label={`${props.noun} topic`}
                placeholder={`What is this ${props.roomNoun} about?`}
                onInput$={(_, el) => {
                  props.onDraftTopicInput$(el.value);
                }}
                class="block w-full resize-none rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 py-2 text-[12.5px] leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent-border)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)] max-md:text-[16px]"
              />
              <div class="mt-2 flex items-center justify-between gap-2">
                <span class="font-mono text-[10px] tabular-nums text-[var(--text-tertiary)]">
                  {props.draftTopic.length}/160
                </span>
                <div class="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick$={() => props.onCancelTopicEdit$()}
                    class={`inline-flex h-7 items-center rounded-full px-2.5 text-[11.5px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] max-md:h-9 max-md:px-3 ${focusRing}`}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick$={() => props.onSaveTopic$()}
                    class={`inline-flex h-7 items-center rounded-full bg-[var(--accent)] px-3.5 text-[11.5px] font-semibold text-[var(--text-on-accent)] transition-colors duration-150 hover:bg-[var(--accent-hover)] max-md:h-9 max-md:px-4 ${focusRing}`}
                  >
                    Save
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <p class="m-0 text-[13px] leading-relaxed text-[var(--text-primary)]">
              {props.topicText}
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
            onClick$={() => props.onOpenMembersTab$()}
            class={`group flex flex-col items-start rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3.5 py-3 text-left transition-colors duration-150 hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] ${focusRing}`}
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
            <span class="mt-2 text-[11px] font-medium text-[var(--text-secondary)]">
              Members
            </span>
          </button>

          <div class="flex flex-col items-start rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3.5 py-3">
            <span class="font-display text-[27px] font-bold leading-none tracking-[-0.04em] tabular-nums text-[var(--text-primary)]">
              {props.pinnedCount}
            </span>
            <span class="mt-2 text-[11px] font-medium text-[var(--text-secondary)]">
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
            onClick$={() => props.onOpenMembersTab$()}
            class={`rounded-full px-2 py-0.5 text-[11.5px] font-medium text-[var(--accent-text)] transition-colors duration-150 hover:bg-[var(--accent-soft)] ${focusRing}`}
          >
            View all
          </button>
        </div>
        <div class="mt-2.5 flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3.5 py-3">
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
              : `${props.members.length} in this ${props.roomNoun}`}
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
          class={`flex h-10 w-full items-center gap-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3 text-left text-[12.5px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] hover:text-[var(--text-primary)] ${focusRing}`}
        >
          <Icon name="search" size={14} class="shrink-0 text-[var(--accent-text)]" />
          <span class="min-w-0 flex-1 truncate">Search in {props.roomNoun}</span>
          <span class="font-mono text-[10px] text-[var(--text-secondary)]">⌘K</span>
        </button>
        <button
          type="button"
          onClick$={() => props.onCopyLink$()}
          class={`flex min-h-10 w-full items-center gap-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3 py-1.5 text-left text-[12.5px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] hover:text-[var(--text-primary)] ${focusRing}`}
        >
          <Icon name="copy" size={14} class="shrink-0 text-[var(--accent-text)]" />
          <span class="min-w-0 flex-1 truncate">Copy {props.roomNoun} link</span>
        </button>
        {props.onInvite$ && (
          <button
            type="button"
            onClick$={() => props.onInvite$?.()}
            class={`flex min-h-10 w-full items-center gap-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3 py-1.5 text-left text-[12.5px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] hover:text-[var(--text-primary)] ${focusRing}`}
          >
            <Icon name="user-plus" size={14} class="shrink-0 text-[var(--accent-text)]" />
            <span class="min-w-0 flex-1 truncate">Invite people</span>
          </button>
        )}
      </section>
    </div>
  );
});
