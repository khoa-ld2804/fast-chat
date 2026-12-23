import { component$, useSignal } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Avatar, type AvatarPresence } from "./Avatar";
import { Badge, CountBadge } from "./Badge";
import { Button } from "./Button";
import { Card, CardHeader } from "./Card";
import { EmptyState } from "./EmptyState";
import { ProgressBar } from "./ProgressBar";
import { Skeleton } from "./Skeleton";
import { Spinner } from "./Spinner";
import { cx } from "./cx";
import { LabSection, Specimen } from "./LabShell";

type IconName = Parameters<typeof Icon>[0]["name"];

interface Person {
  name: string;
  color?: string;
  presence?: string;
}

const FALLBACK_PEOPLE: Person[] = [
  { name: "Mina Park", presence: "online" },
  { name: "Jonas Weber", presence: "online" },
  { name: "Priya Nair", presence: "away" },
  { name: "Tomás Silva", presence: "busy" },
  { name: "Hana Sato", presence: "offline" },
];

const PRESENCE_PEOPLE: Array<{ name: string; presence: AvatarPresence; label: string }> = [
  { name: "Mina Park", presence: "online", label: "Online" },
  { name: "Priya Nair", presence: "away", label: "Away" },
  { name: "Tomás Silva", presence: "busy", label: "Busy" },
  { name: "Hana Sato", presence: "offline", label: "Offline" },
];

const AVATAR_SIZES: Array<{ size: "xs" | "sm" | "md" | "lg" | "xl"; label: string }> = [
  { size: "xs", label: "xs, 20px" },
  { size: "sm", label: "sm, 24px" },
  { size: "md", label: "md, 32px" },
  { size: "lg", label: "lg, 40px" },
  { size: "xl", label: "xl, 64px" },
];

interface RoomRow {
  id: string;
  icon: IconName;
  name: string;
  meta: string;
  unread: number;
  muted?: boolean;
}

const ROOM_ROWS: RoomRow[] = [
  { id: "design-review", icon: "hash", name: "design-review", meta: "12 members", unread: 3 },
  { id: "release-0-9", icon: "hash", name: "release-0-9", meta: "24 members", unread: 12 },
  { id: "watercooler", icon: "hash", name: "watercooler", meta: "31 members", unread: 24, muted: true },
  { id: "voice-standup", icon: "volume-2", name: "Standup", meta: "Voice, 4 people", unread: 0 },
];

export interface LabDataProps {
  users: Person[];
}

