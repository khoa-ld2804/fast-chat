/* Small presentational badges/chips for project views (token-only). */
import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Avatar } from "~/components/ui/Avatar";
import { cx } from "~/components/ui/cx";
import type {
  Label,
  LabelTone,
  SectionKind,
  TaskPriority,
} from "~/core/projects/types.ts";
import type { DueState } from "~/core/projects/selectors.ts";
import {
  dueLabel,
  labelChipClass,
  labelDotClass,
  priorityMeta,
  sectionKindMeta,
} from "./ui";

export const SectionDot = component$<{ kind: SectionKind; class?: string }>((props) => {
  return (
    <span
      aria-hidden="true"
      class={cx("inline-block size-1.5 shrink-0 rounded-full", sectionKindMeta(props.kind).dotClass, props.class)}
    />
  );
});

export const PriorityGlyph = component$<{ priority: TaskPriority; class?: string }>((props) => {
  const meta = priorityMeta(props.priority);
  if (meta.glyph === "dash") {
    return (
      <span aria-hidden="true" class={cx("font-mono text-[11px] leading-none", meta.glyphClass, props.class)}>
        –
      </span>
    );
  }
  const iconName =
    meta.glyph === "down"
      ? "chevron-down"
      : meta.glyph === "equal"
        ? "menu"
        : meta.glyph === "up"
          ? "chevron-up"
          : "alert-circle";
  return (
    <span class={cx("inline-flex shrink-0 items-center", meta.glyphClass, props.class)} aria-hidden="true">
      <Icon name={iconName} size={13} strokeWidth={2.25} />
    </span>
  );
});

export const PriorityBadge = component$<{
  priority: TaskPriority;
  showLabel?: boolean;
  class?: string;
}>((props) => {
  const meta = priorityMeta(props.priority);
  return (
    <span
      title={`Priority: ${meta.label}`}
      aria-label={`Priority: ${meta.label}`}
      class={cx(
        "inline-flex items-center gap-1 rounded-[var(--radius-sm)] px-1.5 py-0.5 text-[11.5px] leading-none font-medium",
        meta.badgeClass,
        props.class,
      )}
    >
      <PriorityGlyph priority={props.priority} />
      {props.showLabel !== false ? <span class={meta.labelClass}>{meta.label}</span> : null}
    </span>
  );
});

export const LabelChip = component$<{
  label: Pick<Label, "name" | "tone">;
  removable?: boolean;
  onRemove$?: QRL<() => void>;
  class?: string;
}>((props) => {
  const tone: LabelTone = props.label.tone;
  return (
    <span
      class={cx(
        "inline-flex max-w-full items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] px-1.5 py-0.5 text-[11.5px] leading-none font-medium",
        labelChipClass(tone),
        props.class,
      )}
    >
      <span aria-hidden="true" class={cx("size-1.5 shrink-0 rounded-full", labelDotClass(tone))} />
      <span class="truncate">{props.label.name}</span>
      {props.removable ? (
        <button
          type="button"
          aria-label={`Remove label ${props.label.name}`}
          onClick$={() => props.onRemove$?.()}
          class="-mr-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-current opacity-75 hover:bg-[var(--surface-3)] hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
        >
          <Icon name="x" size={10} strokeWidth={2.5} />
        </button>
      ) : null}
    </span>
  );
});

export const KeyBadge = component$<{ keyValue: string; class?: string }>((props) => {
  return (
    <span
      class={cx(
        "inline-flex shrink-0 items-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-2)] px-1.5 py-0.5 font-mono text-[10.5px] leading-none font-semibold tracking-[0.04em] text-[var(--text-secondary)]",
        props.class,
      )}
    >
      {props.keyValue}
    </span>
  );
});

export const VisibilityChip = component$<{ visibility: "workspace" | "private"; class?: string }>((props) => {
  if (props.visibility !== "private") return null;
  return (
    <span
      class={cx(
        "inline-flex shrink-0 items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-2)] px-1.5 py-0.5 text-[10.5px] leading-none font-medium text-[var(--text-secondary)]",
        props.class,
      )}
    >
      <Icon name="lock" size={10} />
      Private
    </span>
  );
});

export const DateBadge = component$<{
  dueDate: string | null;
  state?: DueState;
  done?: boolean;
  today?: string;
  class?: string;
}>((props) => {
  if (!props.dueDate) return null;
  const state = props.state ?? "later";
  const tone = props.done
    ? "text-[var(--text-tertiary)]"
    : state === "overdue"
      ? "text-[var(--danger)]"
      : state === "today"
        ? "text-[var(--accent-text)]"
        : "text-[var(--text-secondary)]";
  return (
    <time
      dateTime={props.dueDate}
      class={cx("inline-flex items-center gap-1 font-mono text-[11px] leading-none", tone, props.class)}
      title={props.dueDate}
    >
      <Icon name="calendar" size={11} />
      {dueLabel(props.dueDate, props.today)}
    </time>
  );
});

export interface MemberLite {
  userId: string;
  displayName?: string;
  handle?: string;
  role?: string;
}

export function memberLabel(member: MemberLite | undefined | null, fallbackId?: string): string {
  return member?.displayName || member?.handle || fallbackId || "Unknown";
}

export const MemberAvatar = component$<{
  member?: MemberLite;
  userId?: string;
  size?: "xs" | "sm" | "md";
  class?: string;
}>((props) => {
  const name = memberLabel(props.member, props.userId ?? props.member?.userId);
  return (
    <span title={name} aria-label={name} class={cx("inline-flex shrink-0", props.class)}>
      <Avatar name={name} size={props.size ?? "xs"} tone="neutral" />
    </span>
  );
});

export const AvatarStack = component$<{
  members: MemberLite[];
  max?: number;
  size?: "xs" | "sm";
}>((props) => {
  const shown = props.members.slice(0, props.max ?? 4);
  const extra = props.members.length - shown.length;
  return (
    <span class="inline-flex items-center">
      <span class="flex -space-x-1.5">
        {shown.map((m) => (
          <MemberAvatar
            key={m.userId}
            member={m}
            size={props.size ?? "xs"}
            class="rounded-full ring-2 ring-[var(--surface-1)]"
          />
        ))}
      </span>
      {extra > 0 ? (
        <span class="ml-1 font-mono text-[10.5px] text-[var(--text-tertiary)]">+{extra}</span>
      ) : null}
    </span>
  );
});
