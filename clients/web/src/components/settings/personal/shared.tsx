import { Slot, component$, type JSXChildren, type QRL } from "@qwik.dev/core";
import { Switch } from "~/components/ui/Switch";
import { cx } from "~/components/ui/cx";

export const controlRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]";

export const selectClass = cx(
  "h-8 w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-2.5 text-[12.5px] font-medium text-[var(--text-primary)] transition-colors duration-150 hover:border-[var(--border-strong)] disabled:cursor-not-allowed disabled:bg-[var(--surface-2)] disabled:text-[var(--text-tertiary)]",
  controlRing,
);

export interface PersonalPanelProps {
  class?: string;
}

export const PersonalHeader = component$<{
  title: string;
  description: string;
  meta?: string;
}>((props) => (
  <header class="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
    <div class="min-w-0">
      <h2 class="m-0 font-display text-[19px] leading-tight font-bold tracking-[-0.02em] text-[var(--text-primary)]">
        {props.title}
      </h2>
      <p class="mt-1 max-w-[58ch] text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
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

/** Square-chrome settings card (big-round feature card, never a pill). */
export const SettingsCard = component$<{
  title?: string;
  description?: string;
  class?: string;
  children?: JSXChildren;
}>((props) => (
  <section
    class={cx(
      "rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)]",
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

export const SettingRow = component$<{
  label: string;
  description?: string;
  /** Stack the control below the copy (for wide controls like grids). */
  stacked?: boolean;
  class?: string;
  children?: JSXChildren;
}>((props) => (
  <div
    class={cx(
      "flex gap-3 border-b border-[var(--border-subtle)] py-3 first:pt-0 last:border-b-0 last:pb-0",
      props.stacked ? "flex-col" : "items-start justify-between gap-4",
      props.class,
    )}
  >
    <div class="min-w-0">
      <div class="text-[12.5px] font-semibold leading-tight text-[var(--text-primary)]">
        {props.label}
      </div>
      {props.description ? (
        <p class="m-0 mt-1 text-[11.5px] leading-snug text-[var(--text-secondary)]">
          {props.description}
        </p>
      ) : null}
    </div>
    <Slot />
  </div>
));

export const ToggleRow = component$<{
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onChange$: QRL<(checked: boolean) => void>;
}>((props) => (
  <SettingRow label={props.label} description={props.description}>
    <Switch
      checked={props.checked}
      disabled={props.disabled}
      size="sm"
      aria-label={props.label}
      class="mt-0.5 shrink-0"
      onChange$={(next) => props.onChange$(next)}
    />
  </SettingRow>
));

export const Feedback = component$<{
  message: string;
  tone?: "ok" | "error" | "muted";
}>((props) => (
  <p
    role="status"
    aria-live="polite"
    class={cx(
      "m-0 min-h-[18px] text-[12px] leading-snug",
      props.tone === "error"
        ? "text-[var(--danger)]"
        : props.tone === "muted"
          ? "text-[var(--text-tertiary)]"
          : "text-[var(--success)]",
    )}
  >
    {props.message}
  </p>
));

/** Selected state for segmented square controls (not pill containers). */
export const segButton = cx(
  "inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 text-[12px] font-semibold whitespace-nowrap transition-colors duration-150",
  controlRing,
);
export const segState = (active: boolean) =>
  active
    ? "bg-[var(--accent)] text-[var(--text-on-accent)] shadow-[var(--shadow-1)]"
    : "text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]";

export const segGroup =
  "inline-flex w-full items-center gap-0.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-2)] p-0.5";
