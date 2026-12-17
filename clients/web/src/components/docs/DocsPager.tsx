import { focusRing } from "~/components/ui/cx";
import type { DocNeighbors } from "~/lib/docs";

export interface DocsPagerProps {
  neighbors: DocNeighbors;
}

const pagerCard =
  "group flex min-w-0 flex-col gap-1 rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--surface-0)] p-3 hover:border-[var(--accent-border)] hover:bg-[var(--surface-2)] max-lg:min-h-12";

const pagerLabel =
  "flex items-center gap-1.5 text-[11px] leading-none text-[var(--text-tertiary)]";
const pagerTitle =
  "font-display text-[15px] leading-tight font-bold tracking-[-0.025em] break-words text-[var(--text-primary)]";

/** Previous / next page footer; plain anchors, rendered inline. */
export function DocsPager(props: DocsPagerProps) {
  const { prev, next } = props.neighbors;
  if (!prev && !next) return null;

  return (
    <footer class="border-t border-[var(--border-subtle)] px-4 py-4 sm:px-7 lg:px-10">
      <nav aria-label="Previous and next pages" class="grid gap-2.5 sm:grid-cols-2">
        {prev ? (
          <a href={`/docs/${prev.slug}/`} class={`${pagerCard} ${focusRing}`}>
            <span class={pagerLabel}>
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
                class="shrink-0 transition-transform duration-150 group-hover:-translate-x-0.5"
              >
                <path d="m15 18-6-6 6-6" />
              </svg>
              Previous
            </span>
            <span class={pagerTitle}>{prev.navTitle}</span>
          </a>
        ) : (
          <span class="hidden sm:block" aria-hidden="true" />
        )}
        {next ? (
          <a
            href={`/docs/${next.slug}/`}
            class={`${pagerCard} sm:col-start-2 sm:items-end sm:text-right ${focusRing}`}
          >
            <span class={pagerLabel}>
              Next
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
                class="shrink-0 transition-transform duration-150 group-hover:translate-x-0.5"
              >
                <path d="m9 18 6-6-6-6" />
              </svg>
            </span>
            <span class={pagerTitle}>{next.navTitle}</span>
          </a>
        ) : null}
      </nav>
    </footer>
  );
}
