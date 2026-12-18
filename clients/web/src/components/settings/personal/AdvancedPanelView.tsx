import { $, component$, useSignal, type QRL } from "@qwik.dev/core";
import { Link } from "@qwik.dev/router";
import { Button } from "~/components/ui/Button";
import { cx } from "~/components/ui/cx";
import type { AdvancedSettings } from "~/core/settings";
import { IS_PREVIEW_BUILD } from "~/preview-settings";
import {
  Feedback,
  PersonalHeader,
  type PersonalPanelProps,
  SettingRow,
  SettingsCard,
  ToggleRow,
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

export interface AdvancedPanelViewProps extends PersonalPanelProps {
  advanced: AdvancedSettings;
  onToggle$: QRL<(key: keyof AdvancedSettings, next: boolean) => void>;
  onReset$: QRL<() => void>;
}

/** Advanced — presentational diagnostics, downloads, developer tools and reset. */
export const AdvancedPanelView = component$<AdvancedPanelViewProps>((props) => {
  const feedback = useSignal("");

  const toggle = $((key: keyof AdvancedSettings, next: boolean) => {
    props.onToggle$(key, next);
    feedback.value = "";
  });

  const resetPersonal = $(() => {
    props.onReset$();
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
            checked={props.advanced[row.key]}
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
          <Button variant="secondary" size="sm" class="h-auto! min-h-8 max-w-full shrink! whitespace-normal! py-1 text-center leading-tight" onClick$={() => resetPersonal()}>
            Reset personal settings
          </Button>
        </div>
      </SettingsCard>

      <SettingsCard title="About this build">
        <SettingRow
          label="Version"
          description={
            IS_PREVIEW_BUILD
              ? "Preview build on Qwik 2 RC with local mock data."
              : "Fast Chat — chat, but fast. Qwik 2 RC shell with local mock data."
          }
        >
          <span class="mt-0.5 shrink-0 font-mono text-[11px] text-[var(--text-tertiary)]">
            {IS_PREVIEW_BUILD ? "preview" : "app"}
          </span>
        </SettingRow>
        {IS_PREVIEW_BUILD && (
          <>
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
          </>
        )}
      </SettingsCard>
    </div>
  );
});
