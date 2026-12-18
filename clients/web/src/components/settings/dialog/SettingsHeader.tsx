import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";

const closeButtonClass =
  "inline-flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]";

export interface SettingsHeaderProps {
  titleId: string;
  activeLabel: string;
  onClose$: QRL<() => void>;
}

/** Dialog chrome: gradient pixel mark, title, active section label and close button. */
export const SettingsHeader = component$<SettingsHeaderProps>((props) => (
  <header class="flex min-h-[52px] shrink-0 items-center gap-2.5 border-b border-[var(--border-subtle)] bg-[var(--surface-1)] px-3.5 py-2 sm:px-5">
    <span
      aria-hidden="true"
      class="block size-2.5 shrink-0 rounded-[var(--radius-sm)] bg-[linear-gradient(135deg,var(--accent),var(--accent-2))]"
    />
    <h1
      id={props.titleId}
      class="m-0 shrink-0 font-display text-[17px] font-bold leading-none tracking-[-0.025em] text-[var(--text-primary)]"
    >
      Settings
    </h1>
    <span class="mt-0.5 hidden min-w-0 truncate text-[12px] text-[var(--text-tertiary)] sm:inline">
      {props.activeLabel}
    </span>
    <span class="min-w-0 flex-1" />
    <button
      type="button"
      title="Close settings"
      aria-label="Close settings"
      onClick$={() => props.onClose$()}
      class={closeButtonClass}
    >
      <Icon name="x" size={16} />
    </button>
  </header>
));
