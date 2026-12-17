import { component$, useVisibleTask$ } from "@qwik.dev/core";

/**
 * Slim themed overlay scrollbars.
 *
 * Native Chromium scrollbars ignore the page cursor (Chromium bug 41409180),
 * so hovering a scrollbar snapped back to the OS pointer. These overlays are
 * regular elements: they keep the custom hover cursor, adapt to every palette,
 * and leave wheel/touch/keyboard scrolling on the native scroller underneath.
 */

type Target = Document | HTMLElement;

interface Entry {
  target: Target;
  track: HTMLDivElement;
  thumb: HTMLDivElement;
  onDown: (event: PointerEvent) => void;
  visibleOverride: boolean;
}

const TRACK_CLASS = "osb-track";
const THUMB_CLASS = "osb-thumb";
const MIN_THUMB = 28;
const TRACK_INSET = 3;

function getScroller(): HTMLElement {
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
}

function viewportScrollable(): boolean {
  return getScroller().scrollHeight > window.innerHeight + 1;
}

function candidateScrollable(el: HTMLElement): boolean {
  if (el.classList.contains(TRACK_CLASS)) return false;
  if (el.clientHeight < 24 || el.clientWidth < 48) return false;
  const overflowY = window.getComputedStyle(el).overflowY;
  if (overflowY !== "auto" && overflowY !== "scroll" && overflowY !== "overlay") return false;
  return el.scrollHeight > el.clientHeight + 1;
}

interface Metrics {
  top: number;
  right: number;
  bottom: number;
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  setScroll: (value: number) => void;
}

function readMetrics(target: Target): Metrics {
  if (target === document) {
    const scroller = getScroller();
    return {
      top: 0,
      right: window.innerWidth,
      bottom: window.innerHeight,
      scrollTop: scroller.scrollTop,
      scrollHeight: scroller.scrollHeight,
      clientHeight: window.innerHeight,
      setScroll: (value) => window.scrollTo(0, value),
    };
  }
  const el = target as HTMLElement;
  const rect = el.getBoundingClientRect();
  return {
    top: rect.top,
    right: rect.right,
    bottom: rect.bottom,
    scrollTop: el.scrollTop,
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
    setScroll: (value) => {
      el.scrollTop = value;
    },
  };
}

