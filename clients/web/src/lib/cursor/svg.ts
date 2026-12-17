/* Cursor SVG markup builders (32 × 32 viewBox) — pure strings, no DOM. */
import type { CursorShapeId, CursorState } from "./settings";
import type { CursorColors } from "./colors";
import { darken, lighten } from "./colors";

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
