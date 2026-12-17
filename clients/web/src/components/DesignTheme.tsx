import { component$, useVisibleTask$ } from "@qwik.dev/core";
import {
  DESIGN_SETTINGS_EVENT,
  DESIGN_SETTINGS_KEY,
  applyDesignSettings,
  loadDesignSettings,
  normalizeDesignSettings,
  parseDesignSettings,
  type DesignSettings,
} from "~/lib/design";

/**
 * Root engine for design preferences (corner radius + density). Applies saved
 * data attributes to <html>, listens for design-lab changes and cross-tab
 * storage updates. The inline boot script paints the same attributes early.
 */
export const DesignTheme = component$(() => {
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    const root = document.documentElement;
    let current: DesignSettings = loadDesignSettings();

    applyDesignSettings(current);

    const onSettings = (event: Event) => {
      current = normalizeDesignSettings((event as CustomEvent<unknown>).detail);
      applyDesignSettings(current);
    };

    const onStorage = (event: StorageEvent) => {
      if (event.key !== DESIGN_SETTINGS_KEY) return;
      current = parseDesignSettings(event.newValue);
      applyDesignSettings(current);
    };

    window.addEventListener(DESIGN_SETTINGS_EVENT, onSettings);
    window.addEventListener("storage", onStorage);

    cleanup(() => {
      window.removeEventListener(DESIGN_SETTINGS_EVENT, onSettings);
      window.removeEventListener("storage", onStorage);
      delete root.dataset.radius;
      delete root.dataset.density;
      delete root.dataset.messages;
      delete root.dataset.bubbles;
      delete root.dataset.bubbleMine;
      delete root.dataset.sendMode;
      delete root.dataset.motion;
      delete root.dataset.timestamps;
    });
  });

  return <></>;
});