export const OverlayScrollbars = component$(() => {
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    if (!window.matchMedia("(pointer: fine)").matches) return;

    let disposed = false;
    let rafSync = 0;
    let rafUpdate = 0;
    let pointerX = -999;
    let pointerY = -999;
    const entries = new Map<Target, Entry>();

    const updateEntry = (entry: Entry, metrics?: Metrics) => {
      const m = metrics ?? readMetrics(entry.target);
      const height = Math.max(0, Math.min(window.innerHeight, m.bottom) - Math.max(0, m.top) - 4);
      const width = entry.target === document ? window.innerWidth : m.right;
      const visible =
        m.scrollHeight > m.clientHeight + 1 &&
        height >= 36 &&
        width > 0 &&
        m.bottom > 0 &&
        m.top < window.innerHeight &&
        m.right > 0;

      if (!visible) {
        entry.track.style.display = "none";
        return;
      }

      const right = Math.max(0, window.innerWidth - m.right) + TRACK_INSET;
      const trackTop = Math.max(0, m.top) + 2;
      const trackHeight = height - 4;
      const thumbHeight = Math.max(
        MIN_THUMB,
        Math.min(trackHeight, Math.round((m.clientHeight / m.scrollHeight) * trackHeight)),
      );
      const maxThumb = Math.max(1, trackHeight - thumbHeight);
      const maxScroll = Math.max(1, m.scrollHeight - m.clientHeight);
      const thumbTop = Math.round(Math.min(1, Math.max(0, m.scrollTop / maxScroll)) * maxThumb);
      const elevated =
        entry.target !== document &&
        !!(entry.target as HTMLElement).closest('[role="dialog"],[role="alertdialog"]');

      const dragging = entry.track.dataset.dragging === "true";
      const trackHovered = entry.track.matches(":hover");
      const pointerNear = entry.target === document
        ? pointerX >= window.innerWidth - 28 && pointerY >= 0 && pointerY <= window.innerHeight
        : (entry.target as HTMLElement).matches(":hover");
      const shown = dragging || trackHovered || pointerNear || entry.visibleOverride;

      entry.track.style.display = "block";
      entry.track.style.top = `${trackTop}px`;
      entry.track.style.right = `${right}px`;
      entry.track.style.height = `${trackHeight}px`;
      entry.track.dataset.elevated = elevated ? "true" : "false";
      entry.track.dataset.visible = shown ? "true" : "false";
      entry.thumb.style.height = `${thumbHeight}px`;
      entry.thumb.style.transform = `translateY(${thumbTop}px)`;
    };

    const updateAll = () => {
      for (const entry of entries.values()) updateEntry(entry);
    };

    const removeEntry = (target: Target, entry: Entry) => {
      entry.track.removeEventListener("pointerdown", entry.onDown);
      entry.track.remove();
      entries.delete(target);
    };

    const createEntry = (target: Target): Entry => {
      const track = document.createElement("div");
      track.className = TRACK_CLASS;
      track.setAttribute("aria-hidden", "true");
      const thumb = document.createElement("div");
      thumb.className = THUMB_CLASS;
      track.appendChild(thumb);
      document.body.appendChild(track);

      const onDown = (event: PointerEvent) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();

        const startMetrics = readMetrics(target);
        const maxScroll = Math.max(1, startMetrics.scrollHeight - startMetrics.clientHeight);
        const trackRect = track.getBoundingClientRect();
        const thumbRect = thumb.getBoundingClientRect();
        const maxThumbTop = Math.max(1, trackRect.height - thumbRect.height);
        let scroll = startMetrics.scrollTop;

        if (!thumb.contains(event.target as Node)) {
          const clickTop = Math.min(
            maxThumbTop,
            Math.max(0, event.clientY - trackRect.top - thumbRect.height / 2),
          );
          scroll = (clickTop / maxThumbTop) * maxScroll;
          startMetrics.setScroll(scroll);
        }

        const startY = event.clientY;
        const startScroll = scroll;
        track.dataset.dragging = "true";
        const entry = entries.get(target);
        if (entry) entry.visibleOverride = true;
        scheduleUpdate();

        const onMove = (move: PointerEvent) => {
          const metrics = readMetrics(target);
          const max = Math.max(1, metrics.scrollHeight - metrics.clientHeight);
          const rect = track.getBoundingClientRect();
          const thumbH = thumb.getBoundingClientRect().height;
          const maxT = Math.max(1, rect.height - thumbH);
          const next = Math.min(
            max,
            Math.max(0, startScroll + ((move.clientY - startY) / maxT) * max),
          );
          metrics.setScroll(next);
          scheduleUpdate();
        };
        const onUp = () => {
          delete track.dataset.dragging;
          const entry = entries.get(target);
          if (entry) entry.visibleOverride = false;
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("pointerup", onUp);
          window.removeEventListener("pointercancel", onUp);
          scheduleUpdate();
        };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
        window.addEventListener("pointercancel", onUp);
      };

      track.addEventListener("pointerdown", onDown);
      return { target, track, thumb, onDown, visibleOverride: false };
    };

    const syncTargets = () => {
      if (disposed) return;
      const found = new Set<Target>();
      if (viewportScrollable()) found.add(document);
      document.body.querySelectorAll<HTMLElement>("*").forEach((el) => {
        if (candidateScrollable(el)) found.add(el);
      });

      for (const [target, entry] of [...entries]) {
        if (!found.has(target)) removeEntry(target, entry);
      }
      for (const target of found) {
        if (!entries.has(target)) entries.set(target, createEntry(target));
      }
    };

    const scheduleUpdate = () => {
      if (disposed || rafUpdate) return;
      rafUpdate = window.requestAnimationFrame(() => {
        rafUpdate = 0;
        if (!disposed) updateAll();
      });
    };

    const scheduleSync = () => {
      if (disposed || rafSync) return;
      rafSync = window.requestAnimationFrame(() => {
        rafSync = 0;
        if (disposed) return;
        syncTargets();
        updateAll();
      });
    };

    const isOwnMutation = (records: MutationRecord[]): boolean =>
      records.length > 0 &&
      records.every((record) => {
        const nodes = [...record.addedNodes, ...record.removedNodes];
        if (nodes.length === 0) return true;
        if (record.type === "attributes") {
          return (record.target as Element).classList?.contains(TRACK_CLASS) ?? false;
        }
        return nodes.every(
          (node) => node instanceof Element && node.classList.contains(TRACK_CLASS),
        );
      });

    const mutationObserver = new MutationObserver((records) => {
      if (!isOwnMutation(records)) scheduleSync();
    });
    mutationObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "style", "hidden"],
    });

    const resizeObserver = new ResizeObserver(scheduleSync);
    resizeObserver.observe(document.body);

    const onScroll = () => scheduleUpdate();
    const onResize = () => scheduleSync();
    const onPointerMove = (event: PointerEvent) => {
      pointerX = event.clientX;
      pointerY = event.clientY;
      scheduleUpdate();
    };
    const onPointerLeave = () => {
      pointerX = -999;
      pointerY = -999;
      scheduleUpdate();
    };
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onPointerLeave);

    const boot = window.setTimeout(scheduleSync, 60);
    const fontsReady = document.fonts?.ready;
    void fontsReady?.then(scheduleSync).catch(() => undefined);
    scheduleSync();

    cleanup(() => {
      disposed = true;
      window.clearTimeout(boot);
      if (rafSync) window.cancelAnimationFrame(rafSync);
      if (rafUpdate) window.cancelAnimationFrame(rafUpdate);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onPointerMove);
      document.documentElement.removeEventListener("pointerleave", onPointerLeave);
      mutationObserver.disconnect();
      resizeObserver.disconnect();
      for (const [target, entry] of [...entries]) removeEntry(target, entry);
    });
  });

  return <></>;
});
