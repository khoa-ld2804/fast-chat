import { component$ } from "@qwik.dev/core";
import {
  DocumentHeadTags,
  RouterOutlet,
  useDocumentHead,
  useLocation,
  useQwikRouter,
} from "@qwik.dev/router";
import { PREVIEW_BOOT_SCRIPT, PREFETCH_PATHS, PreviewRuntime } from "~/preview-runtime";
import { PwaRegister } from "~/components/PwaRegister";
import { RoutePrefetch } from "~/components/RoutePrefetch";
import { SmoothWheel } from "~/components/SmoothWheel";
import { SPECULATION_RULES } from "~/lib/route-prefetch";
import { I18nProvider } from "~/data/i18n/qwik";

import "./global.css";

const DESCRIPTION =
  "Fast Chat — chat, but fast. A calm, precise preview of conversations, threads, and the components that carry them.";

/**
 * Critical canvas colors painted before external CSS arrives so a dark-theme
 * hard load never flashes the browser's default white canvas. Values mirror
 * `--surface-0` in styles/palettes.css for every palette/mode; the boot script
 * sets `.dark` + `data-palette` before body parse, and full CSS takes over once
 * loaded. No layout or hydration impact (style only, no DOM attributes).
 */
const CRITICAL_CANVAS_CSS = [
  "html{background-color:#141821;color-scheme:dark}",
  'html[data-palette="slack"].dark{background-color:#202428}',
  'html[data-palette="linear"].dark{background-color:#121317}',
  'html[data-palette="mono"].dark{background-color:#151515}',
  'html[data-palette="notebook"].dark{background-color:#1C1B19}',
  "html:not(.dark){background-color:#F1F3F8;color-scheme:light}",
  'html[data-palette="slack"]:not(.dark){background-color:#F3F3F3}',
  'html[data-palette="linear"]:not(.dark){background-color:#F3F4F7}',
  'html[data-palette="mono"]:not(.dark){background-color:#F2F2F2}',
  'html[data-palette="notebook"]:not(.dark){background-color:#F6F1E7}',
].join("");

/**
 * Default title/description for pages that don't export their own head.
 * Kept in a child so the root component itself stays non-reactive.
 */
const HeadFallback = component$(() => {
  const head = useDocumentHead();
  const hasDescription = head.meta.some((meta) => meta.name === "description");

  return (
    <>
      {!head.title && <title>Fast Chat — Design Preview</title>}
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
        <link rel="manifest" href="/manifest.json" />
        <meta name="theme-color" content="#141821" />
        <meta name="theme-color" media="(prefers-color-scheme: light)" content="#F1F3F8" />
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="Fast Chat" />
        <style dangerouslySetInnerHTML={CRITICAL_CANVAS_CSS} />
        <script dangerouslySetInnerHTML={PREVIEW_BOOT_SCRIPT} />
        <script type="speculationrules" dangerouslySetInnerHTML={SPECULATION_RULES} />

        <HeadFallback />
        <DocumentHeadTags />

        <link rel="canonical" href={url.href} />
      </head>
      <body class="bg-surface-0 text-text-primary font-sans antialiased min-h-dvh">
        <I18nProvider>
          <PreviewRuntime />
          <PwaRegister />
          <SmoothWheel />
          <RoutePrefetch paths={PREFETCH_PATHS} />
          <RouterOutlet />
        </I18nProvider>
      </body>
    </>
  );
});
