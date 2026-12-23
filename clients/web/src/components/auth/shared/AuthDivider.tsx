/** Horizontal auth divider with optional centered caption. */
import { component$ } from "@qwik.dev/core";

export const AuthDivider = component$<{ label?: string }>((props) => (
  <div
    class="flex items-center gap-3"
    role="separator"
    aria-label={props.label}
  >
    <span class="h-px flex-1 bg-[var(--border-subtle)]" />
    {props.label ? (
      <span class="text-[11px] font-medium tracking-[0.04em] text-[var(--text-tertiary)] uppercase">
        {props.label}
      </span>
    ) : null}
    <span class="h-px flex-1 bg-[var(--border-subtle)]" />
  </div>
));
