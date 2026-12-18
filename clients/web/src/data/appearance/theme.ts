/* Persisted theme mode/palette + reactive controller (SSR-safe). */
import {
  $,
  isBrowser,
  useComputed$,
  useSignal,
  useVisibleTask$,
  type ComputedSignal,
  type QRL,
  type Signal,
} from "@qwik.dev/core";
import {
  DEFAULT_PALETTE,
  DEFAULT_THEME_MODE,
  THEME_MODE_KEY,
  THEME_PALETTE_KEY,
  isPaletteId,
  isThemeMode,
  type EffectiveTheme,
  type PaletteId,
  type ThemeMode,
} from "~/core/appearance/theme";
import { withFadeTransition } from "~/lib/view-transition";

export { THEME_MODE_KEY, THEME_PALETTE_KEY };

export interface ThemeController {
  mode: Signal<ThemeMode>;
  palette: Signal<PaletteId>;
  effectiveMode: ComputedSignal<EffectiveTheme>;
  setMode: QRL<(mode: ThemeMode) => void>;
  setPalette: QRL<(palette: PaletteId) => void>;
  cycleMode: QRL<() => void>;
}

/** @internal Exported so QRLs can reference it. */
export function applyTheme(mode: ThemeMode, palette: PaletteId): void {
  if (!isBrowser) return;

  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const dark = mode === "dark" || (mode === "system" && prefersDark);
  const root = document.documentElement;

  root.classList.toggle("dark", dark);
  root.dataset.palette = palette;
}

/** Persist and apply. Exported so QRLs can reference it. */
export function commitTheme(mode: ThemeMode, palette: PaletteId): void {
  if (!isBrowser) return;

  try {
    localStorage.setItem(THEME_MODE_KEY, mode);
    localStorage.setItem(THEME_PALETTE_KEY, palette);
  } catch {
    /* Storage can be unavailable (private mode); the theme still applies. */
  }
  withFadeTransition(() => applyTheme(mode, palette));
}

/**
 * Reads the stored theme on the client, keeps the document element in sync,
 * and exposes serializable setters for UI controls. SSR always renders the
 * deterministic dark/discord default; the root boot script paints it early.
 */
export function useThemeController(): ThemeController {
  const mode = useSignal<ThemeMode>(DEFAULT_THEME_MODE);
  const palette = useSignal<PaletteId>(DEFAULT_PALETTE);
  const systemDark = useSignal(false);

  const effectiveMode = useComputed$<EffectiveTheme>(() =>
    mode.value === "system" ? (systemDark.value ? "dark" : "light") : mode.value,
  );

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(() => {
    if (!isBrowser) return;

    try {
      const storedMode = localStorage.getItem(THEME_MODE_KEY);
      const storedPalette = localStorage.getItem(THEME_PALETTE_KEY);

      if (isThemeMode(storedMode)) mode.value = storedMode;
      if (isPaletteId(storedPalette)) palette.value = storedPalette;
    } catch {
      /* Storage can be unavailable (private mode); defaults stay. */
    }

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => {
      systemDark.value = media.matches;
      applyTheme(mode.value, palette.value);
    };

    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  });

  const setMode = $((next: ThemeMode) => {
    mode.value = next;
    commitTheme(next, palette.value);
  });

  const setPalette = $((next: PaletteId) => {
    palette.value = next;
    commitTheme(mode.value, next);
  });

  const cycleMode = $(() => {
    const next: ThemeMode = mode.value === "dark" ? "light" : "dark";
    mode.value = next;
    commitTheme(next, palette.value);
  });

  return { mode, palette, effectiveMode, setMode, setPalette, cycleMode };
}
