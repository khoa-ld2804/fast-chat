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
import { withFadeTransition } from "./view-transition";

export type PaletteId = "discord" | "slack" | "linear" | "mono";
export type ThemeMode = "light" | "dark" | "system";
export type EffectiveTheme = Exclude<ThemeMode, "system">;

export interface PaletteSwatchSet {
  background: string;
  surface: string;
  accent: string;
  text: string;
}

export interface PaletteOption {
  id: PaletteId;
  label: string;
  blurb: string;
  /** Preview colors for the palette picker, matched to the effective mode. */
  swatches: Record<EffectiveTheme, PaletteSwatchSet>;
}

/** Palettes implemented in src/styles/palettes.css. */
export const PALETTES: readonly PaletteOption[] = [
  {
    id: "discord",
    label: "Discord",
    blurb: "Deep space navy and electric blurple",
    swatches: {
      dark: {
        background: "#0B0D12",
        surface: "#1A1E2A",
        accent: "#5865F2",
        text: "#F5F7FF",
      },
      light: {
        background: "#FFFFFF",
        surface: "#F4F6FD",
        accent: "#4B57E8",
        text: "#10121A",
      },
    },
  },
  {
    id: "slack",
    label: "Slack",
    blurb: "Aubergine sidebar, Slack blue, green, yellow and red",
    swatches: {
      dark: {
        background: "#1A1D21",
        surface: "#3F0E40",
        accent: "#36C5F0",
        text: "#F8F8F8",
      },
      light: {
        background: "#FFFFFF",
        surface: "#F8F8F8",
        accent: "#611F69",
        text: "#1D1C1D",
      },
    },
  },
  {
    id: "linear",
    label: "Linear",
    blurb: "Measured ink and electric indigo",
    swatches: {
      dark: {
        background: "#08090A",
        surface: "#181A1D",
        accent: "#6E79FF",
        text: "#F8F9FB",
      },
      light: {
        background: "#FCFCFD",
        surface: "#F4F5F8",
        accent: "#4F5BDC",
        text: "#111318",
      },
    },
  },
  {
    id: "mono",
    label: "Mono",
    blurb: "Pure black, pure white, zero hue",
    swatches: {
      dark: {
        background: "#050505",
        surface: "#161616",
        accent: "#FFFFFF",
        text: "#FFFFFF",
      },
      light: {
        background: "#FFFFFF",
        surface: "#F4F4F4",
        accent: "#000000",
        text: "#000000",
      },
    },
  },
];

export const THEME_MODE_KEY = "chat.mode";
export const THEME_PALETTE_KEY = "chat.palette";
export const DEFAULT_THEME_MODE: ThemeMode = "dark";
export const DEFAULT_PALETTE: PaletteId = "discord";

export interface ThemeController {
  mode: Signal<ThemeMode>;
  palette: Signal<PaletteId>;
  effectiveMode: ComputedSignal<EffectiveTheme>;
  setMode: QRL<(mode: ThemeMode) => void>;
  setPalette: QRL<(palette: PaletteId) => void>;
  cycleMode: QRL<() => void>;
}

/** @internal Exported so QRLs can reference it. */
export const PALETTE_IDS: readonly PaletteId[] = PALETTES.map(
  (palette) => palette.id,
);

/** @internal Exported so QRLs can reference it. */
export function isThemeMode(value: string | null): value is ThemeMode {
  return value === "light" || value === "dark" || value === "system";
}

/** @internal Exported so QRLs can reference it. */
export function isPaletteId(value: string | null): value is PaletteId {
  return PALETTE_IDS.some((palette) => palette === value);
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
