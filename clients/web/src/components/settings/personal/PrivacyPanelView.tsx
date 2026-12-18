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
            class={cx(selectClass, "mt-0.5 w-auto min-w-0 max-w-full shrink-0 sm:min-w-[164px]")}
          >
            {DM_POLICY_OPTIONS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </SettingRow>
      </SettingsCard>

      <SettingsCard title="Safety">
        <SettingRow
          label="Reports and blocks"
          description="Reports go to workspace moderators and blocks hide messages in both directions. Moderation queue and blocking controls are local mock states in this build."
        />
      </SettingsCard>

      <section
        class="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-4"
        aria-label="Privacy preview"
      >
        <h3 class="m-0 font-display text-[14px] font-bold tracking-[-0.015em] text-[var(--text-primary)]">
          What others see right now
        </h3>
        <ul class="m-0 mt-2.5 flex list-none flex-col gap-1.5 p-0 text-[11.5px] leading-snug text-[var(--text-secondary)]">
          <li>
            {props.privacy.readReceipts
              ? "Read receipts are on — people can see when you've read their messages."
              : "Read receipts are off — your read state stays private."}
          </li>
          <li>
            {props.privacy.typingIndicators
              ? "Typing indicators are on — others see the typing dots while you reply."
              : "Typing indicators are off — the typing dots stay hidden."}
          </li>
          <li>
            {props.privacy.showPresence
              ? "Your presence and status note are visible in member lists."
              : "Your presence shows as offline; your status note stays hidden."}
          </li>
          <li>{dmHint.value}</li>
        </ul>
      </section>
    </div>
  );
});
