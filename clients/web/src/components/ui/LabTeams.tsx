import { component$ } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Avatar } from "./Avatar";
import { cx } from "./cx";
import { LabSection, Specimen } from "./LabShell";

type TeamId = "design" | "product" | "engineering" | "quality";

interface LabTeamUser {
  id: string;
  name: string;
  color?: string;
  presence?: string;
}

export interface LabTeamsProps {
  currentUser: LabTeamUser;
  users: LabTeamUser[];
}
type BubbleStyleId = "solid" | "outline" | "transparent" | "none";
type MessageLayoutId = "bubbles" | "stream" | "teams";

interface TeamMeta {
  id: TeamId;
  label: string;
  yourTeam?: boolean;
}

const SELF_TEAM: TeamId = "design";

const TEAMS: TeamMeta[] = [
  { id: "design", label: "Design", yourTeam: true },
  { id: "product", label: "Product" },
  { id: "engineering", label: "Engineering" },
  { id: "quality", label: "Quality" },
];

/** Design-first team map; live membership comes from User.team once the field lands. */
const TEAM_MEMBERS: Record<TeamId, string[]> = {
  design: ["alex", "maya", "sofia", "ines"],
  product: ["priya"],
  engineering: ["jonas", "theo"],
  quality: ["lena"],
};

const TEAM_BY_USER: Record<string, TeamId> = {
  alex: "design",
  maya: "design",
  sofia: "design",
  ines: "design",
  priya: "product",
  jonas: "engineering",
  theo: "engineering",
  lena: "quality",
};

interface TeamMessage {
  id: string;
  userId: string;
  time: string;
  text: string;
  /** Overrides the membership map, or stays `"unknown"` to preview the fallback. */
  team?: TeamId | "unknown";
}

const SAMPLE: TeamMessage[] = [
  {
    id: "teams-1",
    userId: "priya",
    time: "10:24",
    text: "Teams layout is in review. Your team sits right, everyone else stays left.",
  },
  {
    id: "teams-2",
    userId: "maya",
    time: "10:26",
    text: "Bubble styles carry over from Bubbles, so Solid / Outline / Transparent / None all work here.",
  },
  {
    id: "teams-3",
    userId: "alex",
    time: "10:28",
    text: "Chronology stays put. Only the side changes; no re-sorting or thread splitting.",
  },
  {
    id: "teams-4",
    userId: "jonas",
    time: "10:31",
    text: "Checked the grid at 390 and 360: meta rows wrap, nothing overflows.",
  },
  {
    id: "teams-5",
    userId: "lena",
    time: "10:32",
    text: "Quality signs off. Other teams stay left, your team sits right.",
  },
  {
    id: "teams-6",
    userId: "alex",
    time: "10:33",
    text: "Then Teams ships beside Bubbles and Stream.",
  },
];

const BUBBLE_TONES: Record<BubbleStyleId, { right: string; left: string }> = {
  solid: {
    right:
      "border border-[var(--accent-border)] bg-[var(--bubble-mine-bg)] text-[var(--bubble-mine-fg)]",
    left: "border border-[var(--border-subtle)] bg-[var(--bubble-other-bg)] text-[var(--bubble-other-fg)]",
  },
  outline: {
    right:
      "border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--text-primary)]",
    left: "border border-[var(--border-strong)] bg-transparent text-[var(--text-primary)]",
  },
  transparent: {
    right:
      "border border-[color-mix(in_srgb,var(--accent-border)_42%,transparent)] bg-[color-mix(in_srgb,var(--accent)_8%,transparent)] text-[var(--text-primary)]",
    left: "border border-[color-mix(in_srgb,var(--border-strong)_55%,transparent)] bg-[color-mix(in_srgb,var(--surface-2)_30%,transparent)] text-[var(--text-primary)]",
  },
  none: {
    right: "text-[var(--text-primary)]",
    left: "text-[var(--text-primary)]",
  },
};

