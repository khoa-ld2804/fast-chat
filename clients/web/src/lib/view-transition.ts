import { isBrowser } from "@qwik.dev/core";

type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void) => unknown;
};

/**
 * Runs a visual state change inside the browser View Transitions API when
 * available: a short cross-fade between themes/presets, with an instant
 * fallback when unsupported or when the user prefers reduced motion.
 */
export function withFadeTransition(apply: () => void): void {
  if (!isBrowser) {
    apply();
    return;
  }
  const reduce =
    window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
    document.documentElement.dataset.motion === "reduced";
  const doc = document as ViewTransitionDocument;
  if (reduce || typeof doc.startViewTransition !== "function") {
    apply();
    return;
  }
  doc.startViewTransition(apply);
}
