import { $, component$, isBrowser, useSignal, useVisibleTask$ } from "@qwik.dev/core";
import type { NotificationSettings } from "~/core/settings";
import { updateSettings, useSettings } from "~/data/settings/qwik";
import {
  getDesktopPermission,
  playMessageChime,
  requestDesktopPermission,
  showDesktopNotification,
  type DesktopPermission,
} from "./notificationFx";
import { NotificationsPanelView } from "./NotificationsPanelView";
import type { PersonalPanelProps } from "./shared";

function permissionMessage(permission: DesktopPermission): string {
  switch (permission) {
    case "granted":
      return "Desktop alerts allowed for this browser.";
    case "denied":
      return "Desktop alerts are blocked in browser site settings.";
    case "unsupported":
      return "This browser doesn't support desktop notifications.";
    default:
      return "Desktop alerts need browser permission before a test can be sent.";
  }
}

/** Notifications — wrapper binding persisted toggles + live browser alerts/sound. */
export const NotificationsPanel = component$<PersonalPanelProps>((props) => {
  const settings = useSettings();
  const permission = useSignal<DesktopPermission>("default");
  const feedback = useSignal("");

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(() => {
    if (!isBrowser) return;
    permission.value = getDesktopPermission();
  });

  const enableDesktop = $(async () => {
    const next = await requestDesktopPermission();
    permission.value = next;
    feedback.value = permissionMessage(next);
    if (next === "granted") {
      showDesktopNotification("Fast Chat", "Desktop alerts are on. You'll see mentions here.");
    }
  });

  const testDesktop = $(() => {
    if (permission.value === "granted") {
      const sent = showDesktopNotification("Fast Chat", "Test alert — mentions and replies will appear like this.");
      feedback.value = sent
        ? "Test notification sent."
        : "Couldn't show the test notification. Check browser settings.";
      return;
    }
    void enableDesktop();
  });

  const testSound = $(() => {
    const played = playMessageChime();
    feedback.value = played
      ? "Played the message chime."
      : "Audio is unavailable in this browser or blocked until interaction.";
  });

  const toggle = $((key: keyof NotificationSettings, next: boolean) => {
    updateSettings({ notifications: { [key]: next } });
    if (key === "desktopAlerts") {
      if (next) {
        void enableDesktop();
      } else {
        feedback.value = "Desktop alerts turned off.";
      }
    } else if (key === "messageSounds") {
      if (next) {
        const played = playMessageChime();
        feedback.value = played
          ? "Message sounds on — played a preview chime."
          : "Message sounds on. Audio is unavailable in this browser.";
      } else {
        feedback.value = "Message sounds off.";
      }
    }
  });

  return (
    <NotificationsPanelView
      class={props.class}
      notifications={settings.value.notifications}
      permission={permission.value}
      feedback={feedback.value}
      onToggle$={toggle}
      onEnableDesktop$={enableDesktop}
      onTestDesktop$={testDesktop}
      onTestSound$={testSound}
    />
  );
});
