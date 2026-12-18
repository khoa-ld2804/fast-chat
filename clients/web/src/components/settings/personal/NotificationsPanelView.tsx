import { component$, type QRL } from "@qwik.dev/core";
import { Button } from "~/components/ui/Button";
import { cx } from "~/components/ui/cx";
import type { NotificationSettings } from "~/core/settings";
import type { DesktopPermission } from "./notificationFx";
import {
  Feedback,
  PersonalHeader,
  type PersonalPanelProps,
  SettingRow,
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
    description: "Play a soft two-note chime for new messages while the window is focused.",
  },
  {
    key: "desktopAlerts",
    label: "Desktop alerts",
    description: "Show a system notification when the window is in the background.",
  },
  {
    key: "weeklyDigest",
    label: "Weekly summary",
    description: "A short email-style digest of unread channels and mentions.",
  },
];

const PERMISSION_LABEL: Record<DesktopPermission, string> = {
  granted: "Allowed",
  denied: "Blocked",
  default: "Not requested",
  unsupported: "Unsupported",
};

export interface NotificationsPanelViewProps extends PersonalPanelProps {
  notifications: NotificationSettings;
  permission: DesktopPermission;
  feedback: string;
  onToggle$: QRL<(key: keyof NotificationSettings, next: boolean) => void>;
  onEnableDesktop$: QRL<() => void>;
  onTestDesktop$: QRL<() => void>;
  onTestSound$: QRL<() => void>;
}

/** Notifications — presentational toggles + working browser alert/sound tests. */
export const NotificationsPanelView = component$<NotificationsPanelViewProps>((props) => {
  const desktopReady = props.permission === "granted";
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

      <SettingsCard
        title="Desktop alerts & sounds"
        description="Runs locally in this browser. Alerts are only sent after you allow them."
      >
        <SettingRow
          label={`Browser permission: ${PERMISSION_LABEL[props.permission]}`}
          description="Desktop alerts appear only while this site has notification permission."
        >
          {!desktopReady && props.permission !== "unsupported" && (
            <Button
              variant="secondary"
              size="sm"
              class="mt-0.5 shrink-0 h-auto! min-h-8 max-w-full shrink! whitespace-normal! py-1 text-center leading-tight"
              onClick$={() => props.onEnableDesktop$()}
            >
              {props.permission === "denied" ? "Recheck permission" : "Allow alerts"}
            </Button>
          )}
          {props.permission === "denied" && (
            <Button
              variant="ghost"
              size="sm"
              class="mt-0.5 h-auto! min-h-8 max-w-full shrink! whitespace-normal! py-1 text-center leading-tight"
              onClick$={() => props.onEnableDesktop$()}
            >
              How to unblock
            </Button>
          )}
        </SettingRow>
        <SettingRow
          label="Try it"
          description="Send a test system notification or play the message chime."
        >
          <div class="mt-0.5 flex min-w-0 max-w-full flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              class="h-auto! min-h-8 max-w-full shrink! whitespace-normal! py-1 text-center leading-tight"
              disabled={props.permission === "unsupported"}
              onClick$={() => props.onTestDesktop$()}
            >
              Test alert
            </Button>
            <Button variant="ghost" size="sm" class="h-auto! min-h-8 max-w-full shrink! whitespace-normal! py-1 text-center leading-tight" onClick$={() => props.onTestSound$()}>
              Test chime
            </Button>
          </div>
        </SettingRow>
      </SettingsCard>

      {props.feedback ? (
        <Feedback message={props.feedback} tone="muted" />
      ) : (
        <Feedback message="No desktop permission requested yet." tone="muted" />
      )}
    </div>
  );
});