/** 04 — People, badges, cards, room lists, empty and loading states. */
export const LabData = component$<LabDataProps>((props) => {
  const selectedRoom = useSignal("design-review");
  const people: Person[] = props.users.length > 0 ? props.users : FALLBACK_PEOPLE;

  return (
    <LabSection
      id="data"
      index="04"
      title="Data display"
      intro="Small, quiet pieces that carry identity and status: initials avatars with presence, badges and counters, three card weights, room rows, and honest empty and loading states."
    >
      <Specimen
        label="avatar"
        caption="Initials on an identity color or the accent-soft fallback. Presence sits on the lower right; size xs to xl."
      >
        <div class="flex flex-col gap-5">
          <div class="flex flex-wrap items-end gap-4">
            {AVATAR_SIZES.map((item, index) => {
              const person = people[index % people.length]!;
              return (
                <div key={item.size} class="flex flex-col items-center gap-1.5">
                  <Avatar name={person.name} color={person.color} size={item.size} />
                  <span class="font-mono text-[10.5px] text-[var(--text-tertiary)]">
                    {item.label}
                  </span>
                </div>
              );
            })}
          </div>

          <div class="flex flex-wrap items-center gap-x-6 gap-y-3">
            {PRESENCE_PEOPLE.map((person) => (
              <div key={person.presence} class="flex items-center gap-2.5">
                <Avatar name={person.name} presence={person.presence} size="md" />
                <div>
                  <p class="text-[12.5px] leading-tight font-medium text-[var(--text-primary)]">
                    {person.name}
                  </p>
                  <p class="font-mono text-[10.5px] text-[var(--text-tertiary)]">{person.presence}</p>
                </div>
              </div>
            ))}
          </div>

          <div class="flex flex-wrap items-center gap-4">
            <div class="flex items-center -space-x-2">
              {people.slice(0, 4).map((person) => (
                <Avatar key={person.name} name={person.name} color={person.color} size="md" ring />
              ))}
              <span class="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--surface-2)] text-[11px] font-semibold text-[var(--text-secondary)] ring-2 ring-[var(--surface-1)]">
                +{Math.max(0, people.length - 4)}
              </span>
            </div>
            <p class="font-mono text-[11px] text-[var(--text-tertiary)]">
              Stacked avatars, ring from surface-1
            </p>
          </div>
        </div>
      </Specimen>

      <Specimen
        label="badge & count"
        caption="Badges label state or category with a soft fill. Counters cap at 99+, hide at zero and stay tabular."
      >
        <div class="flex flex-col gap-4">
          <div class="flex flex-wrap items-center gap-2">
            <Badge>Draft</Badge>
            <Badge tone="accent">Design</Badge>
            <Badge tone="success" dot>
              Online
            </Badge>
            <Badge tone="warning" dot>
              Away
            </Badge>
            <Badge tone="danger" dot>
              Busy
            </Badge>
          </div>
          <div class="flex flex-wrap items-center gap-x-5 gap-y-2">
            <span class="inline-flex items-center gap-2 text-[12px] text-[var(--text-tertiary)]">
              <CountBadge count={1} />
              <span>single</span>
            </span>
            <span class="inline-flex items-center gap-2 text-[12px] text-[var(--text-tertiary)]">
              <CountBadge count={12} />
              <span>room</span>
            </span>
            <span class="inline-flex items-center gap-2 text-[12px] text-[var(--text-tertiary)]">
              <CountBadge count={148} />
              <span>muted, 99+</span>
            </span>
            <span class="inline-flex items-center gap-2 text-[12px] text-[var(--text-tertiary)]">
              <CountBadge count={148} muted />
              <span>muted tone</span>
            </span>
            <span class="inline-flex items-center gap-2 text-[12px] text-[var(--text-tertiary)]">
              <CountBadge count={0} />
              <span>zero renders nothing</span>
            </span>
          </div>
        </div>
      </Specimen>

      <Specimen
        label="card"
        caption="Elevated for interactive panels, outlined for passive content, inset for wells and metrics."
      >
        <div class="rounded-[var(--radius-2xl)] bg-[var(--surface-0)] p-3 sm:p-4">
          <div class="grid gap-3 md:grid-cols-3">
            <Card variant="elevated" padding="md">
              <CardHeader
                title="Release checklist"
                description="3 of 5 steps done"
                actions={<Badge tone="accent">v0.9</Badge>}
              />
              <ul class="mt-3 flex flex-col gap-1.5 text-[12.5px] text-[var(--text-secondary)]">
                <li class="flex items-center gap-2">
                  <Icon name="check" size={13} class="text-[var(--success)]" />
                  Tokens mapped to variables
                </li>
                <li class="flex items-center gap-2">
                  <Icon name="check" size={13} class="text-[var(--success)]" />
                  Base kit specimens pass review
                </li>
                <li class="flex items-center gap-2 text-[var(--text-tertiary)]">
                  <span aria-hidden="true" class="inline-block h-1.5 w-1.5 rounded-full bg-current" />
                  Keyboard audit on templates
                </li>
              </ul>
            </Card>

            <Card variant="outlined" padding="md">
              <CardHeader
                title="Pinned message"
                description="Mina Park, yesterday"
                actions={
                  <span class="text-[var(--text-tertiary)]" title="Pinned">
                    <Icon name="pin" size={15} />
                  </span>
                }
              />
              <p class="mt-3 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                “Ship the quieter composer first. Fewer controls, faster send.”
              </p>
              <p class="mt-3 font-mono text-[11px] text-[var(--text-tertiary)]">#design-review</p>
            </Card>

            <Card variant="inset" padding="md">
              <CardHeader title="Storage" description="Attachments across 12 rooms" />
              <p class="mt-3 font-display text-[24px] leading-none font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                1.8 GB
              </p>
              <ProgressBar
                value={36}
                size="lg"
                track="muted"
                label="36% of the 5 GB plan"
                class="mt-3"
              />
              <p class="mt-1.5 text-[11.5px] text-[var(--text-tertiary)]">36% of the 5 GB plan</p>
            </Card>
          </div>
        </div>
      </Specimen>

      <Specimen
        label="list.room"
        caption="Dense, single-line rows with one clear selected state. Click a row to move the selection."
      >
        <div class="overflow-hidden rounded-[var(--radius-2xl)] border border-[var(--border-subtle)] bg-[var(--surface-1)]">
          <div class="flex items-center justify-between border-b border-[var(--border-subtle)] px-3 py-2">
            <span class="font-mono text-[11px] text-[var(--text-tertiary)]">Rooms</span>
            <span class="font-mono text-[11px] text-[var(--text-tertiary)]">
              Selected: {selectedRoom.value}
            </span>
          </div>
          <div class="divide-y divide-[var(--border-subtle)]">
            {ROOM_ROWS.map((room) => {
              const active = room.id === selectedRoom.value;
              return (
                <button
                  key={room.id}
                  type="button"
                  aria-current={active ? "true" : undefined}
                  onClick$={() => {
                    selectedRoom.value = room.id;
                  }}
                  class={cx(
                    "flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--focus-ring)]",
                    active ? "bg-[var(--accent-soft)]" : "hover:bg-[var(--surface-2)]",
                  )}
                >
                  <span
                    class={cx(
                      "grid h-7 w-7 shrink-0 place-items-center rounded-[var(--radius-sm)]",
                      active
                        ? "bg-[var(--accent)] text-[var(--text-on-accent)]"
                        : "bg-[var(--surface-2)] text-[var(--text-secondary)]",
                    )}
                  >
                    <Icon name={room.icon} size={15} />
                  </span>
                  <span class="min-w-0 flex-1">
                    <span
                      class={cx(
                        "block truncate text-[13px] leading-snug font-medium",
                        active
                          ? "text-[var(--accent-text)]"
                          : room.muted
                            ? "text-[var(--text-secondary)]"
                            : "text-[var(--text-primary)]",
                      )}
                    >
                      {room.name}
                    </span>
                    <span class="block truncate text-[11.5px] text-[var(--text-tertiary)]">
                      {room.meta}
                    </span>
                  </span>
                  {room.unread > 0 ? <CountBadge count={room.unread} muted={room.muted} /> : null}
                </button>
              );
            })}
          </div>
        </div>
      </Specimen>

      <Specimen
        label="empty-state"
        caption="Say what is missing and offer the next step. One icon, one sentence, one or two actions."
      >
        <div class="rounded-[var(--radius-2xl)] border border-dashed border-[var(--border-strong)] bg-[var(--surface-0)]">
          <EmptyState
            icon="search"
            size="sm"
            title="No messages match “deploy window”"
            description="Try a different keyword, or search files and people instead."
            action={
              <>
                <Button variant="secondary" size="sm">
                  Clear filters
                </Button>
                <Button variant="ghost" size="sm">
                  Search files
                </Button>
              </>
            }
          />
        </div>
      </Specimen>

      <Specimen
        label="loading"
        caption="Skeletons mirror the layout they replace; spinners mark short waits inside controls or rows."
      >
        <div class="flex flex-col gap-5">
          <div class="rounded-[var(--radius-2xl)] bg-[var(--surface-0)] p-3 sm:p-4">
            <div class="flex flex-col gap-4">
              {[0, 1, 2].map((row) => (
                <div key={row} class="flex items-start gap-3">
                  <Skeleton rounded="full" class="h-8 w-8 shrink-0" />
                  <div class="flex min-w-0 flex-1 flex-col gap-2 pt-0.5">
                    <Skeleton class={row === 1 ? "h-3 w-24" : "h-3 w-32"} />
                    <Skeleton
                      class={
                        row === 0
                          ? "h-2.5 w-full max-w-[420px]"
                          : row === 1
                            ? "h-2.5 w-3/4 max-w-[300px]"
                            : "h-2.5 w-1/2 max-w-[220px]"
                      }
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-6">
            <span class="inline-flex items-center gap-2 text-[var(--text-secondary)]">
              <Spinner size="xs" />
              <span class="font-mono text-[11px]">xs</span>
            </span>
            <span class="inline-flex items-center gap-2 text-[var(--text-secondary)]">
              <Spinner size="sm" />
              <span class="font-mono text-[11px]">sm</span>
            </span>
            <span class="inline-flex items-center gap-2 text-[var(--accent-text)]">
              <Spinner size="md" />
              <span class="font-mono text-[11px]">md</span>
            </span>
            <span class="inline-flex items-center gap-2 text-[var(--text-tertiary)]">
              <Spinner size="lg" />
              <span class="font-mono text-[11px]">lg</span>
            </span>
          </div>
        </div>
      </Specimen>
    </LabSection>
  );
});
