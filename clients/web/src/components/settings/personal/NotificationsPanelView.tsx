import { component$, type QRL } from "@qwik.dev/core";
import { cx } from "~/components/ui/cx";
import type { NotificationSettings } from "~/core/settings";
import {
  PersonalHeader,
  type PersonalPanelProps,
  SettingsCard,
  ToggleRow,
} from "./shared";

const ROWS: readonly {
  key: keyof NotificationSettings;
  label: string;
  description: string;
}[] = [
  {
    key: "directMessages",
    label: "Direct messages",
    description: "Notify me when someone writes to me directly.",
  },
  {
    key: "mentions",
    label: "Mentions and replies",
    description: "Notify me when I am mentioned or a thread I follow continues.",
  },
  {
    key: "messageSounds",
    label: "Message sounds",
    description: "Play a soft chime for new messages while the window is focused.",
  },
  {
    key: "desktopAlerts",
    label: "Desktop alerts",
    description: "Show a desktop notification when the window is in the background.",
  },
  {
    key: "weeklyDigest",
    label: "Weekly summary",
    description: "A short email-style digest of unread channels and mentions.",
  },
];

export interface NotificationsPanelViewProps extends PersonalPanelProps {
  notifications: NotificationSettings;
  onToggle$: QRL<(key: keyof NotificationSettings, next: boolean) => void>;
}

/** Notifications — presentational per-user notification toggles. */
export const NotificationsPanelView = component$<NotificationsPanelViewProps>((props) => {
  return (
    <div class={cx("flex flex-col gap-5", props.class)}>
      <PersonalHeader
        title="Notifications"
        description="Choose what gets your attention. Changes save automatically in this browser."
        meta="Personal"
      />

      <SettingsCard title="Notify me about">
        {ROWS.map((row) => (
          <ToggleRow
            key={row.key}
            label={row.label}
            description={row.description}
            checked={props.notifications[row.key]}
            onChange$={(next) => props.onToggle$(row.key, next)}
          />
        ))}
      </SettingsCard>

      <p class="m-0 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
        Preview note: notifications are stored locally and no system permission is requested.
      </p>
    </div>
  );
});