function bubbleShell(styleId: BubbleStyleId, right: boolean): string {
  if (styleId === "none") return "px-0 py-0";
  return cx(
    "px-3.5 py-2",
    right
      ? "rounded-[var(--radius-2xl)] rounded-br-[calc(var(--radius-md)+1px)]"
      : "rounded-[var(--radius-2xl)] rounded-tl-[calc(var(--radius-md)+1px)]",
  );
}

function memberOf(
  id: string,
  currentUser: LabTeamUser,
  users: readonly LabTeamUser[],
): LabTeamUser {
  if (id === currentUser.id) return currentUser;
  return users.find((user) => user.id === id) ?? currentUser;
}

function presenceOf(
  value: string | undefined,
): "online" | "away" | "busy" | "offline" | undefined {
  if (value === "online" || value === "away" || value === "busy" || value === "offline") return value;
  return undefined;
}

function firstNameOf(
  id: string,
  currentUser: LabTeamUser,
  users: readonly LabTeamUser[],
): string {
  const name = memberOf(id, currentUser, users).name;
  return name.split(" ")[0] ?? name;
}

interface TeamsBubbleProps {
  side: "left" | "right";
  text: string;
  styleId?: BubbleStyleId;
  class?: string;
}

/** Single Teams bubble: left uses other-bubble styling, right uses bubble styling. */
const TeamsBubble = component$<TeamsBubbleProps>((props) => {
  const styleId = props.styleId ?? "solid";
  const right = props.side === "right";
  return (
    <div
      class={cx(
        "min-w-0 max-w-full text-[13px] leading-relaxed break-words whitespace-pre-wrap sm:text-[13.5px]",
        bubbleShell(styleId, right),
        BUBBLE_TONES[styleId][right ? "right" : "left"],
        props.class,
      )}
    >
      <p>{props.text}</p>
    </div>
  );
});

interface TeamsMessageProps {
  message: TeamMessage;
  currentUser: LabTeamUser;
  users: LabTeamUser[];
  styleId?: BubbleStyleId;
}

/** One Teams row: same-team right, other-team left; self keeps name + time + a quiet You chip. */
const TeamsMessage = component$<TeamsMessageProps>((props) => {
  const message = props.message;
  const author = memberOf(message.userId, props.currentUser, props.users);
  const isSelf = author.id === props.currentUser.id;
  const teamId = message.team ?? TEAM_BY_USER[message.userId] ?? "unknown";
  const right = isSelf || teamId === SELF_TEAM;
  const team = TEAMS.find((item) => item.id === teamId);

  return (
    <li
      class={cx(
        "flex w-full min-w-0 items-start gap-2.5",
        right && "flex-row-reverse",
      )}
      data-team={teamId}
      data-side={right ? "right" : "left"}
      data-self={isSelf ? "true" : undefined}
    >
      {!right ? (
        <Avatar
          name={author.name}
          color={author.color}
          presence={presenceOf(author.presence)}
          size="md"
          class="mt-0.5"
        />
      ) : null}
      <div
        class={cx(
          "flex min-w-0 max-w-[min(460px,86%)] flex-col",
          right ? "items-end" : "items-start",
        )}
      >
        <div class="mb-1 flex max-w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 px-0.5 leading-none">
          <span class="min-w-0 truncate font-display text-[13px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
            {author.name}
          </span>
          {isSelf ? (
            <span class="shrink-0 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-2)] px-1.5 py-0.5 text-[9.5px] leading-none font-medium text-[var(--text-secondary)]">
              You
            </span>
          ) : !right && team ? (
            <span class="shrink-0 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-1)] px-2 py-0.5 text-[10px] leading-none font-medium text-[var(--text-tertiary)]">
              {team.label}
            </span>
          ) : null}
          <span class="shrink-0 font-mono text-[10px] text-[var(--text-secondary)] tabular-nums">
            {message.time}
          </span>
        </div>
        <TeamsBubble
          side={right ? "right" : "left"}
          text={message.text}
          styleId={props.styleId}
        />
      </div>
    </li>
  );
});

