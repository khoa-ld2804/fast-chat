import { component$, isBrowser, useVisibleTask$ } from "@qwik.dev/core";
import { installSmoothWheel } from "~/data/appearance/smooth-wheel";

/** Client-only smooth wheel scrolling installer. Renders nothing. */
export const SmoothWheel = component$(() => {
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    if (!isBrowser) return;
    cleanup(installSmoothWheel());
  });
  return null;
});
