import { $, component$ } from "@qwik.dev/core";
import type { AdvancedSettings } from "~/core/settings";
import { resetSettings, updateSettings, useSettings } from "~/data/settings/qwik";
import { AdvancedPanelView } from "./AdvancedPanelView";
import type { PersonalPanelProps } from "./shared";

/** Advanced — wrapper binding persisted advanced switches and reset. */
export const AdvancedPanel = component$<PersonalPanelProps>((props) => {
  const settings = useSettings();

  const toggle = $((key: keyof AdvancedSettings, next: boolean) => {
    updateSettings({ advanced: { [key]: next } });
  });

  const reset = $(() => {
    resetSettings();
  });

  return (
    <AdvancedPanelView
      class={props.class}
      advanced={settings.value.advanced}
      onToggle$={toggle}
      onReset$={reset}
    />
  );
});
