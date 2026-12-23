/** Full-viewport loading state shared by auth routes during hydration. */
import { component$ } from "@qwik.dev/core";

export const AuthLoading = component$<{ label?: string }>((props) => (
  <div
    role="status"
    aria-live="polite"
    class="flex min-h-dvh flex-col items-center justify-center gap-3 bg-[var(--surface-0)] px-4 text-[var(--text-secondary)]"
  >
    <span
      aria-hidden="true"
      class="size-5 animate-spin rounded-full border-2 border-[var(--border-strong)] border-t-[var(--accent)]"
    />
    <span class="text-[13px]">{props.label ?? "Loading…"}</span>
  </div>
));
