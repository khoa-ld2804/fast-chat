/* Persisted design preferences + send-mode hook (SSR-safe). */
import { isBrowser, useSignal, useVisibleTask$, type Signal } from "@qwik.dev/core";
import {
  DEFAULT_DESIGN_SETTINGS,
  DESIGN_SETTINGS_EVENT,
  DESIGN_SETTINGS_KEY,
  densityScale,
  normalizeDesignSettings,
  parseDesignSettings,
  uiFontScale,
  type DesignSettings,
  type SendModeId,
} from "~/core/appearance/design";
import { withFadeTransition } from "~/lib/view-transition";

export { DESIGN_SETTINGS_EVENT, DESIGN_SETTINGS_KEY };

export function loadDesignSettings(): DesignSettings {
  if (!isBrowser) return { ...DEFAULT_DESIGN_SETTINGS };
  try {
    return parseDesignSettings(localStorage.getItem(DESIGN_SETTINGS_KEY));
  } catch {
    return { ...DEFAULT_DESIGN_SETTINGS };
  }
}

export function applyDesignSettings(settings: DesignSettings): void {
  if (!isBrowser) return;
  const normalized = normalizeDesignSettings(settings);
  const root = document.documentElement;
  root.dataset.radius = normalized.radius;
  root.dataset.density = normalized.density;
  root.dataset.messages = normalized.messageLayout;
  root.dataset.bubblesMine = normalized.bubbleStyleMine;
  root.dataset.bubblesOther = normalized.bubbleStyleOther;
  // Legacy mirrors (kept in sync for old consumers / pre-hydration CSS).
  root.dataset.bubbles = normalized.bubbleStyle;
  root.dataset.bubbleMine = normalized.bubbleMine ? "on" : "off";
  root.lang = normalized.language;
  root.dataset.sendMode = normalized.sendMode;
  root.dataset.motion = normalized.reduceMotion ? "reduced" : "full";
  root.dataset.timestamps = normalized.showTimestamps ? "on" : "off";
  root.style.setProperty("--density-scale", String(densityScale(normalized.textDensity)));
  root.style.setProperty("--font-size-message", `${normalized.fontSizeMessage}px`);
  root.style.setProperty("--font-size-ui", `${normalized.fontSizeUi}px`);
  root.style.setProperty("--ui-font-scale", String(uiFontScale(normalized.fontSizeUi)));
}

/** Reactive send-key preference; SSR-safe initial value is "enter". */
export function useSendMode(): Signal<SendModeId> {
  return useDesignSetting("sendMode", "enter");
}

/** Reactive message layout; SSR-safe initial value is bubbles. */
export function useMessageLayout(): Signal<DesignSettings["messageLayout"]> {
  return useDesignSetting("messageLayout", "bubbles");
}

function useDesignSetting<K extends "sendMode" | "messageLayout">(
  key: K,
  fallback: DesignSettings[K],
): Signal<DesignSettings[K]> {
  const value = useSignal<DesignSettings[K]>(fallback);
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    if (!isBrowser) return;
    const sync = (next?: DesignSettings) => {
      value.value = (next ?? loadDesignSettings())[key];
    };
    sync();
    const onSettings = (event: Event) => {
      sync(normalizeDesignSettings((event as CustomEvent<unknown>).detail));
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key !== DESIGN_SETTINGS_KEY) return;
      sync(parseDesignSettings(event.newValue));
    };
    window.addEventListener(DESIGN_SETTINGS_EVENT, onSettings);
    window.addEventListener("storage", onStorage);
    cleanup(() => {
      window.removeEventListener(DESIGN_SETTINGS_EVENT, onSettings);
      window.removeEventListener("storage", onStorage);
    });
  });
  return value;
}

/** Persist, apply immediately, and notify DesignTheme (other tabs stay in sync).
 * Accepts partial/legacy payloads: normalize fills missing fields and migrates
 * `{bubbleStyle, bubbleMine}` so older callers keep working until UI catches up. */
let lastFadeAt = 0;

export function saveDesignSettings(settings: DesignSettings | Partial<DesignSettings>): void {
  if (!isBrowser) return;
  const normalized = normalizeDesignSettings(settings);
  const apply = () => {
    applyDesignSettings(normalized);
    window.dispatchEvent(
      new CustomEvent<DesignSettings>(DESIGN_SETTINGS_EVENT, { detail: normalized }),
    );
  };
  // Toggling Reduce motion itself must not start a cross-fade in either
  // direction; the next theme/palette switch uses the new setting.
  const root = document.documentElement;
  const nextMotion = normalized.reduceMotion ? "reduced" : "full";
  const motionChanged = root.dataset.motion !== undefined && root.dataset.motion !== nextMotion;
  // Continuous slider drags emit many saves per frame; skip the cross-fade while
  // a previous 240ms root ViewTransition may still be active (overlap skips + errors).
  const now = Date.now();
  if (!normalized.reduceMotion && !motionChanged && now - lastFadeAt > 260) {
    lastFadeAt = now;
    withFadeTransition(apply);
  } else {
    apply();
  }
  try {
    localStorage.setItem(DESIGN_SETTINGS_KEY, JSON.stringify(normalized));
  } catch {
    /* Storage can be unavailable; the live attributes still apply in this tab. */
  }
}
