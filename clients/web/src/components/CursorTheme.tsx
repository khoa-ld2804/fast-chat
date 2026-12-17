import { component$, useVisibleTask$ } from "@qwik.dev/core";
import {
  CURSOR_SETTINGS_EVENT,
  CURSOR_SETTINGS_KEY,
  applyCursorSettings,
  clearCursorOverrides,
  loadCursorSettings,
  normalizeCursorSettings,
  parseCursorSettings,
  type CursorSettings,
} from "~/lib/cursor";

/**
 * Root engine for the cursor studio: applies saved shape, colors, size and
 * motion to the whole document, follows palette/mode changes, and keeps
 * other tabs in sync. Static palette rules stay as the pre-hydration fallback.
 */
export const CursorTheme = component$(() => {
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    const root = document.documentElement;
    let current: CursorSettings = loadCursorSettings();
    let disposed = false;

    const apply = (next: CursorSettings) => {
      current = next;
      void applyCursorSettings(next).catch(() => undefined);
    };

    apply(current);

    const onSettings = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      apply(normalizeCursorSettings(detail));
    };

    const onStorage = (event: StorageEvent) => {
      if (event.key !== CURSOR_SETTINGS_KEY) return;
      apply(parseCursorSettings(event.newValue));
    };

    window.addEventListener(CURSOR_SETTINGS_EVENT, onSettings);
    window.addEventListener("storage", onStorage);

    const observer = new MutationObserver(() => {
      if (!disposed) apply(current);
    });
    observer.observe(root, {
      attributes: true,
      attributeFilter: ["class", "data-palette"],
    });

    cleanup(() => {
      disposed = true;
      window.removeEventListener(CURSOR_SETTINGS_EVENT, onSettings);
      window.removeEventListener("storage", onStorage);
      observer.disconnect();
      clearCursorOverrides();
    });
  });

  return <></>;
});
