/**
 * Lightweight smooth wheel scrolling for vertical scrollable regions.
 *
 * One bubble-phase `wheel` listener on `document` (`passive: false`); it runs
 * after component handlers, so an already-handled wheel event is left alone.
 * Only the nearest vertical scroller under the pointer is animated (or the
 * page scroller when no inner scroller matches). A single shared
 * requestAnimationFrame loop runs only while at least one scroller is
 * settling, then stops completely. Per frame it only updates numbers and
 * assigns `scrollTop` — no layout reads, no allocations, no timers, no
 * polling.
 *
 * Motion model: exponential approach toward an accumulated pixel target
 * (`pos += (target - pos) * (1 - exp(-dt / tau))`), tau = 50 ms, frame dt
 * capped at 34 ms. Strictly monotonic (no overshoot) and settles in
 * ~200-300 ms; total wheel distance is preserved 1:1.
 *
 * Native behavior is preserved for:
 *   - `html[data-motion="reduced"]`
 *   - modifier chords (ctrl+wheel pinch zoom, shift/alt/meta)
 *   - horizontal-dominant, zero or non-finite deltas
 *   - scrollers already at the boundary in the wheel direction (not prevented,
 *     so overscroll chains natively to parent/page)
 *   - targets with no scrollable ancestor (no preventDefault)
 * External interaction (pointerdown on content/scrollbar, keydown) cancels
 * active glides; disconnected elements are dropped from the loop.
 */

export const SMOOTH_TAU = 0.05;
export const MAX_FRAME_DT = 0.034;
export const SETTLE_EPSILON_PX = 0.35;
export const LINE_HEIGHT_PX = 16;

const FIRST_FRAME_DT = 1 / 60;
const BOUNDARY_EPSILON_PX = 0.5;
const DRIFT_EPSILON_PX = 1.5;

interface ScrollState {
  el: HTMLElement;
  /** Rendered scroll offset (always between 0 and the last known max). */
  pos: number;
  /** Accumulated wheel destination; pos eases toward this. */
  target: number;
  /** Last value assigned to `el.scrollTop` (drift detection at wheel input). */
  written: number;
  /** rAF timestamp of the previous frame; 0 before the first frame. */
  last: number;
}

/** Convert a wheel delta to pixels. Returns 0 for values that should stay native. */
export function normalizeWheelDelta(
  deltaY: number,
  deltaMode: number,
  pageSize: number,
): number {
  if (!Number.isFinite(deltaY) || deltaY === 0) return 0;
  const scale = deltaMode === 1 ? LINE_HEIGHT_PX : deltaMode === 2 ? pageSize : 1;
  const px = deltaY * scale;
  return Number.isFinite(px) ? px : 0;
}

export function clampScroll(value: number, max: number): number {
  if (value <= 0) return 0;
  if (value >= max) return max;
  return value;
}

/** One exponential smoothing step. Never overshoots for dt > 0, tau > 0. */
export function smoothStep(
  pos: number,
  target: number,
  dt: number,
  tau = SMOOTH_TAU,
): number {
  if (!(dt > 0) || !(tau > 0)) return pos;
  return pos + (target - pos) * (1 - Math.exp(-dt / tau));
}

export function isSettled(pos: number, target: number): boolean {
  return Math.abs(target - pos) < SETTLE_EPSILON_PX;
}

/**
 * Install smooth wheel scrolling for the current document. Returns a cleanup
 * function that removes listeners, cancels the shared rAF, and clears state.
 */
