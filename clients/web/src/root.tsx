import { component$ } from "@qwik.dev/core";
import { OverlayScrollbars } from "~/components/OverlayScrollbars";
import {
  DocumentHeadTags,
  RouterOutlet,
  useDocumentHead,
  useLocation,
  useQwikRouter,
} from "@qwik.dev/router";
import { PREVIEW_BOOT_SCRIPT, PREFETCH_PATHS, PreviewRuntime } from "~/preview-runtime";
import { RoutePrefetch } from "~/components/RoutePrefetch";
import { SPECULATION_RULES } from "~/lib/route-prefetch";

import "./global.css";

const DESCRIPTION =
  "A calm, precise preview of the Chat workspace — conversations, threads, and the components that carry them.";

/**
 * Default title/description for pages that don't export their own head.
 * Kept in a child so the root component itself stays non-reactive.
 */
const HeadFallback = component$(() => {
  const head = useDocumentHead();
  const hasDescription = head.meta.some((meta) => meta.name === "description");

  return (
    <>
      {!head.title && <title>Chat — Design Preview</title>}
      {!hasDescription && <meta name="description" content={DESCRIPTION} />}
    </>
  );
});

export default component$(() => {
  useQwikRouter();
  const { url } = useLocation();

  return (
    <>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
        <script dangerouslySetInnerHTML={PREVIEW_BOOT_SCRIPT} />
        <script type="speculationrules" dangerouslySetInnerHTML={SPECULATION_RULES} />

        <HeadFallback />
        <DocumentHeadTags />

        <link rel="canonical" href={url.href} />
      </head>
      <body class="bg-surface-0 text-text-primary font-sans antialiased min-h-dvh">
        <PreviewRuntime />
        <OverlayScrollbars />
        <RoutePrefetch paths={PREFETCH_PATHS} />
        <RouterOutlet />
      </body>
    </>
  );
});
