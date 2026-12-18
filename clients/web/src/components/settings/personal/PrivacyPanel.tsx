import { $, component$ } from "@qwik.dev/core";
import { isDmPolicy, type PrivacySettings } from "~/core/settings";
import { updateSettings, useSettings } from "~/data/settings/qwik";
import { PrivacyPanelView } from "./PrivacyPanelView";
import type { PersonalPanelProps } from "./shared";

/** Privacy & Safety — wrapper binding persisted privacy settings. */
export const PrivacyPanel = component$<PersonalPanelProps>((props) => {
  const settings = useSettings();

  const toggle = $(
    (key: "readReceipts" | "typingIndicators" | "showPresence", next: boolean) => {
      updateSettings({ privacy: { [key]: next } satisfies Partial<PrivacySettings> });
    },
  );

  const setDmPolicy = $((value: string) => {
    if (!isDmPolicy(value)) return;
    updateSettings({ privacy: { dmPolicy: value } });
  });

  return (
    <PrivacyPanelView
      class={props.class}
      privacy={settings.value.privacy}
      onToggle$={toggle}
      onDmPolicy$={setDmPolicy}
    />
  );
});
