import { isBrowser } from "@qwik.dev/core";

/* Cursor preferences: options, settings shape, persistence (SSR-safe). */
/* ------------------------------------------------------------------ */
/* Preferences                                                         */
/* ------------------------------------------------------------------ */

export const CURSOR_STATES = ["arrow", "hover", "pressed", "text"] as const;
export type CursorState = (typeof CURSOR_STATES)[number];

export const CURSOR_SHAPES = [
  { id: "folded", label: "Folded V", blurb: "Fat arrowhead, two folded planes" },
  { id: "origami", label: "Origami", blurb: "Crisp plane, three sharp facets" },
  { id: "pebble", label: "Pebble", blurb: "Chunky gloss, soft rounded pointer" },
  { id: "crystal", label: "Crystal", blurb: "Cut gem, taut faceted wedge" },
  { id: "chevron", label: "Ink chevron", blurb: "Open stroke, quiet and minimal" },
] as const;
export type CursorShapeId = (typeof CURSOR_SHAPES)[number]["id"];

export const CURSOR_SIZES = [
  { id: "fine", label: "Fine", px: 20 },
  { id: "standard", label: "Standard", px: 28 },
  { id: "bold", label: "Bold", px: 34 },
] as const;
export type CursorSizeId = (typeof CURSOR_SIZES)[number]["id"];

export type CursorColorMode = "theme" | "custom";

export interface CursorSettings {
  shape: CursorShapeId;
  colorMode: CursorColorMode;
  /** Custom body color; empty until the user copies or picks one. */
  body: string;
  /** Custom accent color; empty until the user copies or picks one. */
  accent: string;
  size: CursorSizeId;
  motion: boolean;
}

export const CURSOR_SETTINGS_KEY = "chat.cursor.v2";
const LEGACY_CURSOR_SETTINGS_KEY = "chat.cursor";
export const CURSOR_SETTINGS_EVENT = "chat:cursor-change";

export const DEFAULT_CURSOR_SETTINGS: CursorSettings = {
  shape: "folded",
  colorMode: "theme",
  body: "",
  accent: "",
  size: "standard",
  motion: true,
};

export function isHexColor(value: string): boolean {
  return /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value.trim());
}

export function normalizeHex(value: string): string {
  const raw = value.trim().toLowerCase();
  if (raw.length === 4) {
    return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`;
  }
  return raw;
}

function isShapeId(value: unknown): value is CursorShapeId {
  return CURSOR_SHAPES.some((shape) => shape.id === value);
}

function isSizeId(value: unknown): value is CursorSizeId {
  return CURSOR_SIZES.some((size) => size.id === value);
}

export function normalizeCursorSettings(raw: unknown): CursorSettings {
  const value =
    raw && typeof raw === "object" ? (raw as Partial<Record<keyof CursorSettings, unknown>>) : {};
  const body = typeof value.body === "string" && isHexColor(value.body)
    ? normalizeHex(value.body)
    : "";
  const accent = typeof value.accent === "string" && isHexColor(value.accent)
    ? normalizeHex(value.accent)
    : "";
  return {
    shape: isShapeId(value.shape) ? value.shape : DEFAULT_CURSOR_SETTINGS.shape,
    colorMode: value.colorMode === "custom" ? "custom" : "theme",
    body,
    accent,
    size: isSizeId(value.size) ? value.size : DEFAULT_CURSOR_SETTINGS.size,
    motion: typeof value.motion === "boolean" ? value.motion : DEFAULT_CURSOR_SETTINGS.motion,
  };
}

export function parseCursorSettings(json: string | null): CursorSettings {
  if (!json) return { ...DEFAULT_CURSOR_SETTINGS };
  try {
    return normalizeCursorSettings(JSON.parse(json));
  } catch {
    return { ...DEFAULT_CURSOR_SETTINGS };
  }
}

export function loadCursorSettings(): CursorSettings {
  if (!isBrowser) return { ...DEFAULT_CURSOR_SETTINGS };
  try {
    const stored = localStorage.getItem(CURSOR_SETTINGS_KEY);
    if (stored !== null) return parseCursorSettings(stored);
    // v1 could save motion:false implicitly on reduced-motion systems; keep the look
    // the user chose but turn growth back on under the v2 key.
    const legacy = localStorage.getItem(LEGACY_CURSOR_SETTINGS_KEY);
    if (legacy !== null) return { ...parseCursorSettings(legacy), motion: true };
    return { ...DEFAULT_CURSOR_SETTINGS };
  } catch {
    return { ...DEFAULT_CURSOR_SETTINGS };
  }
}

/** Persist and notify the root CursorTheme engine. */
export function saveCursorSettings(settings: CursorSettings): void {
  if (!isBrowser) return;
  try {
    localStorage.setItem(CURSOR_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* Storage can be unavailable; the live engine still applies the change. */
  }
  window.dispatchEvent(
    new CustomEvent<CursorSettings>(CURSOR_SETTINGS_EVENT, { detail: settings }),
  );
}
