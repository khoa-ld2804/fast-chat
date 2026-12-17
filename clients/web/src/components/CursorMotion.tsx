import { component$, useVisibleTask$ } from "@qwik.dev/core";

/**
 * Animates the leaf cursor through 5 stepped frames only on a genuinely fast
 * flick, then settles back. Normal/brisk movement stays at rest.
 *   rest (frame 0) → medium (frame 2) at ~2400 px/s → large (frame 4) at ~4200 px/s,
 * held 180ms after the flick. Up steps ~24ms, down steps ~34ms.
 * Frames map to html[data-cursor-frame="1..4"] injected by applyCursorSettings.
 * Client-only, fine pointers only. Motion is on by default (and the cursor studio
 * toggle can turn it off); OS prefers-reduced-motion no longer silently disables it.
 */
export const CursorMotion = component$(() => {
  useVisibleTask$(({ cleanup }) => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    if (!window.matchMedia("(pointer: fine)").matches) return;

    const root = document.documentElement;
    const MD_SPEED = 2400; // px/s — genuine fast swipe
    const LG_SPEED = 4200; // px/s — really fast flick
    const SETTLE_MS = 180;
    const UP_MS = 24; // rest → medium → large
    const DOWN_MS = 34; // large → medium → rest
    const FRAME_MD = 2;
    const FRAME_LG = 4;

    let lastX = 0;
    let lastY = 0;
    let lastT = 0;
    let speed = 0;
    let settle: number | undefined;
    let stepTimer: number | undefined;
    let frame = 0;
    let target = 0;

    const setFrame = (next: number) => {
      frame = next;
      if (next > 0) root.dataset.cursorFrame = String(next);
      else delete root.dataset.cursorFrame;
    };

    const schedule = () => {
      if (stepTimer !== undefined || frame === target) return;
      const delay = frame < target ? UP_MS : DOWN_MS;
      stepTimer = window.setTimeout(() => {
        stepTimer = undefined;
        if (frame === target) return;
        const movingUp = frame < target;
        setFrame(movingUp ? frame + 1 : frame - 1);
        schedule();
      }, delay);
    };

    /** Animate one frame toward `next`, respecting the current midpoint. */
    const animateTo = (next: number) => {
      target = next;
      if (frame === target) {
        window.clearTimeout(stepTimer);
        stepTimer = undefined;
        return;
      }
      // If a step is already pending it re-reads `target` when it fires;
      // only kick off an immediate first step when idle at a boundary.
      if (stepTimer === undefined && frame === 0 && next > 0) {
        setFrame(1);
      }
      if (stepTimer === undefined && frame === target) return;
      // Wait one interval before the next frame so the first rest frame is
      // visible; this also paces the very first growth step.
      if (stepTimer === undefined && frame > 0) schedule();
      if (stepTimer === undefined && frame === 0) schedule();
    };

    const snapRest = () => {
      window.clearTimeout(stepTimer);
      stepTimer = undefined;
      target = 0;
      setFrame(0);
    };

    const reset = () => {
      window.clearTimeout(settle);
      settle = undefined;
      speed = 0;
      lastT = 0;
      animateTo(0);
    };

    const onMove = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      // The cursor studio can freeze the size for people who prefer a still pointer.
      if (root.dataset.cursorMotion === "off") {
        if (target !== 0 || frame !== 0) snapRest();
        return;
      }
      const now = performance.now();
      const dt = now - lastT;
      if (lastT > 0 && dt > 0 && dt < 140) {
        const distance = Math.hypot(event.clientX - lastX, event.clientY - lastY);
        // Ignore pointer teleports (window edge/re-entry) so it doesn't stick large.
        if (distance > 520 && dt < 20) {
          lastX = event.clientX;
          lastY = event.clientY;
          lastT = now;
          return;
        }
        const instant = (distance / dt) * 1000;
        speed = speed * 0.4 + instant * 0.6;
        // Down-driven state: drops back as soon as movement slows.
        const next = speed >= LG_SPEED ? FRAME_LG : speed >= MD_SPEED ? FRAME_MD : 0;
        animateTo(next);
      }
      lastX = event.clientX;
      lastY = event.clientY;
      lastT = now;
      window.clearTimeout(settle);
      settle = window.setTimeout(reset, SETTLE_MS);
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("blur", reset);
    document.addEventListener("pointerleave", reset);
    cleanup(() => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("blur", reset);
      document.removeEventListener("pointerleave", reset);
      window.clearTimeout(settle);
      window.clearTimeout(stepTimer);
      delete root.dataset.cursorFrame;
    });
  });

  return <></>;
});
