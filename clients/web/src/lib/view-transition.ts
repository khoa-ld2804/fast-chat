import { isBrowser } from "@qwik.dev/core";

interface ViewTransitionLike {
  finished?: Promise<unknown>;
  ready?: Promise<unknown>;
  updateCallbackDone?: Promise<unknown>;
}

type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void) => ViewTransitionLike;
};

/**
 * Runs a visual state change inside the browser View Transitions API when
 * available: a short cross-fade between themes/presets, with an instant
 * fallback when unsupported or when the app's Reduce motion setting is on.
 */
export function withFadeTransition(apply: () => void): void {
  if (!isBrowser) {
    apply();
    return;
  }
  const reduce = document.documentElement.dataset.motion === "reduced";
  const doc = document as ViewTransitionDocument;
  if (reduce || typeof doc.startViewTransition !== "function") {
    apply();
    return;
  }
  try {
    const transition = doc.startViewTransition(apply);
    // A skipped/aborted transition rejects these promises; keep them handled so
    // rapid theme clicks never surface as unhandled rejections in the console.
    void transition?.finished?.catch(() => {});
    void transition?.ready?.catch(() => {});
    void transition?.updateCallbackDone?.catch(() => {});
  } catch {
    apply();
  }
}
