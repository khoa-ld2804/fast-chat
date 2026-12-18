import { component$, isBrowser, useVisibleTask$ } from "@qwik.dev/core";

const SW_PATH = "/sw.js";

/**
 * Registers the static-asset service worker in production builds only.
 * Dev serves leave no worker registered so stale caches never trap HMR.
 */
export const PwaRegister = component$(() => {
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    if (!isBrowser) return;

    // Dev: never register; also clear a worker/cache left by a local preview
    // on the same origin so HMR can never be trapped behind stale assets.
    if (!import.meta.env.PROD) {
      if ("serviceWorker" in navigator) {
        void navigator.serviceWorker
          .getRegistrations()
          .then((registrations) =>
            Promise.all(
              registrations
                .filter((registration) =>
                  (registration.active?.scriptURL ?? registration.installing?.scriptURL ?? "").endsWith(SW_PATH),
                )
                .map((registration) => registration.unregister()),
            ),
          )
          .catch(() => undefined);
      }
      if ("caches" in window) {
        void caches
          .keys()
          .then((keys) =>
            Promise.all(
              keys
                .filter((key) => key.startsWith("fast-chat-"))
                .map((key) => caches.delete(key)),
            ),
          )
          .catch(() => undefined);
      }
      return;
    }
    if (!("serviceWorker" in navigator)) return;

    let cancelled = false;
    const register = () => {
      if (cancelled) return;
      navigator.serviceWorker.register(SW_PATH, { scope: "/" }).catch(() => {
        /* Unsupported or blocked (private mode, insecure context); app still works online. */
      });
    };

    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });

    cleanup(() => {
      cancelled = true;
      window.removeEventListener("load", register);
    });
  });

  return null;
});
