/* Client-only cursor engine: rasterizes SVG cursors and applies CSS variables. */
import { isBrowser } from "@qwik.dev/core";
import type { CursorSettings, CursorShapeId, CursorState } from "./settings";
import { CURSOR_STATES } from "./settings";
import { cursorFramePixels, cursorSizePixels, CURSOR_FRAME_COUNT, pathForSize } from "./geometry";
import type { CursorColors } from "./colors";
import { resolveCursorColors, resolveCursorThemeColors } from "./colors";
import { cursorSvgMarkup } from "./svg";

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
