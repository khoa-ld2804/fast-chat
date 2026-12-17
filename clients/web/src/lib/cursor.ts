import { isBrowser } from "@qwik.dev/core";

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

function normalizeHex(value: string): string {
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

export function cursorSizePixels(size: CursorSizeId): { rest: number; md: number; lg: number } {
  const px = CURSOR_SIZES.find((item) => item.id === size)?.px ?? 28;
  const md = Math.min(48, Math.round(px * 1.14));
  const lg = Math.min(48, Math.round(px * 1.28));
  return { rest: px, md, lg };
}

/** 5 stepped frames for the flick animation: rest, half, medium, half, large. */
export const CURSOR_FRAME_COUNT = 5;

export function cursorFramePixels(size: CursorSizeId): number[] {
  const { rest, md, lg } = cursorSizePixels(size);
  return [rest, Math.round((rest + md) / 2), md, Math.round((md + lg) / 2), lg];
}

export function pathForSize(shape: CursorShapeId, state: CursorState, px: number): string {
  if (state === "text") {
    const h = Math.round(px * 0.5);
    return `${h} ${h}`;
  }
  const factor = shape === "chevron" ? 4.2 : 2.5;
  const h = Math.round((px * factor) / 32);
  return `${h} ${h}`;
}

/* ------------------------------------------------------------------ */
/* Colors                                                              */
/* ------------------------------------------------------------------ */

export interface CursorColors {
  body: string;
  accent: string;
  outline: string;
}

export interface CursorContrast {
  body: number;
  accent: number;
}

function parseHex(color: string): [number, number, number] | null {
  const normalized = normalizeHex(color);
  if (!/^#[0-9a-f]{6}$/.test(normalized)) return null;
  return [
    parseInt(normalized.slice(1, 3), 16),
    parseInt(normalized.slice(3, 5), 16),
    parseInt(normalized.slice(5, 7), 16),
  ];
}

function mixTone(color: string, target: "white" | "black", amount: number): string {
  if (amount <= 0) return color;
  if (amount >= 1) return target === "white" ? "#ffffff" : "#000000";
  const rgb = parseHex(color);
  if (rgb) {
    const to = target === "white" ? 255 : 0;
    const channel = (value: number) =>
      Math.max(0, Math.min(255, Math.round(value + (to - value) * amount)));
    return `#${rgb.map((value) => channel(value).toString(16).padStart(2, "0")).join("")}`;
  }
  // Inline previews use CSS variables; color-mix keeps them theme-reactive without JS.
  return `color-mix(in srgb, ${color} ${Math.round((1 - amount) * 100)}%, ${target})`;
}

const lighten = (color: string, amount: number) => mixTone(color, "white", amount);
const darken = (color: string, amount: number) => mixTone(color, "black", amount);

function relativeLuminance(rgb: [number, number, number]): number {
  const linear = rgb.map((value) => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
}

export function contrastRatio(foreground: string, background: string): number {
  const fg = parseHex(foreground);
  const bg = parseHex(background);
  if (!fg || !bg) return 0;
  const a = relativeLuminance(fg);
  const b = relativeLuminance(bg);
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  return (hi + 0.05) / (lo + 0.05);
}

/** Inline preview colors: CSS variables when following the app palette. */
export function previewCursorColors(settings: CursorSettings): CursorColors {
  if (settings.colorMode === "custom" && isHexColor(settings.body) && isHexColor(settings.accent)) {
    return {
      body: normalizeHex(settings.body),
      accent: normalizeHex(settings.accent),
      outline: "var(--surface-0)",
    };
  }
  return {
    body: "var(--text-primary)",
    accent: "var(--accent-text)",
    outline: "var(--surface-0)",
  };
}

/** Concrete colors resolved from the active app palette (client only). */
export function resolveCursorThemeColors(): CursorColors {
  if (!isBrowser) return { body: "", accent: "", outline: "" };
  const styles = getComputedStyle(document.documentElement);
  return {
    body: styles.getPropertyValue("--text-primary").trim(),
    accent: styles.getPropertyValue("--accent-text").trim(),
    outline: styles.getPropertyValue("--surface-0").trim(),
  };
}

export function resolveCursorColors(
  settings: CursorSettings,
  theme: CursorColors,
): CursorColors {
  if (settings.colorMode === "custom") {
    return {
      body: isHexColor(settings.body) ? normalizeHex(settings.body) : theme.body,
      accent: isHexColor(settings.accent) ? normalizeHex(settings.accent) : theme.accent,
      outline: theme.outline,
    };
  }
  return theme;
}

/* ------------------------------------------------------------------ */
/* SVG shapes (viewBox 0 0 32 32)                                      */
/* ------------------------------------------------------------------ */

type Point = readonly [number, number];

const round2 = (value: number) => Math.round(value * 100) / 100;

/** Smooth a polygon with quadratic corner radii — crisp folds, plump tips. */
function roundedPolyPath(points: readonly Point[], radii: readonly number[]): string {
  const count = points.length;
  const parts: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const previous = points[(index - 1 + count) % count]!;
    const current = points[index]!;
    const next = points[(index + 1) % count]!;
    const radius = radii[index] ?? 0;
    const previousLength = Math.hypot(current[0] - previous[0], current[1] - previous[1]);
    const nextLength = Math.hypot(next[0] - current[0], next[1] - current[1]);
    const rp = Math.min(radius, previousLength / 2);
    const rn = Math.min(radius, nextLength / 2);
    const entryX = current[0] + ((previous[0] - current[0]) * rp) / previousLength;
    const entryY = current[1] + ((previous[1] - current[1]) * rp) / previousLength;
    const exitX = current[0] + ((next[0] - current[0]) * rn) / nextLength;
    const exitY = current[1] + ((next[1] - current[1]) * rn) / nextLength;
    parts.push(`${index === 0 ? "M" : "L"}${round2(entryX)} ${round2(entryY)}`);
    parts.push(`Q${current[0]} ${current[1]} ${round2(exitX)} ${round2(exitY)}`);
  }
  parts.push("Z");
  return parts.join(" ");
}

// Fat folded V, upright: tip (3,3), right wing (24.4,17.6), concave notch
// (11.7,18.1), lower wing (4.9,28.9). Rotation keeps it from leaning left.
const FOLDED_OUTER = roundedPolyPath(
  [
    [2.5, 2.5],
    [27.2, 19.2],
    [12.6, 19.0],
    [4.6, 30.2],
  ],
  [0.6, 2.2, 1.5, 2.2],
);
const FOLDED_FACET = "M2.5 2.5 L27.2 19.2 L12.6 19.0 Z";
const FOLDED_CREASE = "M4.2 4.2 L12.3 18.8";
const FOLDED_INNER = "M25.4 19.3 L12.7 19.0 L5.6 28.6";

const ORIGAMI_OUTER = roundedPolyPath(
  [
    [3, 3],
    [29.4, 12.2],
    [13.2, 29.4],
  ],
  [0.35, 0.6, 0.6],
);
const ORIGAMI_TOP = "M3 3 L29.4 12.2 L16 16.9 Z";
const ORIGAMI_SIDE = "M3 3 L16 16.9 L13.2 29.4 Z";
const ORIGAMI_CREASE = "M4.3 4.3 L16 16.9";

const PEBBLE_OUTER = roundedPolyPath(
  [
    [3.4, 3.2],
    [29.4, 12.6],
    [17.8, 17.8],
    [12.6, 29.4],
  ],
  [1.5, 4.4, 3.2, 4.4],
);
const PEBBLE_FACET = "M2 2 L30 12.6 L17.8 18 Z";
const PEBBLE_GLOSS = "M6.2 5.6 C13.4 8 20.8 10.7 26.6 13.5";
const PEBBLE_SHADE = "M25.4 17.4 C21.8 20 18.6 22.8 15.4 25.6";

const CRYSTAL_OUTER = roundedPolyPath(
  [
    [3, 3],
    [29.8, 11.9],
    [16.6, 16.6],
    [11.9, 29.8],
  ],
  [0.35, 0.7, 0.5, 0.7],
);
const CRYSTAL_FACET = "M3 3 L29.8 11.9 L16.6 16.6 Z";
const CRYSTAL_RIDGE = "M4.2 4.2 L16.6 16.6";
const CRYSTAL_GLINT = "M7.2 6.4 L10.8 7.5";

const CHEVRON_PATH = "M4.2 4.2 L27.2 15.4 L15.4 27.2";
const CHEVRON_DOT_X = 15.6;
const CHEVRON_DOT_Y = 15.6;

// The serif I-beam keeps straight stems, so it uses an explicit contour.
const IBEAM_PATH =
  "M8.5 3.5 H23.5 C25.4 3.5 26.5 4.6 26.5 6.2 C26.5 7.8 25.4 8.9 23.5 8.9 H19.2 V23.1 H23.5 C25.4 23.1 26.5 24.2 26.5 25.8 C26.5 27.4 25.4 28.5 23.5 28.5 H8.5 C6.6 28.5 5.5 27.4 5.5 25.8 C5.5 24.2 6.6 23.1 8.5 23.1 H12.8 V8.9 H8.5 C6.6 8.9 5.5 7.8 5.5 6.2 C5.5 4.6 6.6 3.5 8.5 3.5 Z";

interface Tones {
  body: string;
  facet: string;
  shadowDx: number;
  shadowDy: number;
  shadowOpacity: number;
  highlight: number;
  shade: number;
}

function tonesFor(state: CursorState, colors: CursorColors): Tones {
  if (state === "hover") {
    return {
      body: colors.accent,
      facet: colors.body,
      shadowDx: 1.6,
      shadowDy: 2.3,
      shadowOpacity: 0.68,
      highlight: 0.68,
      shade: 0.28,
    };
  }
  if (state === "pressed") {
    return {
      body: darken(colors.accent, 0.18),
      facet: lighten(colors.accent, 0.36),
      shadowDx: 0.65,
      shadowDy: 0.9,
      shadowOpacity: 0.42,
      highlight: 0.4,
      shade: 0.38,
    };
  }
  return {
    body: colors.body,
    facet: colors.accent,
    shadowDx: 1.4,
    shadowDy: 2.0,
    shadowOpacity: 0.62,
    highlight: 0.62,
    shade: 0.26,
  };
}

function gradient(
  id: string,
  stops: readonly string[],
  x1 = 0.15,
  y1 = 0.1,
  x2 = 0.85,
  y2 = 0.95,
): string {
  const rendered = stops
    .map((color, index) => {
      const offset = stops.length > 1 ? index / (stops.length - 1) : 0;
      return `<stop offset="${offset.toFixed(2)}" style="stop-color:${color}"/>`;
    })
    .join("");
  return `<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${rendered}</linearGradient>`;
}

function fillShadow(path: string, dx: number, dy: number, opacity: number): string {
  return (
    `<path d="${path}" transform="translate(${round2(dx * 0.55)} ${round2(dy * 0.55)})" fill="#000000" opacity="${round2(opacity * 0.55)}"/>` +
    `<path d="${path}" transform="translate(${round2(dx)} ${round2(dy)})" fill="#000000" opacity="${round2(opacity)}"/>`
  );
}

function strokeShadow(
  path: string,
  dx: number,
  dy: number,
  opacity: number,
  width: number,
): string {
  const stroke =
    'fill="none" stroke="#000000" stroke-linecap="round" stroke-linejoin="round"';
  return (
    `<path d="${path}" transform="translate(${round2(dx * 0.55)} ${round2(dy * 0.55)})" ${stroke} stroke-width="${width}" opacity="${round2(opacity * 0.55)}"/>` +
    `<path d="${path}" transform="translate(${round2(dx)} ${round2(dy)})" ${stroke} stroke-width="${width}" opacity="${round2(opacity)}"/>`
  );
}

function svgDocument(defs: string, body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32">${defs}${body}</svg>`;
}

function bodyStops(color: string): [string, string, string] {
  return [lighten(color, 0.4), color, darken(color, 0.22)];
}

function facetStops(color: string): [string, string, string] {
  return [lighten(color, 0.32), color, darken(color, 0.2)];
}

function foldedSvg(colors: CursorColors, tones: Tones, uid: string): string {
  const clip = `${uid}-clip`;
  const defs =
    `<defs>${gradient(`${uid}-b`, bodyStops(tones.body))}${gradient(`${uid}-f`, facetStops(tones.facet))}` +
    `<clipPath id="${clip}"><path d="${FOLDED_OUTER}"/></clipPath></defs>`;
  const body =
    fillShadow(FOLDED_OUTER, tones.shadowDx, tones.shadowDy, tones.shadowOpacity) +
    `<path d="${FOLDED_OUTER}" fill="url(#${uid}-b)"/>` +
    `<path d="${FOLDED_FACET}" fill="url(#${uid}-f)" clip-path="url(#${clip})"/>` +
    `<path d="${FOLDED_CREASE}" fill="none" stroke="${lighten(tones.body, 0.62)}" stroke-width="1.2" stroke-linecap="round" opacity="${tones.highlight}"/>` +
    `<path d="${FOLDED_INNER}" fill="none" stroke="#000000" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" opacity="${round2(tones.shade * 0.8)}"/>` +
    `<path d="${FOLDED_OUTER}" fill="none" stroke="${colors.outline}" stroke-width="2.6" stroke-linejoin="round"/>`;
  return svgDocument(defs, body);
}

function origamiSvg(colors: CursorColors, tones: Tones, uid: string): string {
  const defs =
    `<defs>${gradient(`${uid}-b`, bodyStops(tones.body))}${gradient(`${uid}-f`, facetStops(tones.facet))}` +
    `${gradient(`${uid}-s`, [darken(tones.body, 0.04), darken(tones.body, 0.22), darken(tones.body, 0.34)], 0.1, 0.1, 0.9, 0.9)}</defs>`;
  const body =
    fillShadow(ORIGAMI_OUTER, tones.shadowDx, tones.shadowDy, tones.shadowOpacity) +
    `<path d="${ORIGAMI_OUTER}" fill="url(#${uid}-b)"/>` +
    `<path d="${ORIGAMI_TOP}" fill="url(#${uid}-f)"/>` +
    `<path d="${ORIGAMI_SIDE}" fill="url(#${uid}-s)" opacity="0.88"/>` +
    `<path d="${ORIGAMI_CREASE}" fill="none" stroke="${lighten(tones.body, 0.65)}" stroke-width="0.9" stroke-linecap="round" opacity="${tones.highlight}"/>` +
    `<path d="${ORIGAMI_OUTER}" fill="none" stroke="${colors.outline}" stroke-width="2.45" stroke-linejoin="round"/>`;
  return svgDocument(defs, body);
}

function pebbleSvg(colors: CursorColors, tones: Tones, uid: string): string {
  const clip = `${uid}-clip`;
  const defs =
    `<defs>${gradient(`${uid}-b`, bodyStops(tones.body))}${gradient(`${uid}-f`, facetStops(tones.facet))}` +
    `<clipPath id="${clip}"><path d="${PEBBLE_OUTER}"/></clipPath></defs>`;
  const body =
    fillShadow(PEBBLE_OUTER, tones.shadowDx + 0.15, tones.shadowDy + 0.25, tones.shadowOpacity) +
    `<path d="${PEBBLE_OUTER}" fill="url(#${uid}-b)"/>` +
    `<path d="${PEBBLE_FACET}" fill="url(#${uid}-f)" clip-path="url(#${clip})"/>` +
    `<path d="${PEBBLE_SHADE}" fill="none" stroke="#000000" stroke-width="1.6" stroke-linecap="round" opacity="${round2(tones.shade * 0.7)}"/>` +
    `<path d="${PEBBLE_GLOSS}" fill="none" stroke="${lighten(tones.body, 0.78)}" stroke-width="1.55" stroke-linecap="round" opacity="${round2(tones.highlight * 0.9)}"/>` +
    `<path d="${PEBBLE_OUTER}" fill="none" stroke="${colors.outline}" stroke-width="2.55" stroke-linejoin="round"/>`;
  return svgDocument(defs, body);
}

function crystalSvg(colors: CursorColors, tones: Tones, uid: string): string {
  const clip = `${uid}-clip`;
  const defs =
    `<defs>${gradient(`${uid}-b`, bodyStops(tones.body))}${gradient(`${uid}-f`, facetStops(tones.facet))}` +
    `${gradient(`${uid}-l`, [lighten(tones.body, 0.55), lighten(tones.body, 0.25), tones.body], 0.1, 0.1, 0.9, 0.85)}` +
    `<clipPath id="${clip}"><path d="${CRYSTAL_OUTER}"/></clipPath></defs>`;
  const body =
    fillShadow(CRYSTAL_OUTER, tones.shadowDx, tones.shadowDy, tones.shadowOpacity) +
    `<path d="${CRYSTAL_OUTER}" fill="url(#${uid}-b)"/>` +
    `<path d="${CRYSTAL_FACET}" fill="url(#${uid}-f)" clip-path="url(#${clip})"/>` +
    `<path d="M3 3 L12 29.8 L16.6 16.6 Z" fill="url(#${uid}-l)" opacity="0.5" clip-path="url(#${clip})"/>` +
    `<path d="${CRYSTAL_RIDGE}" fill="none" stroke="${lighten(tones.body, 0.7)}" stroke-width="0.85" stroke-linecap="round" opacity="${tones.highlight}"/>` +
    `<path d="${CRYSTAL_GLINT}" fill="none" stroke="#ffffff" stroke-width="1.15" stroke-linecap="round" opacity="${round2(tones.highlight * 0.75)}"/>` +
    `<path d="M28.4 13.2 L16.6 16.6 L13.2 28.4" fill="none" stroke="#000000" stroke-width="1" stroke-linejoin="round" opacity="${round2(tones.shade * 0.7)}"/>` +
    `<path d="${CRYSTAL_OUTER}" fill="none" stroke="${colors.outline}" stroke-width="2.4" stroke-linejoin="round"/>`;
  return svgDocument(defs, body);
}

function chevronSvg(colors: CursorColors, tones: Tones, uid: string): string {
  const defs =
    `<defs>${gradient(`${uid}-b`, bodyStops(tones.body))}${gradient(`${uid}-f`, facetStops(tones.facet))}</defs>`;
  const body =
    strokeShadow(CHEVRON_PATH, tones.shadowDx * 0.75, tones.shadowDy * 0.75, tones.shadowOpacity * 0.85, 4.2) +
    `<path d="${CHEVRON_PATH}" fill="none" stroke="${colors.outline}" stroke-width="8.2" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<path d="${CHEVRON_PATH}" fill="none" stroke="url(#${uid}-b)" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<path d="${CHEVRON_PATH}" fill="none" stroke="${lighten(tones.body, 0.55)}" stroke-width="0.85" stroke-linecap="round" stroke-linejoin="round" opacity="${round2(tones.highlight * 0.6)}" transform="translate(-0.25 -0.35)"/>` +
    `<circle cx="${CHEVRON_DOT_X}" cy="${CHEVRON_DOT_Y}" r="1.7" fill="url(#${uid}-f)" stroke="${colors.outline}" stroke-width="1.5"/>`;
  return svgDocument(defs, body);
}

function ibeamSvg(colors: CursorColors, uid: string): string {
  // The text cursor keeps body + accent roles steady across all pointer states.
  const tones: Tones = {
    body: colors.body,
    facet: colors.accent,
    shadowDx: 1.15,
    shadowDy: 1.5,
    shadowOpacity: 0.52,
    highlight: 0.55,
    shade: 0.26,
  };
  const defs =
    `<defs>${gradient(`${uid}-ib`, bodyStops(tones.body))}${gradient(`${uid}-ia`, [lighten(tones.facet, 0.25), tones.facet, darken(tones.facet, 0.24)], 0.2, 0.1, 0.8, 0.9)}</defs>`;
  const body =
    fillShadow(IBEAM_PATH, tones.shadowDx, tones.shadowDy, tones.shadowOpacity) +
    `<path d="${IBEAM_PATH}" fill="url(#${uid}-ib)"/>` +
    `<rect x="13.5" y="12.2" width="5" height="7.6" rx="1.4" fill="url(#${uid}-ia)"/>` +
    `<path d="M9.4 5.0 H22.6" fill="none" stroke="${lighten(tones.body, 0.6)}" stroke-width="1.15" stroke-linecap="round" opacity="${tones.highlight}"/>` +
    `<path d="M9.5 27.1 H22.5" fill="none" stroke="#000000" stroke-width="1.5" stroke-linecap="round" opacity="${tones.shade}"/>` +
    `<path d="${IBEAM_PATH}" fill="none" stroke="${colors.outline}" stroke-width="2.4" stroke-linejoin="round"/>`;
  return svgDocument(defs, body);
}

export function cursorSvgMarkup(
  shape: CursorShapeId,
  state: CursorState,
  colors: CursorColors,
  uid: string,
): string {
  const safeUid = `cur-${uid.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  if (state === "text") return ibeamSvg(colors, `${safeUid}-t`);
  const tones = tonesFor(state, colors);
  const suffix = `${safeUid}-${state}`;
  switch (shape) {
    case "origami":
      return origamiSvg(colors, tones, suffix);
    case "pebble":
      return pebbleSvg(colors, tones, suffix);
    case "crystal":
      return crystalSvg(colors, tones, suffix);
    case "chevron":
      return chevronSvg(colors, tones, suffix);
    case "folded":
    default:
      return foldedSvg(colors, tones, suffix);
  }
}

/* ------------------------------------------------------------------ */
/* Live engine (client only)                                           */
/* ------------------------------------------------------------------ */

const CSS_SIZE_KEYS = [28, 32, 36] as const;
const FRAME_STYLE_ID = "cursor-frame-style";
const rasterCache = new Map<string, string>();
let applyVersion = 0;

function cursorValue(
  shape: CursorShapeId,
  state: CursorState,
  px: number,
  url: string,
): string {
  const fallback = state === "text" ? "text" : state === "arrow" ? "default" : "pointer";
  return `url("${url}") ${pathForSize(shape, state, px)}, ${fallback}`;
}

function syncFrameStyle(): void {
  let style = document.getElementById(FRAME_STYLE_ID) as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement("style");
    style.id = FRAME_STYLE_ID;
    document.head.appendChild(style);
  }
  const rules: string[] = [];
  for (let frame = 1; frame < CURSOR_FRAME_COUNT; frame += 1) {
    const vars = CURSOR_STATES.map(
      (state) => `--cursor-${state}: var(--cursor-${state}-frame-${frame});`,
    ).join(" ");
    rules.push(`html[data-cursor-frame="${frame}"] { ${vars} }`);
  }
  style.textContent = rules.join("\n");
}

async function rasterizeSvg(svg: string, px: number): Promise<string> {
  const image = new Image();
  image.decoding = "sync";
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error("Cursor SVG failed to load"));
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
  const canvas = document.createElement("canvas");
  canvas.width = px;
  canvas.height = px;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas 2D unavailable");
  context.drawImage(image, 0, 0, px, px);
  return canvas.toDataURL("image/png");
}

async function cursorDataUrl(
  shape: CursorShapeId,
  state: CursorState,
  px: number,
  colors: CursorColors,
): Promise<string> {
  const key = `${shape}|${state}|${px}|${colors.body}|${colors.accent}|${colors.outline}`;
  const cached = rasterCache.get(key);
  if (cached) return cached;
  const svg = cursorSvgMarkup(shape, state, colors, `live-${state}-${px}`);
  const url = await rasterizeSvg(svg, px);
  if (rasterCache.size > 400) rasterCache.clear();
  rasterCache.set(key, url);
  return url;
}

/**
 * Applies shape, colors, size and motion on <html> as inline CSS variables.
 * Inline vars override the static palette rules in styles/cursors.css, which
 * remain the pre-hydration / no-JS fallback.
 */
export async function applyCursorSettings(settings: CursorSettings): Promise<void> {
  if (!isBrowser) return;
  const version = (applyVersion += 1);
  const root = document.documentElement;
  const theme = resolveCursorThemeColors();
  const colors = resolveCursorColors(settings, theme);
  const sizes = cursorSizePixels(settings.size);
  const pxByKey: Record<(typeof CSS_SIZE_KEYS)[number], number> = {
    28: sizes.rest,
    32: sizes.md,
    36: sizes.lg,
  };
  const framePixels = cursorFramePixels(settings.size);

  const baseTasks = CURSOR_STATES.flatMap((state) =>
    CSS_SIZE_KEYS.map(async (key) => ({
      kind: "base" as const,
      state,
      key: String(key),
      px: pxByKey[key],
      url: await cursorDataUrl(settings.shape, state, pxByKey[key], colors),
    })),
  );
  const frameTasks = CURSOR_STATES.flatMap((state) =>
    framePixels.map(async (px, frame) => ({
      kind: "frame" as const,
      state,
      key: String(frame),
      px,
      url: await cursorDataUrl(settings.shape, state, px, colors),
    })),
  );
  const entries = await Promise.all([...baseTasks, ...frameTasks]);
  if (version !== applyVersion) return;

  root.dataset.cursorMotion = settings.motion ? "on" : "off";
  for (const entry of entries) {
    const name =
      entry.kind === "base"
        ? `--cursor-${entry.state}-${entry.key}`
        : `--cursor-${entry.state}-frame-${entry.key}`;
    root.style.setProperty(
      name,
      cursorValue(settings.shape, entry.state, entry.px, entry.url),
    );
  }
  syncFrameStyle();
}

export function clearCursorOverrides(): void {
  if (!isBrowser) return;
  const root = document.documentElement;
  for (const state of CURSOR_STATES) {
    for (const key of CSS_SIZE_KEYS) root.style.removeProperty(`--cursor-${state}-${key}`);
    for (let frame = 0; frame < CURSOR_FRAME_COUNT; frame += 1) {
      root.style.removeProperty(`--cursor-${state}-frame-${frame}`);
    }
  }
  delete root.dataset.cursorFrame;
  delete root.dataset.cursorMotion;
  document.getElementById(FRAME_STYLE_ID)?.remove();
}
