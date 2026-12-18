import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { focusRing } from "~/components/ui/cx";
import { DOC_PAGES } from "~/lib/docs";
import { DocsNav } from "./DocsNav";

export interface DocsDrawerProps {
  activeSlug?: string;
  onClose$: QRL<() => void>;
}

/** Mobile navigation drawer with backdrop; closes on route change via shell. */
export const DocsDrawer = component$<DocsDrawerProps>((props) => {
  return (
    <div class="ui-overlay fixed inset-0 z-50 lg:hidden">
      <button
        type="button"
        aria-label="Close docs navigation"
        onClick$={props.onClose$}
        class="docs-backdrop absolute inset-0"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Docs navigation"
        class="ui-drawer absolute inset-y-0 left-0 flex w-[min(320px,88vw)] flex-col border-r border-[var(--border-strong)] bg-[var(--surface-1)] shadow-[var(--shadow-2)]"
      >
        <div class="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-3">
          <a href="/docs/" class={`flex items-center gap-2 rounded-full px-2 py-1.5 ${focusRing}`}>
            <span class="font-display text-[19px] leading-none font-extrabold tracking-[-0.05em] text-[var(--text-primary)]">
              Chat docs
            </span>
            <span class="font-mono text-[10px] leading-none text-[var(--text-tertiary)]">
              {DOC_PAGES.length} pages
            </span>
          </a>
          <button
            type="button"
            aria-label="Close docs navigation"
            onClick$={props.onClose$}
            class={`inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-0)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] ${focusRing}`}
          >
            <Icon name="x" size={16} />
          </button>
        </div>

        <div class="min-h-0 flex-1 overflow-y-auto px-3 py-4">
          {DocsNav({ activeSlug: props.activeSlug })}
        </div>

        <div class="shrink-0 border-t border-[var(--border-subtle)] p-3">
          <a
            href="/"
            class={`flex items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3.5 py-2 text-[12px] font-medium text-[var(--text-secondary)] hover:border-[var(--accent-border)] hover:text-[var(--accent-text)] ${focusRing}`}
          >
            Back to preview
          </a>
        </div>
      </div>
    </div>
  );
});
