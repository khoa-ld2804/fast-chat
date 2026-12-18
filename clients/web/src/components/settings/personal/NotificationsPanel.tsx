import { $, component$ } from "@qwik.dev/core";
import type { NotificationSettings } from "~/core/settings";
import { updateSettings, useSettings } from "~/data/settings/qwik";
import { NotificationsPanelView } from "./NotificationsPanelView";
import type { PersonalPanelProps } from "./shared";

/** Notifications — wrapper binding persisted notification toggles. */
export const NotificationsPanel = component$<PersonalPanelProps>((props) => {
  const settings = useSettings();

  const toggle = $((key: keyof NotificationSettings, next: boolean) => {
    updateSettings({ notifications: { [key]: next } });
  });

  return (
    <NotificationsPanelView
      class={props.class}
      notifications={settings.value.notifications}
      onToggle$={toggle}
    />
  );
});
