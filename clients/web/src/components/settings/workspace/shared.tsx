import { Slot, component$, type JSXChildren } from "@qwik.dev/core";
import { Icon, type IconName } from "~/components/Icon";
import { Badge } from "~/components/ui/Badge";
import { cx } from "~/components/ui/cx";
import { ROLE_LABELS, type RoleId, type RoleTone } from "~/core/permissions";

/** Shared control classes for settings panels (semantic tokens only). */
export const controlRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]";

export const selectClass = cx(
  "h-8 w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-1)] pl-2.5 pr-7 text-[12px] font-medium text-[var(--text-primary)] transition-colors duration-150 hover:border-[var(--border-strong)] disabled:cursor-not-allowed disabled:border-[var(--border-subtle)] disabled:bg-[var(--surface-2)] disabled:text-[var(--text-tertiary)]",
  controlRing,
);

export interface PanelProps {
  class?: string;
}

export interface MutationFeedback {
  ok: boolean;
  error?: string;
  changed?: boolean;
}

export const PanelHeader = component$<{
  title: string;
  description: string;
  meta?: string;
}>((props) => (
  <header class="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
    <div class="min-w-0">
      <h2 class="m-0 font-display text-[19px] leading-tight font-bold tracking-[-0.02em] text-[var(--text-primary)]">
        {props.title}
      </h2>
      <p class="mt-1 max-w-[56ch] text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
        {props.description}
      </p>
    </div>
    {props.meta ? (
      <span class="mt-0.5 shrink-0 font-mono text-[10.5px] text-[var(--text-tertiary)]">
        {props.meta}
      </span>
    ) : null}
  </header>
));

export const PanelCard = component$<{
  title?: string;
  description?: string;
  class?: string;
  children?: JSXChildren;
}>((props) => (
  <section
    class={cx(
      "rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-1)]",
      props.class,
    )}
  >
    {props.title ? (
      <header class="border-b border-[var(--border-subtle)] px-4 py-3">
        <h3 class="m-0 font-display text-[14px] leading-snug font-bold tracking-[-0.01em] text-[var(--text-primary)]">
          {props.title}
        </h3>
        {props.description ? (
          <p class="mt-0.5 text-[12px] leading-relaxed text-[var(--text-secondary)]">
            {props.description}
          </p>
        ) : null}
      </header>
    ) : null}
    <div class="p-4">
      <Slot />
    </div>
  </section>
));

const noticeTone: Record<"info" | "warning" | "locked", string> = {
  info: "border-[var(--border-subtle)] bg-[var(--surface-2)]",
  warning: "border-[var(--border-subtle)] bg-[var(--warning-soft)]",
  locked: "border-[var(--border-subtle)] bg-[var(--surface-2)]",
};

const noticeIcon: Record<"info" | "warning" | "locked", IconName> = {
  info: "info",
  warning: "alert-circle",
  locked: "lock",
};

const noticeIconTone: Record<"info" | "warning" | "locked", string> = {
  info: "text-[var(--accent-text)]",
  warning: "text-[var(--warning)]",
  locked: "text-[var(--text-secondary)]",
};

export const PanelNotice = component$<{
  tone: "info" | "warning" | "locked";
  title: string;
  message: string;
  class?: string;
}>((props) => (
  <div
    role="note"
    class={cx(
      "flex items-start gap-2.5 rounded-[var(--radius-md)] border px-3.5 py-2.5",
      noticeTone[props.tone],
      props.class,
    )}
  >
    <Icon
      name={noticeIcon[props.tone]}
      size={15}
      class={cx("mt-0.5 shrink-0", noticeIconTone[props.tone])}
    />
    <div class="min-w-0">
      <p class="m-0 text-[12.5px] leading-snug font-semibold text-[var(--text-primary)]">
        {props.title}
      </p>
      <p class="mt-0.5 text-[12px] leading-relaxed text-[var(--text-secondary)]">
        {props.message}
      </p>
    </div>
  </div>
));

export const RoleBadge = component$<{
  role: RoleId;
  tone?: RoleTone;
  locked?: boolean;
  class?: string;
}>((props) => (
  <Badge tone={props.tone ?? "neutral"} class={cx("gap-1", props.class)}>
    <span>{ROLE_LABELS[props.role]}</span>
    {props.locked ? <Icon name="lock" size={10} class="shrink-0" /> : null}
  </Badge>
));

/** Always-rendered status line so screen readers announce updates. */
export const StatusLine = component$<{ message: string; tone: "ok" | "error" }>((props) => (
  <p
    role="status"
    aria-live="polite"
    class={cx(
      "m-0 min-h-[18px] text-[12px] leading-snug",
      props.tone === "error" ? "text-[var(--danger)]" : "text-[var(--success)]",
    )}
  >
    {props.message}
  </p>
));
