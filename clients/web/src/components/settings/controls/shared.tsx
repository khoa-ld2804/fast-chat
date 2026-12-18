import { cx, focusRing } from "~/components/ui/cx";

/** Small mono section heading used inside a controls group. */
export const sectionLabel =
  "m-0 font-mono text-[9px] font-semibold uppercase tracking-[0.16em] text-[var(--text-secondary)]";

/** Full-width segmented button used inside a segmented group. */
export const segButton =
  "inline-flex min-h-7 min-w-0 flex-1 basis-[88px] items-center justify-center gap-1.5 rounded-[var(--radius-sm)] px-2 py-1 text-center text-[11px] font-semibold leading-tight whitespace-normal break-words transition-colors duration-150";

export const segState = (active: boolean) =>
  cx(
    focusRing,
    active
      ? "bg-[var(--accent)] text-[var(--text-on-accent)] shadow-[var(--shadow-1)]"
      : "text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
  );

/** Segmented group container (square-ish, never a pill). */
export const segGroupClass =
  "mt-2 flex flex-wrap items-center gap-0.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-2)] p-0.5";

/** Full-width switch row used by composer + bubble toggles. */
export const switchRow =
  "flex w-full min-w-0 items-start justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-2.5 py-2 text-left transition-colors duration-150 hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]";

/** Compact square option chip used by corners/density pickers. */
export const optionRowClass = (active: boolean) =>
  cx(
    "flex min-h-7 w-full min-w-0 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] border px-2 py-1 text-center text-[11px] font-semibold leading-tight whitespace-normal break-words transition-colors duration-150",
    focusRing,
    active
      ? "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
      : "border-[var(--border-subtle)] bg-[var(--surface-0)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]",
  );

export const SwitchPill = ({ on }: { on: boolean }) => (
  <span
    aria-hidden="true"
    class={cx(
      "relative mt-0.5 inline-flex h-[18px] w-8 shrink-0 items-center rounded-full border transition-colors duration-150",
      on
        ? "border-[var(--accent)] bg-[var(--accent)]"
        : "border-[var(--border-strong)] bg-[var(--surface-3)]",
    )}
  >
    <span
      class={cx(
        "absolute top-1/2 block size-3 -translate-y-1/2 rounded-full transition-transform duration-150",
        on
          ? "translate-x-[16px] bg-[var(--text-on-accent)]"
          : "translate-x-[2px] bg-[var(--text-primary)]",
      )}
    />
  </span>
);
