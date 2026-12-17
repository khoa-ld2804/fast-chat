import { isBrowser } from "@qwik.dev/core";

/** True when the OS or the preview's Reduce motion setting asks for instant UI. */
export function prefersReducedMotion(): boolean {
  if (!isBrowser) return true;
  return (
    window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
    document.documentElement.dataset.motion === "reduced"
  );
}
