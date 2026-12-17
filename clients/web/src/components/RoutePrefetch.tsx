import { component$, isBrowser, useVisibleTask$ } from "@qwik.dev/core";
import { installRoutePrefetch } from "~/lib/route-prefetch";

export interface RoutePrefetchProps {
  paths?: readonly string[];
}

/** Client-only installer for native-anchor route prefetching. Renders nothing. */
export const RoutePrefetch = component$<RoutePrefetchProps>((props) => {
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    if (!isBrowser) return;
    cleanup(installRoutePrefetch(props.paths));
  });
  return null;
});
