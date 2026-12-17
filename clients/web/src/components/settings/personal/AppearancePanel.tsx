import { component$ } from "@qwik.dev/core";
import { Link } from "@qwik.dev/router";
import { SettingsControls } from "~/components/settings/SettingsControls";
import { cx } from "~/components/ui/cx";
import { PersonalHeader, type PersonalPanelProps } from "./shared";

/** Appearance — theme, corners, density, pointer, language and motion (applies instantly). */
export const AppearancePanel = component$<PersonalPanelProps>((props) => {
  return (
    <div class={cx("flex flex-col gap-5", props.class)}>
      <PersonalHeader
        title="Appearance"
        description="Theme, shape and motion. Every change applies instantly and stays in this browser."
        meta="Personal"
      />

      <section class="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-4">
        <SettingsControls
          groups={["theme", "shape", "cursor", "language", "motion"]}
        />
      </section>

      <Link
        href="/cursors/"
        class="flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-1)] px-3.5 py-2.5 text-[12.5px] font-medium text-[var(--text-secondary)] no-underline transition-colors duration-150 hover:border-[var(--accent-border)] hover:text-[var(--accent-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
      >
        <span>
          <span class="block font-semibold text-[var(--text-primary)]">Pointer studio</span>
          <span class="mt-0.5 block text-[11.5px] font-normal text-[var(--text-secondary)]">
            Pick cursor shapes and motion in the cursor studio.
          </span>
        </span>
        <span class="shrink-0 font-mono text-[11px] text-[var(--text-tertiary)]">Open</span>
      </Link>
    </div>
  );
});
