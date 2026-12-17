import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Avatar, presenceLabel, type ChatUser } from "../../primitives";

export interface ChannelMembersProps {
  members: ChatUser[];
  currentUserId: string;
  filter: string;
  onFilterInput$: QRL<(value: string) => void>;
}

export const ChannelMembers = component$<ChannelMembersProps>((props) => {
  const query = props.filter.trim().toLowerCase();
  const visibleMembers = query
    ? props.members.filter((member) =>
        [member.name, member.handle ?? "", member.role ?? ""].some((value) =>
          value.toLowerCase().includes(query),
        ),
      )
    : props.members;

  return (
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
          value={props.filter}
          placeholder={`Filter ${props.members.length} members…`}
          onInput$={(_, el) => {
            props.onFilterInput$(el.value);
          }}
          class="h-9 w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-0)] pr-3 pl-8 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent-border)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)] max-md:h-10 max-md:text-[16px]"
        />
      </label>

      {visibleMembers.length === 0 ? (
        <p class="rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] px-3 py-6 text-center text-[12px] text-[var(--text-secondary)]">
          No members match “{props.filter.trim()}”.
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
                    <span class="shrink-0 rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] leading-none font-medium text-[var(--accent-text)]">
                      you
                    </span>
                  )}
                </span>
                <span class="mt-0.5 truncate text-[11px] leading-snug text-[var(--text-secondary)]">
                  {member.role ?? `@${member.handle ?? member.id}`}
                </span>
              </span>
              <span class="shrink-0 text-right text-[11px] font-medium text-[var(--text-secondary)]">
                {presenceLabel(member.presence)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
});
