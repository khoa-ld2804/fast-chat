/** Literal spec data and motion frame sizes for the cursor states lab section. */

import type {
  CursorShapeSpec,
  CursorStateMapRow,
  CursorStateSpec,
} from "./cursorTypes";

export const STATES: Array<CursorStateSpec> = [
  {
    id: "rest",
    label: "Rest",
    hint: "default",
    blurb: "Folded V: ink/ivory body, accent facet and cut outline.",
    swatch: "var(--text-primary)",
  },
  {
    id: "hover",
    label: "Hover",
    hint: "pointer",
    blurb: "Pointing hand: accent fill, ink facet, lifted shadow.",
    swatch: "var(--accent)",
  },
  {
    id: "pressed",
    label: "Pressed",
    hint: "active",
    blurb: "Same hand: deeper accent body, compressed shadow.",
    swatch: "var(--accent-hover)",
  },
  {
    id: "text",
    label: "Text",
    hint: "text",
    blurb: "Bold I-beam: accent body with an ink core facet.",
    swatch: "var(--accent-text)",
  },
  {
    id: "disabled",
    label: "Disabled",
    hint: "not-allowed",
    blurb: "Muted folded V crossed by a slash; replaces the native icon.",
    swatch: "var(--text-tertiary)",
  },
];

export const SHAPES: Array<CursorShapeSpec> = [
  { id: "folded", label: "Folded V", meta: "default silhouette" },
  { id: "pebble", label: "Pebble", meta: "alternative rest shape" },
];

export const STATE_MAP: Array<CursorStateMapRow> = [
  {
    context: "body",
    state: "rest",
    label: "Rest",
    detail: "Folded V: ink/ivory body + accent facet",
  },
  {
    context: "a, button, [role=button], [role=tab], [role=switch]",
    state: "hover",
    label: "Hover, hand",
    detail: "Pointing hand: accent fill + ink facet + lifted shadow",
  },
  {
    context: "input, textarea, [contenteditable]",
    state: "text",
    label: "Text, I-beam",
    detail: "Bold I-beam: accent body + ink core facet",
  },
  {
    context: ":active",
    state: "pressed",
    label: "Pressed, hand",
    detail: "Same hand: deeper accent + compressed shadow",
  },
  {
    context: "disabled, [aria-disabled=true]",
    state: "disabled",
    label: "Disabled",
    detail: "Muted folded V + slash. replaces native not-allowed",
  },
  {
    context: "scrollbar thumb, draggable grip",
    state: "hover",
    label: "Hover, hand",
    detail: "Points like a button; grab/grabbing stays optional",
  },
  {
    context: "fast flick",
    state: "rest",
    label: "Motion, 5 frames",
    detail: "Existing growth frames: rest to 1.28× to rest",
    motion: true,
  },
];

export const FLICK_SIZES = [
  "size-4",
  "size-[18px]",
  "size-5",
  "size-[22px]",
  "size-6",
];

export const FLICK_SIZES_MOBILE = [
  "size-3.5",
  "size-4",
  "size-[18px]",
  "size-5",
  "size-[22px]",
];