export function installSmoothWheel(): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return () => {};
  }

  const win = window;
  const doc = document;
  const rootEl = doc.documentElement;
  const states = new Map<HTMLElement, ScrollState>();
  const scrollerCache = new WeakMap<Element, HTMLElement>();
  let rafId = 0;
  let cancelBound = false;

  const unbindCancel = () => {
    if (!cancelBound) return;
    cancelBound = false;
    doc.removeEventListener("pointerdown", onInteraction, true);
    doc.removeEventListener("keydown", onInteraction, true);
  };

  const stopLoop = () => {
    if (rafId) {
      win.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    unbindCancel();
  };

  const cancelAll = () => {
    states.clear();
    stopLoop();
  };

  const bindCancel = () => {
    if (cancelBound) return;
    cancelBound = true;
    doc.addEventListener("pointerdown", onInteraction, { capture: true, passive: true });
    doc.addEventListener("keydown", onInteraction, { capture: true, passive: true });
  };

  const onInteraction = () => {
    if (states.size > 0 || rafId) cancelAll();
  };

  const tick = (now: number) => {
    rafId = 0;
    for (const state of states.values()) {
      const el = state.el;
      if (!el.isConnected) {
        states.delete(el);
        continue;
      }

      let dt = state.last === 0 ? FIRST_FRAME_DT : (now - state.last) / 1000;
      state.last = now;
      if (!(dt > 0)) dt = FIRST_FRAME_DT;
      if (dt > MAX_FRAME_DT) dt = MAX_FRAME_DT;

      let pos = smoothStep(state.pos, state.target, dt);
      if (isSettled(pos, state.target)) {
        pos = state.target;
        if (pos !== state.written) {
          el.scrollTop = pos;
          state.written = pos;
        }
        states.delete(el);
        continue;
      }

      state.pos = pos;
      if (pos !== state.written) {
        el.scrollTop = pos;
        state.written = pos;
      }
    }

    if (states.size > 0) rafId = win.requestAnimationFrame(tick);
    else unbindCancel();
  };

  const isScrollableY = (el: HTMLElement, max: number): boolean => {
    if (max <= 1) return false;
    const overflowY = win.getComputedStyle(el).overflowY;
    return overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay";
  };

  const resolveScroller = (
    target: Element | null,
  ): { el: HTMLElement; max: number } | null => {
    const page = doc.scrollingElement as HTMLElement | null;
    const cached = target ? scrollerCache.get(target) : undefined;

    if (cached && cached.isConnected && target && cached.contains(target)) {
      const max = cached.scrollHeight - cached.clientHeight;
      if (cached === page) {
        if (max > 1) return { el: cached, max };
      } else if (isScrollableY(cached, max)) {
        return { el: cached, max };
      }
    }

    if (target) {
      let node: Element | null = target;
      while (node && node !== doc.documentElement && node !== doc.body) {
        if (node instanceof HTMLElement) {
          const max = node.scrollHeight - node.clientHeight;
          if (isScrollableY(node, max)) {
            scrollerCache.set(target, node);
            return { el: node, max };
          }
        }
        node = node.parentElement;
      }
    }

    if (page) {
      const max = page.scrollHeight - page.clientHeight;
      if (max > 1) {
        if (target) scrollerCache.set(target, page);
        return { el: page, max };
      }
    }

    if (target) scrollerCache.delete(target);
    return null;
  };

  const onWheel = (event: WheelEvent) => {
    if (event.defaultPrevented || !event.cancelable) return;
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (rootEl.dataset.motion === "reduced") return;

    const rawY = event.deltaY;
    if (rawY === 0 || Math.abs(event.deltaX) > Math.abs(rawY)) return;

    const targetEl = event.target instanceof Element ? event.target : null;
    const resolved = resolveScroller(targetEl);
    if (!resolved) return;

    const scroller = resolved.el;
    const max = resolved.max;
    const pageSize = scroller.clientHeight || win.innerHeight;
    const dy = normalizeWheelDelta(rawY, event.deltaMode, pageSize);
    if (dy === 0) return;

    const topNow = scroller.scrollTop;
    let state = states.get(scroller);
    let edge: number;

    if (state) {
      // Sync if something scrolled the element without a pointer/key gesture.
      if (Math.abs(topNow - state.written) > DRIFT_EPSILON_PX) {
        state.pos = topNow;
        state.target = topNow;
        state.written = topNow;
      }
      state.pos = clampScroll(state.pos, max);
      state.target = clampScroll(state.target, max);
      edge = state.target;
    } else {
      edge = clampScroll(topNow, max);
    }

    const atLimit =
      dy > 0 ? edge >= max - BOUNDARY_EPSILON_PX : edge <= BOUNDARY_EPSILON_PX;
    if (atLimit) {
      // Let the native event chain to the parent scroller / overscroll.
      if (state) {
        states.delete(scroller);
        if (states.size === 0) stopLoop();
      }
      return;
    }

    event.preventDefault();

    if (!state) {
      const start = clampScroll(topNow, max);
      state = { el: scroller, pos: start, target: start, written: start, last: 0 };
      if (states.size === 0) bindCancel();
      states.set(scroller, state);
      rafId = win.requestAnimationFrame(tick);
    }

    state.target = clampScroll(state.target + dy, max);
  };

  doc.addEventListener("wheel", onWheel, { passive: false });

  return () => {
    doc.removeEventListener("wheel", onWheel);
    cancelAll();
  };
}