const LAYOUT_OPTIONS: Array<{
  id: MessageLayoutId;
  label: string;
  blurb: string;
  hint: string;
}> = [
  {
    id: "bubbles",
    label: "Bubbles",
    blurb: "Messenger: your bubbles right, theirs left.",
    hint: "2 sides",
  },
  {
    id: "stream",
    label: "Stream",
    blurb: "Slack / Discord: one left-aligned message column.",
    hint: "1 column",
  },
  {
    id: "teams",
    label: "Teams",
    blurb: "Your team right, other teams left, self keeps its name.",
    hint: "By team",
  },
];

/** Static miniature of each layout for the design-first picker specimen. */
const LayoutMini = component$<{ id: MessageLayoutId }>((props) => {
  if (props.id === "bubbles") {
    return (
      <>
        <span class="block h-[9px] w-1/2 max-w-[76px] rounded-full border border-[var(--border-subtle)] bg-[var(--surface-2)] self-start" />
        <span class="block h-[9px] w-2/5 max-w-[64px] rounded-full bg-[var(--accent)] self-end" />
        <span class="block h-[9px] w-1/3 max-w-[52px] rounded-full border border-[var(--border-subtle)] bg-[var(--surface-2)] self-start" />
      </>
    );
  }
  if (props.id === "stream") {
    return (
      <>
        <span class="flex items-center gap-1.5">
          <span class="size-2 shrink-0 rounded-full bg-[var(--accent)]" />
          <span class="h-[5px] w-20 rounded-full bg-[var(--text-tertiary)] opacity-70" />
        </span>
        <span class="flex items-center gap-1.5">
          <span class="size-2 shrink-0 rounded-full bg-[var(--text-tertiary)] opacity-60" />
          <span class="h-[5px] w-16 rounded-full bg-[var(--text-tertiary)] opacity-70" />
        </span>
        <span class="flex items-center gap-1.5">
          <span class="size-2 shrink-0 rounded-full bg-[var(--text-tertiary)] opacity-60" />
          <span class="h-[5px] w-12 rounded-full bg-[var(--text-tertiary)] opacity-70" />
        </span>
      </>
    );
  }
  return (
    <>
      <span class="flex flex-col gap-[3px]">
        <span class="h-[3px] w-9 rounded-full bg-[var(--text-tertiary)] opacity-55" />
        <span class="h-[8px] w-20 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-2)]" />
      </span>
      <span class="flex flex-col gap-[3px] self-end">
        <span class="h-[3px] w-10 rounded-full bg-[var(--text-tertiary)] opacity-55" />
        <span class="h-[8px] w-24 rounded-full bg-[var(--accent)]" />
      </span>
      <span class="block h-[8px] w-16 self-end rounded-full bg-[var(--accent)] opacity-80" />
    </>
  );
});

const BUBBLE_STYLES: Array<{ id: BubbleStyleId; label: string; hint: string }> =
  [
    { id: "solid", label: "Solid", hint: "Filled bubbles" },
    { id: "outline", label: "Outline", hint: "Outlined shells" },
    { id: "transparent", label: "Transparent", hint: "Hairline tint" },
    { id: "none", label: "None", hint: "Alignment only" },
  ];

const CANVAS =
  "rounded-[var(--radius-2xl)] border border-[var(--border-subtle)] bg-[var(--surface-0)]";

