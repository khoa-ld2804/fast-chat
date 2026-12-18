/* Root appearance effect engine: design presets (client only). */
import { component$, useVisibleTask$ } from "@qwik.dev/core";
import {
  normalizeDesignSettings,
  parseDesignSettings,
  type DesignSettings,
} from "~/core/appearance/design";
import {
  DESIGN_SETTINGS_EVENT,
  DESIGN_SETTINGS_KEY,
  applyDesignSettings,
  loadDesignSettings,
} from "./design";
import { initAppearancePreferencesSync } from "./preferences";

/**
 * Root engine for design preferences (corner radius + density). Applies saved
 * data attributes to <html>, listens for design-lab changes and cross-tab
 * storage updates. The inline boot script paints the same attributes early.
 * Also wires the lightweight local-cache ↔ remote sync hooks (no network
 * work until a transport is configured).
 */
export const DesignThemeEngine = component$(() => {
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    const root = document.documentElement;
    let current: DesignSettings = loadDesignSettings();

    applyDesignSettings(current);
    initAppearancePreferencesSync();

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
      delete root.dataset.bubblesMine;
      delete root.dataset.bubblesOther;
      delete root.dataset.bubbleMine;
      delete root.dataset.sendMode;
      delete root.dataset.motion;
      delete root.dataset.timestamps;
      root.style.removeProperty("--density-scale");
      root.style.removeProperty("--font-size-message");
      root.style.removeProperty("--font-size-ui");
      root.style.removeProperty("--ui-font-scale");
    });
  });

  return <></>;
});

