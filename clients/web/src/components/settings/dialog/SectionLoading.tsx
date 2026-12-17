import { component$ } from "@qwik.dev/core";

/** Polite loading placeholder while a section chunk resolves. */
export const SectionLoading = component$<{ label: string }>((props) => (
  <div
    role="status"
    aria-live="polite"
    class="min-h-[180px] rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-0)] p-4 text-[12px] text-[var(--text-tertiary)]"
  >
    Loading {props.label}…
  </div>
));
