/* Persisted personal settings store + reactive hook (SSR-safe). */
import { isBrowser, useSignal, useVisibleTask$, type Signal } from "@qwik.dev/core";
import { normalizeSettings, parseSettings } from "~/core/settings/normalize";
import type { SettingsPatch, SettingsState } from "~/core/settings/types";

export const SETTINGS_STORAGE_KEY = "chat.settings.v1";
export const SETTINGS_EVENT = "chat:settings-change";

export function loadSettings(): SettingsState {
  if (!isBrowser) return normalizeSettings(null);
  try {
    return parseSettings(localStorage.getItem(SETTINGS_STORAGE_KEY));
  } catch {
    return normalizeSettings(null);
  }
}

/** Persist, notify listeners, and mirror cross-tab updates via storage events. */
export function saveSettings(settings: SettingsState): SettingsState {
  const normalized = normalizeSettings(settings);
  if (!isBrowser) return normalized;
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    /* Storage can be unavailable; the live event still notifies this tab. */
  }
  window.dispatchEvent(
    new CustomEvent<SettingsState>(SETTINGS_EVENT, { detail: normalized }),
  );
  return normalized;
}

/** Deep-merge a partial patch onto the stored settings and persist. */
export function updateSettings(patch: SettingsPatch): SettingsState {
  const current = loadSettings();
  return saveSettings({
    profile: { ...current.profile, ...(patch.profile ?? {}) },
    notifications: { ...current.notifications, ...(patch.notifications ?? {}) },
    privacy: { ...current.privacy, ...(patch.privacy ?? {}) },
    advanced: { ...current.advanced, ...(patch.advanced ?? {}) },
  });
}

export function resetSettings(): SettingsState {
  return saveSettings(normalizeSettings(null));
}

/** Reactive settings shared by panels via events + storage (SSR default first). */
export function useSettings(): Signal<SettingsState> {
  const settings = useSignal<SettingsState>(normalizeSettings(null));
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    if (!isBrowser) return;
    const sync = (next?: SettingsState) => {
      settings.value = next ?? loadSettings();
    };
    sync();
    const onSettings = (event: Event) => {
      sync(normalizeSettings((event as CustomEvent<unknown>).detail));
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key !== SETTINGS_STORAGE_KEY) return;
      settings.value = parseSettings(event.newValue);
    };
    window.addEventListener(SETTINGS_EVENT, onSettings);
    window.addEventListener("storage", onStorage);
    cleanup(() => {
      window.removeEventListener(SETTINGS_EVENT, onSettings);
      window.removeEventListener("storage", onStorage);
    });
  });
  return settings;
}
