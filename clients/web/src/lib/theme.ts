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
    blurb: "Lifted navy and electric blurple",
    swatches: {
      dark: {
        background: "#141821",
        surface: "#242A39",
        accent: "#5662F0",
        text: "#F4F6FC",
      },
      light: {
        background: "#F1F3F8",
        surface: "#FCFDFF",
        accent: "#4653E0",
        text: "#0E1017",
      },
    },
  },
  {
    id: "slack",
    label: "Slack",
    blurb: "Aubergine sidebar, Slack blue, green, yellow and red",
    swatches: {
      dark: {
        background: "#202428",
        surface: "#31363C",
        accent: "#36C5F0",
        text: "#F7F8F9",
      },
      light: {
        background: "#F3F3F3",
        surface: "#FCFCFC",
        accent: "#611F69",
        text: "#1A1A1C",
      },
    },
  },
  {
    id: "linear",
    label: "Linear",
    blurb: "Measured ink and electric indigo",
    swatches: {
      dark: {
        background: "#121317",
        surface: "#22252B",
        accent: "#6E79FF",
        text: "#F4F6FA",
      },
      light: {
        background: "#F3F4F7",
        surface: "#FCFCFE",
        accent: "#4652D9",
        text: "#0D0F14",
      },
    },
  },
  {
    id: "mono",
    label: "Mono",
    blurb: "Toned paper and lifted grays, zero hue",
    swatches: {
      dark: {
        background: "#151515",
        surface: "#262626",
        accent: "#F2F2F2",
        text: "#F5F5F5",
      },
      light: {
        background: "#F2F2F2",
        surface: "#FBFBFB",
        accent: "#1F1F1F",
        text: "#141414",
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

const THEME_MODES = new Set<string>(["light", "dark", "system"]);
const PALETTE_ID_SET = new Set<string>(PALETTE_IDS);

/** @internal Exported so QRLs can reference it. */
export function isThemeMode(value: string | null): value is ThemeMode {
  return value !== null && THEME_MODES.has(value);
}

/** @internal Exported so QRLs can reference it. */
export function isPaletteId(value: string | null): value is PaletteId {
  return value !== null && PALETTE_ID_SET.has(value);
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
