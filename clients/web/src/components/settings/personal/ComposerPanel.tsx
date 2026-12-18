import { component$ } from "@qwik.dev/core";
import { SettingsControls } from "~/components/settings/SettingsControls";
import { cx } from "~/components/ui/cx";
import { PersonalHeader, type PersonalPanelProps } from "./shared";

/** Composer & Messages — layout, bubbles, timestamps and how Enter sends. */
export const ComposerPanel = component$<PersonalPanelProps>((props) => {
  return (
    <div class={cx("flex flex-col gap-5", props.class)}>
      <PersonalHeader
        title="Composer & Messages"
        description="How conversations look and how Enter behaves in the composer. Changes apply instantly."
        meta="Personal"
      />

      <section class="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-4">
        <SettingsControls groups={["layout", "composer", "bubbles", "typography", "shape", "timestamps"]} />
      </section>

      <p class="m-0 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
        The Send button always works in both modes. In editor mode, Enter adds a new line and
        Ctrl/⌘+Enter sends.
      </p>
    </div>
  );
});
