import { component$ } from "@qwik.dev/core";
import { SettingsControls } from "~/components/settings/SettingsControls";
import { cx } from "~/components/ui/cx";
import { PersonalHeader, type PersonalPanelProps } from "./shared";

/** Appearance — theme, corners, density, language and motion (applies instantly). */
export const AppearancePanel = component$<PersonalPanelProps>((props) => {
  return (
    <div class={cx("flex flex-col gap-5", props.class)}>
      <PersonalHeader
        title="Appearance"
        description="Theme, shape and motion. Every change applies instantly and stays in this browser."
        meta="Personal"
      />

      <section class="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-4">
        <SettingsControls groups={["theme", "shape", "typography", "language", "motion"]} />
      </section>
    </div>
  );
});
