import { $, component$, useSignal } from "@qwik.dev/core";
import { Link } from "@qwik.dev/router";
import { Button } from "~/components/ui/Button";
import { cx } from "~/components/ui/cx";
import {
  resetSettings,
  updateSettings,
  useSettings,
  type AdvancedSettings,
} from "~/lib/settings";
import {
  Feedback,
  PersonalHeader,
  SettingRow,
  SettingsCard,
  ToggleRow,
  type PersonalPanelProps,
} from "./shared";

const TOGGLES: readonly {
  key: keyof AdvancedSettings;
  label: string;
  description: string;
}[] = [
  {
    key: "telemetry",
    label: "Share anonymous diagnostics",
    description: "Send crash and performance counters. Off by default in the preview.",
  },
  {
    key: "autoDownload",
    label: "Auto-download attachments",
    description: "Save images and files from channels you follow without asking.",
  },
  {
    key: "developerMode",
    label: "Developer mode",
    description: "Expose extra build details and the raw preview state in the console.",
  },
];

/** Advanced — diagnostics, downloads, developer tools and resetting personal prefs. */
export const AdvancedPanel = component$<PersonalPanelProps>((props) => {
  const settings = useSettings();
  const feedback = useSignal("");

  const toggle = $((key: keyof AdvancedSettings, next: boolean) => {
    updateSettings({ advanced: { [key]: next } });
    feedback.value = "";
  });

  const resetPersonal = $(() => {
    resetSettings();
    feedback.value = "Personal preferences reset";
  });

  return (
    <div class={cx("flex flex-col gap-5", props.class)}>
      <PersonalHeader
        title="Advanced"
        description="Less-used preferences plus a way to reset your personal settings."
        meta="Personal"
      />

      <SettingsCard title="Diagnostics and tools">
        {TOGGLES.map((row) => (
          <ToggleRow
            key={row.key}
            label={row.label}
            description={row.description}
            checked={settings.value.advanced[row.key]}
            onChange$={(next) => toggle(row.key, next)}
          />
        ))}
      </SettingsCard>

      <SettingsCard
        title="Reset personal preferences"
        description="Restores profile fields, notifications, privacy and advanced switches to defaults. Appearance and workspace data stay as they are."
      >
        <div class="flex flex-wrap items-center justify-between gap-3">
          <Feedback message={feedback.value} tone={feedback.value ? "ok" : "muted"} />
          <Button variant="secondary" size="sm" onClick$={() => resetPersonal()}>
            Reset personal settings
          </Button>
        </div>
      </SettingsCard>

      <SettingsCard title="About this build">
        <SettingRow label="Version" description="Preview build on Qwik 2 RC with local mock data.">
          <span class="mt-0.5 shrink-0 font-mono text-[11px] text-[var(--text-tertiary)]">
            preview
          </span>
        </SettingRow>
        <SettingRow
          label="Design lab"
          description="Browse tokens, components and specimens."
        >
          <Link
            href="/design/"
            class="mt-0.5 shrink-0 text-[12px] font-medium text-[var(--accent-text)] underline decoration-[var(--accent-border)] underline-offset-2 hover:decoration-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          >
            Open lab
          </Link>
        </SettingRow>
        <SettingRow label="Template gallery" description="Preview the workspace templates.">
          <Link
            href="/templates"
            class="mt-0.5 shrink-0 text-[12px] font-medium text-[var(--accent-text)] underline decoration-[var(--accent-border)] underline-offset-2 hover:decoration-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          >
            Open templates
          </Link>
        </SettingRow>
      </SettingsCard>
    </div>
  );
});
