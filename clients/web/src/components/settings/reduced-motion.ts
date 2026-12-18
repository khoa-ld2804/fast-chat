import { isBrowser } from "@qwik.dev/core";

/** Matches the 130ms `.ui-fade-out` close animation in global.css. */
export const FADE_MS = 130;

/** True only when the preview's Reduce motion setting asks for instant UI. */
export function prefersReducedMotion(): boolean {
  if (!isBrowser) return false;
  return document.documentElement.dataset.motion === "reduced";
}
