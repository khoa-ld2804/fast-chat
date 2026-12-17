/* Cursor geometry: pixel sizes, animation frames and hotspot paths. */
import type { CursorShapeId, CursorState, CursorSizeId } from "./settings";
import { CURSOR_SIZES } from "./settings";

const SIZE_PX = new Map<CursorSizeId, number>(CURSOR_SIZES.map((item) => [item.id, item.px]));

const sizeCache: Record<CursorSizeId, { rest: number; md: number; lg: number }> = {
  fine: sizePixels(CURSOR_SIZES[0].px),
  standard: sizePixels(CURSOR_SIZES[1].px),
  bold: sizePixels(CURSOR_SIZES[2].px),
};

function sizePixels(px: number): { rest: number; md: number; lg: number } {
  const md = Math.min(48, Math.round(px * 1.14));
  const lg = Math.min(48, Math.round(px * 1.28));
  return { rest: px, md, lg };
}

export function cursorSizePixels(size: CursorSizeId): { rest: number; md: number; lg: number } {
  return sizeCache[size] ?? sizePixels(SIZE_PX.get(size) ?? 28);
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
