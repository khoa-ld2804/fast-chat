import { cx, focusRing } from "~/components/ui/cx";
import type { DocHeading } from "~/lib/docs";

export interface DocsTocProps {
  headings: readonly DocHeading[];
}

/** Static "On this page" TOC; rendered inline (no Qwik component boundary). */
export function DocsToc(props: DocsTocProps) {
  if (props.headings.length === 0) return null;

  return (
    <nav aria-label="On this page" class="flex flex-col gap-2">
      <p class="px-3 text-[11.5px] leading-tight font-semibold text-[var(--text-tertiary)]">
        On this page
      </p>
      <ul class="flex flex-col gap-0.5">
        {props.headings.map((heading) => (
          <li key={heading.id}>
            <a
              href={`#${heading.id}`}
              class={cx(
                "block rounded-full py-1 pr-2 text-[12px] leading-snug break-words transition-colors duration-150",
                heading.depth === 3
                  ? "pl-5 text-[var(--text-tertiary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]"
                  : "pl-3 font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
                focusRing,
              )}
            >
              {heading.text}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
