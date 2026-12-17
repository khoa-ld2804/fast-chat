/* Cursor colors: hex helpers, contrast and theme-reactive palette resolution. */
import { isBrowser } from "@qwik.dev/core";
import type { CursorSettings } from "./settings";
import { isHexColor, normalizeHex } from "./settings";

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

export const lighten = (color: string, amount: number) => mixTone(color, "white", amount);
export const darken = (color: string, amount: number) => mixTone(color, "black", amount);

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
