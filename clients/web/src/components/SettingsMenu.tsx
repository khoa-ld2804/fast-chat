import { $, component$, useOnDocument, useSignal, useVisibleTask$ } from "@qwik.dev/core";
import { Link } from "@qwik.dev/router";
import { Icon } from "~/components/Icon";
import { cx } from "~/components/ui/cx";
import { SettingsControls } from "~/components/settings/SettingsControls";

export { SettingsControls };

/**
 * Legacy gear popover for the lab routes and template gallery (Phase 2 will
 * point those at the full Settings modal). The live workspace uses the
 * two-pane SettingsDialog instead.
 */
export const SettingsMenu = component$(() => {
  const open = useSignal(false);
  const rootRef = useSignal<HTMLDivElement>();
  const triggerRef = useSignal<HTMLButtonElement>();
  const panelRef = useSignal<HTMLDivElement>();

  useOnDocument(
    "keydown",
    $((event) => {
      if (open.value && event.key === "Escape") {
        open.value = false;
        triggerRef.value?.focus();
      }
    }),
  );

  useOnDocument(
    "pointerdown",
    $((event) => {
      const root = rootRef.value;
      if (open.value && root && !root.contains(event.target as Node)) {
        open.value = false;
      }
    }),
  );

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    if (!track(() => open.value)) return;
    panelRef.value?.focus();
  });

  return (
    <div ref={rootRef} class="relative inline-block select-none">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open.value}
        aria-label="Settings: theme and preferences"
        title="Settings"
        onClick$={() => {
          open.value = !open.value;
        }}
        class={cx(
          "group inline-flex size-8 items-center justify-center rounded-full border transition-colors duration-150",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
          open.value
            ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
            : "border-[var(--border-subtle)] bg-[var(--surface-1)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
        )}
      >
        <Icon
          name="settings"
          size={15}
          class="transition-transform duration-300 ease-out group-hover:rotate-45"
        />
      </button>

      {open.value && (
        <div
          ref={panelRef}
          role="dialog"
          aria-label="Settings"
          tabIndex={-1}
          class="ui-pop-in absolute top-[calc(100%+8px)] right-0 z-50 max-h-[calc(100vh-84px)] w-[324px] max-w-[calc(100vw-24px)] overflow-y-auto rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface-1)] p-3.5 shadow-[var(--shadow-2)] focus:outline-none"
        >
          <div class="mb-3 flex items-baseline justify-between gap-2">
            <div>
              <span class="block font-mono text-[8.5px] font-semibold uppercase tracking-[0.16em] text-[var(--accent-text)]">
                Preferences · General
              </span>
              <span class="mt-1 block font-display text-[18px] font-bold leading-none tracking-[-0.03em] text-[var(--text-primary)]">
                Appearance &amp; behavior
              </span>
            </div>
            <button
              type="button"
              aria-label="Close settings"
              onClick$={() => {
                open.value = false;
                triggerRef.value?.focus();
              }}
              class="inline-flex size-6 items-center justify-center rounded-full text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            >
              <Icon name="x" size={13} />
            </button>
          </div>

          <SettingsControls compact />

          <div class="mt-3.5 border-t border-[var(--border-subtle)] pt-2.5">
            <Link
              href="/cursors/"
              onClick$={() => (open.value = false)}
              class="flex items-center justify-between gap-2 rounded-[var(--radius-md)] px-2 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            >
              <span>Customize pointer</span>
              <span aria-hidden="true" class="font-mono text-[10.5px] text-[var(--text-tertiary)]">
                studio
              </span>
            </Link>
          </div>
        </div>
      )}
    </div>
  );
});

export default SettingsMenu;
