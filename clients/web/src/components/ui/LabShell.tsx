import { Slot, component$, type JSXChildren } from "@qwik.dev/core";
import { cx } from "./cx";

export interface LabSectionProps {
  id: string;
  index: string;
  title: string;
  intro: string;
  children?: JSXChildren;
}

/** Numbered chapter: oversized display index, heavy title and a thick rule over the specimens. */
export const LabSection = component$<LabSectionProps>((props) => (
  <section id={props.id} aria-labelledby={`${props.id}-title`} class="scroll-mt-[72px] lg:scroll-mt-8">
    <header class="grid gap-4 border-b-2 border-[var(--border-strong)] pb-4 md:grid-cols-[minmax(0,1fr)_minmax(0,420px)] md:items-end md:gap-10 md:pb-5">
      <div class="flex min-w-0 items-end gap-3 sm:gap-4">
        <span
          aria-hidden="true"
          class="font-display text-[clamp(3.25rem,5.4vw,4.75rem)] leading-[0.72] font-extrabold tracking-[-0.065em] text-[var(--accent-text)] tabular-nums max-md:text-[clamp(2.75rem,11vw,3.25rem)]"
        >
          {props.index}
        </span>
        <h2
          id={`${props.id}-title`}
          class="min-w-0 pb-0.5 font-display text-[clamp(1.85rem,2.9vw,2.6rem)] leading-[0.9] font-extrabold tracking-[-0.045em] text-[var(--text-primary)] max-md:text-[clamp(1.65rem,6.4vw,1.85rem)]"
        >
          {props.title}
        </h2>
      </div>
      <p class="max-w-[440px] text-[13px] leading-relaxed text-[var(--text-secondary)] sm:text-[13.5px] md:justify-self-end md:pb-1">
        {props.intro}
      </p>
    </header>
    <div class="divide-y divide-[var(--border-subtle)]">
      <Slot />
    </div>
  </section>
));

export interface SpecimenProps {
  /** Monospace specimen name, e.g. `button.primary`. */
  label: string;
  caption?: string;
  class?: string;
  children?: JSXChildren;
}

/** One specimen row: margin note on the left, live demo on the right. */
export const Specimen = component$<SpecimenProps>((props) => (
  <div
    class={cx(
      "grid gap-x-10 gap-y-3 py-6 md:grid-cols-[180px_minmax(0,1fr)] md:gap-y-4 md:py-8",
      props.class,
    )}
  >
    <div class="min-w-0">
      <p class="font-mono text-[11px] leading-5 font-semibold text-[var(--text-primary)]">
        {props.label}
      </p>
      {props.caption ? (
        <p class="mt-1.5 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
          {props.caption}
        </p>
      ) : null}
    </div>
    <div class="min-w-0">
      <Slot />
    </div>
  </div>
));

export interface DemoRowProps {
  label: string;
  align?: "center" | "start";
  class?: string;
  children?: JSXChildren;
}

/** Labeled sub-row inside a specimen demo area. */
export const DemoRow = component$<DemoRowProps>((props) => (
  <div
    class={cx(
      "flex flex-wrap gap-x-3 gap-y-2.5 sm:gap-x-4",
      props.align === "start" ? "items-start" : "items-center",
      props.class,
    )}
  >
    <span class="w-12 shrink-0 pt-0.5 font-mono text-[10.5px] leading-5 font-medium text-[var(--text-tertiary)]">
      {props.label}
    </span>
    <div class="flex min-w-0 flex-1 flex-wrap items-center gap-2.5">
      <Slot />
    </div>
  </div>
));
