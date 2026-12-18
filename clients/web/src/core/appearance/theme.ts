export type PaletteId = "discord" | "slack" | "linear" | "mono" | "notebook";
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
  {
    id: "notebook",
    label: "Notebook",
    blurb: "Warm sketchbook paper, graphite ink and sage-green pencil",
    swatches: {
      dark: {
        background: "#1C1B19",
        surface: "#24221F",
        accent: "#91AD96",
        text: "#F0E9DC",
      },
      light: {
        background: "#F6F1E7",
        surface: "#FCFAF4",
        accent: "#41634B",
        text: "#2A2722",
      },
    },
  },
];

export const THEME_MODE_KEY = "chat.mode";
export const THEME_PALETTE_KEY = "chat.palette";
export const DEFAULT_THEME_MODE: ThemeMode = "dark";
export const DEFAULT_PALETTE: PaletteId = "discord";

export const PALETTE_IDS: readonly PaletteId[] = PALETTES.map(
  (palette) => palette.id,
);

const THEME_MODES = new Set<string>(["light", "dark", "system"]);
const PALETTE_ID_SET = new Set<string>(PALETTE_IDS);

export function isThemeMode(value: string | null): value is ThemeMode {
  return value !== null && THEME_MODES.has(value);
}

export function isPaletteId(value: string | null): value is PaletteId {
  return value !== null && PALETTE_ID_SET.has(value);
}
