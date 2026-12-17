import { isBrowser, useVisibleTask$, type Signal } from "@qwik.dev/core";

/** Warm the workspace's reactive render chunk during idle so the first channel click paints its pending row immediately. */
export function useNavWarm(navWarm: Signal<boolean>) {
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    if (!isBrowser) return;
    const warm = () => {
      navWarm.value = true;
    };
    let idleId: number | null = null;
    let timeoutId: number | null = null;
    if (typeof window.requestIdleCallback === "function") {
      idleId = window.requestIdleCallback(warm, { timeout: 300 });
    } else {
      timeoutId = window.setTimeout(warm, 80);
    }
    cleanup(() => {
      if (idleId !== null && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idleId);
      }
      if (timeoutId !== null) window.clearTimeout(timeoutId);
    });
  });
}

/** Clear any in-flight preview room-load timer when the workspace unmounts. */
export function useRoomLoadCleanup(roomLoadTimer: Signal<number | null>) {
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    cleanup(() => {
      if (roomLoadTimer.value !== null) {
        window.clearTimeout(roomLoadTimer.value);
        roomLoadTimer.value = null;
      }
    });
  });
}