/** 07 — Teams message layout: split by team, same-team right, others left. */
export const LabTeams = component$<LabTeamsProps>((props) => {
  return (
    <LabSection
      id="teams"
      index="07"
      title="Teams"
      intro="Third message layout beside Bubbles and Stream: the room splits by team instead of me-versus-them. Your team keeps bubble styling on the right, other teams stay left, and self keeps its name, time and a quiet You chip so ownership is obvious; chronological order never moves."
    >
      <Specimen
        label="teams.conversation"
        caption="Design is your team (Alex self, Maya, Sofia, Inés); Product (Priya), Engineering (Jonas, Theo) and Quality (Lena) sit left. Everyone keeps name and time, self adds a quiet You chip, other teams add a team tag, and only the avatar hides on the right."
      >
        <div class="flex min-w-0 flex-col gap-3">
          <ul
            aria-label="Team legend"
            class="flex flex-wrap items-center gap-1.5"
          >
            {TEAMS.map((team) => (
              <li key={team.id}>
                {team.yourTeam ? (
                  <span class="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] leading-none font-semibold text-[var(--accent-text)]">
                    <span
                      aria-hidden="true"
                      class="size-1.5 rounded-full bg-[var(--accent)]"
                    />
                    {team.label}
                    <span class="text-[10px] font-medium text-[var(--accent-text)]">
                      your team
                    </span>
                  </span>
                ) : (
                  <span class="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-1)] px-2.5 py-1 text-[11px] leading-none font-semibold text-[var(--text-secondary)]">
                    <span
                      aria-hidden="true"
                      class="size-1.5 rounded-full bg-[var(--border-strong)]"
                    />
                    {team.label}
                    <span class="font-mono text-[9px] font-medium text-[var(--text-tertiary)]">
                      {TEAM_MEMBERS[team.id].map((id) => firstNameOf(id, props.currentUser, props.users)).join(", ")}
                    </span>
                  </span>
                )}
              </li>
            ))}
          </ul>

          <div class={cx(CANVAS, "overflow-hidden")}>
            <div class="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-1)] px-3 py-2 sm:px-4">
              <div class="flex min-w-0 items-center gap-2">
                <Icon
                  name="hash"
                  size={13}
                  class="shrink-0 text-[var(--text-tertiary)]"
                />
                <span class="truncate text-[12px] font-semibold text-[var(--text-primary)]">
                  design-review
                </span>
              </div>
              <span class="shrink-0 text-[11px] font-medium text-[var(--text-tertiary)]">
                Teams layout
              </span>
            </div>
            <ol
              aria-label="Teams layout sample conversation"
              class="flex flex-col gap-3.5 px-3 py-4 sm:gap-4 sm:px-5 sm:py-5"
            >
              {SAMPLE.map((message) => (
                <TeamsMessage
                  key={message.id}
                  message={message}
                  currentUser={props.currentUser}
                  users={props.users}
                />
              ))}
            </ol>
          </div>
        </div>
      </Specimen>

      <Specimen
        label="teams.layout_picker"
        caption="Static specimen for Settings, Messages: layout choice gains a third card, Teams, with Teams active. The live picker stays radio-like with the same mini previews."
      >
        <div class="flex min-w-0 flex-col gap-2.5">
          <div
            role="group"
            aria-label="Message layout (static preview, Teams active)"
            class="grid gap-2 sm:grid-cols-3"
          >
            {LAYOUT_OPTIONS.map((option) => {
              const active = option.id === "teams";
              return (
                <div
                  key={option.id}
                  aria-current={active ? "true" : undefined}
                  class={cx(
                    "flex min-w-0 flex-col gap-2 rounded-[var(--radius-2xl)] border p-3",
                    active
                      ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                      : "border-[var(--border-subtle)] bg-[var(--surface-0)]",
                  )}
                >
                  <div class="flex items-center justify-between gap-2">
                    <span
                      class={cx(
                        "truncate text-[12.5px] leading-none font-semibold",
                        active
                          ? "text-[var(--accent-text)]"
                          : "text-[var(--text-primary)]",
                      )}
                    >
                      {option.label}
                    </span>
                    {active ? (
                      <span class="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--accent)] px-2 py-0.5 text-[10px] leading-none font-semibold text-[var(--text-on-accent)]">
                        <Icon name="check" size={9} strokeWidth={3} />
                        Active
                      </span>
                    ) : (
                      <span class="shrink-0 font-mono text-[9px] text-[var(--text-tertiary)]">
                        {option.hint}
                      </span>
                    )}
                  </div>
                  <div
                    aria-hidden="true"
                    class={cx(
                      "flex h-[76px] flex-col justify-center gap-1 overflow-hidden rounded-[var(--radius-md)] border px-2 py-1.5",
                      active
                        ? "border-[var(--accent-border)] bg-[var(--surface-0)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-1)]",
                    )}
                  >
                    <LayoutMini id={option.id} />
                  </div>
                  <p
                    class={cx(
                      "text-[10.5px] leading-snug",
                      active
                        ? "text-[var(--text-primary)]"
                        : "text-[var(--text-secondary)]",
                    )}
                  >
                    {option.blurb}
                  </p>
                </div>
              );
            })}
          </div>
          <p class="text-[11px] text-[var(--text-tertiary)]">
            Static specimen. The live Settings picker adds Teams as the third card.
          </p>
        </div>
      </Specimen>

      <Specimen
        label="teams.bubble_styles"
        caption="Solid, Outline, Transparent and None apply to Teams exactly like Bubbles: right bubbles take bubble styling, left bubbles take other-bubble styling. Stream stays flat."
      >
        <div class="grid min-w-0 gap-2.5 sm:grid-cols-2">
          {BUBBLE_STYLES.map((style) => (
            <div
              key={style.id}
              data-bubble-style={style.id}
              class="flex min-w-0 flex-col gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] p-3"
            >
              <div class="flex items-baseline justify-between gap-2">
                <span class="text-[11.5px] font-semibold text-[var(--text-primary)]">
                  {style.label}
                </span>
                <span class="font-mono text-[9.5px] text-[var(--text-tertiary)]">
                  {style.hint}
                </span>
              </div>
              <div class="flex flex-col gap-2">
                <TeamsBubble
                  side="left"
                  styleId={style.id}
                  text="Other teams stay left."
                  class="self-start"
                />
                <TeamsBubble
                  side="right"
                  styleId={style.id}
                  text="Your team sits right."
                  class="self-end"
                />
              </div>
            </div>
          ))}
        </div>
      </Specimen>

      <Specimen
        label="teams.contract"
        caption="Notes for the live layout. Alignment changes visually; message order, grouping and virtualization keep following the transcript."
      >
        <dl class="grid min-w-0 gap-2 sm:grid-cols-2">
          <div class="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3.5 py-3">
            <dt class="text-[11px] font-semibold text-[var(--accent-text)]">
              Sides
            </dt>
            <dd class="mt-1 text-[12.5px] leading-relaxed font-semibold text-[var(--text-primary)]">
              Your team on the right, other teams on the left
            </dd>
            <dd class="mt-1 text-[11px] leading-relaxed text-[var(--text-secondary)]">
              DOM order stays chronological; alignment is visual only.
            </dd>
          </div>
          <div class="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3.5 py-3">
            <dt class="text-[11px] font-semibold text-[var(--text-secondary)]">
              Meta visibility
            </dt>
            <dd class="mt-1 text-[12.5px] leading-relaxed font-semibold text-[var(--text-primary)]">
              Self keeps name, You chip and time
            </dd>
            <dd class="mt-1 text-[11px] leading-relaxed text-[var(--text-secondary)]">
              Ownership stays obvious on the right. Same-team teammates keep
              name and time; other teams keep their team tag. Bubbles alone
              still hides own meta.
            </dd>
          </div>
          <div class="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3.5 py-3">
            <dt class="text-[11px] font-semibold text-[var(--text-secondary)]">
              Unknown team
            </dt>
            <dd class="mt-1 text-[12.5px] leading-relaxed font-semibold text-[var(--text-primary)]">
              Fallback: only self on the right
            </dd>
            <dd class="mt-1 text-[11px] leading-relaxed text-[var(--text-secondary)]">
              If membership is missing, everyone else falls back to the left
              other-bubble; never guess from role.
            </dd>
          </div>
          <div class="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3.5 py-3">
            <dt class="text-[11px] font-semibold text-[var(--text-secondary)]">
              Bubble styles
            </dt>
            <dd class="mt-1 text-[12.5px] leading-relaxed font-semibold text-[var(--text-primary)]">
              Same four styles as Bubbles
            </dd>
            <dd class="mt-1 text-[11px] leading-relaxed text-[var(--text-secondary)]">
              Solid, Outline, Transparent and None apply to both sides in Teams.
              Stream stays a single flat column.
            </dd>
          </div>
        </dl>
      </Specimen>
    </LabSection>
  );
});
