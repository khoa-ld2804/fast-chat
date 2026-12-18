import { component$, useComputed$, type QRL } from "@qwik.dev/core";
import { cx } from "~/components/ui/cx";
import {
  DM_POLICY_OPTIONS,
  type PrivacySettings,
} from "~/core/settings";
import {
  PersonalHeader,
  type PersonalPanelProps,
  SettingRow,
  SettingsCard,
  ToggleRow,
  selectClass,
} from "./shared";

const TOGGLES: readonly {
  key: "readReceipts" | "typingIndicators" | "showPresence";
  label: string;
  description: string;
}[] = [
  {
    key: "readReceipts",
    label: "Read receipts",
    description: "Let people see when you have read their messages.",
  },
  {
    key: "typingIndicators",
    label: "Typing indicators",
    description: "Show others when you are typing a reply.",
  },
  {
    key: "showPresence",
    label: "Show my presence",
    description: "Display your online status and status note to others.",
  },
];

export interface PrivacyPanelViewProps extends PersonalPanelProps {
  privacy: PrivacySettings;
  onToggle$: QRL<
    (key: "readReceipts" | "typingIndicators" | "showPresence", next: boolean) => void
  >;
  onDmPolicy$: QRL<(value: string) => void>;
}

/** Privacy & Safety — presentational read receipts, typing, presence and DM policy. */
export const PrivacyPanelView = component$<PrivacyPanelViewProps>((props) => {
  const dmHint = useComputed$(
    () => DM_POLICY_OPTIONS.find((option) => option.id === props.privacy.dmPolicy)?.hint ?? "",
  );

  return (
    <div class={cx("flex flex-col gap-5", props.class)}>
      <PersonalHeader
        title="Privacy & Safety"
        description="Control what others can see and who can start a conversation with you. Changes save automatically."
        meta="Personal"
      />

      <SettingsCard title="Visibility">
        {TOGGLES.map((row) => (
          <ToggleRow
            key={row.key}
            label={row.label}
            description={row.description}
            checked={props.privacy[row.key]}
            onChange$={(next) => props.onToggle$(row.key, next)}
          />
        ))}
      </SettingsCard>

      <SettingsCard title="Direct messages">
        <SettingRow label="Who can message you" description={dmHint.value}>
          <select
            aria-label="Who can message you"
            value={props.privacy.dmPolicy}
            onChange$={(_, el) => props.onDmPolicy$(el.value)}
            class={cx(selectClass, "mt-0.5 w-auto min-w-[164px] shrink-0")}
          >
            {DM_POLICY_OPTIONS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </SettingRow>
      </SettingsCard>

      <SettingsCard title="Safety" description="Preview-only safeguards.">
        <SettingRow
          label="Reports and blocks"
          description="In the full app, reports go to workspace moderators and blocks hide messages in both directions. Neither is wired into this mock preview yet."
        />
      </SettingsCard>
    </div>
  );
});
