import { component$ } from "@qwik.dev/core";
import { CursorMotion } from "~/components/CursorMotion";
import { CursorTheme } from "~/components/CursorTheme";
import { OverlayScrollbars } from "~/components/OverlayScrollbars";
import { DesignTheme } from "~/components/DesignTheme";
import {
  DEFAULT_DESIGN_SETTINGS,
  BUBBLE_STYLE_IDS,
  DENSITY_IDS,
  DESIGN_SETTINGS_KEY,
  LANGUAGE_IDS,
  MESSAGE_LAYOUT_IDS,
  RADIUS_IDS,
  SEND_MODE_IDS,
} from "~/lib/design";
import {
  DocumentHeadTags,
  RouterOutlet,
  useDocumentHead,
  useLocation,
  useQwikRouter,
} from "@qwik.dev/router";
import {
  DEFAULT_PALETTE,
  DEFAULT_THEME_MODE,
  PALETTE_IDS,
  THEME_MODE_KEY,
  THEME_PALETTE_KEY,
} from "~/lib/theme";

import "./global.css";

/**
 * Paints the stored theme before the body parses, so dark mode never flashes.
 * The theme controller reconciles storage after hydration.
 */
const BOOT_THEME = `(function(){try{
var d=document.documentElement;
var m=localStorage.getItem(${JSON.stringify(THEME_MODE_KEY)});
var p=localStorage.getItem(${JSON.stringify(THEME_PALETTE_KEY)});
m=["light","dark","system"].indexOf(m)>=0?m:${JSON.stringify(DEFAULT_THEME_MODE)};
p=${JSON.stringify(PALETTE_IDS)}.indexOf(p)>=0?p:${JSON.stringify(DEFAULT_PALETTE)};
var dark=m==="dark"||(m==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);
d.classList.toggle("dark",dark);
d.setAttribute("data-palette",p);
try{
var o=JSON.parse(localStorage.getItem(${JSON.stringify(DESIGN_SETTINGS_KEY)})||"{}");
var ra=${JSON.stringify(RADIUS_IDS)}.indexOf(o&&o.radius)>=0?o.radius:${JSON.stringify(DEFAULT_DESIGN_SETTINGS.radius)};
var de=${JSON.stringify(DENSITY_IDS)}.indexOf(o&&o.density)>=0?o.density:${JSON.stringify(DEFAULT_DESIGN_SETTINGS.density)};
var me=${JSON.stringify(MESSAGE_LAYOUT_IDS)}.indexOf(o&&o.messageLayout)>=0?o.messageLayout:${JSON.stringify(DEFAULT_DESIGN_SETTINGS.messageLayout)};
var bs=${JSON.stringify(BUBBLE_STYLE_IDS)}.indexOf(o&&o.bubbleStyle)>=0?o.bubbleStyle:${JSON.stringify(DEFAULT_DESIGN_SETTINGS.bubbleStyle)};
var la=${JSON.stringify(LANGUAGE_IDS)}.indexOf(o&&o.language)>=0?o.language:${JSON.stringify(DEFAULT_DESIGN_SETTINGS.language)};
var sm=${JSON.stringify(SEND_MODE_IDS)}.indexOf(o&&o.sendMode)>=0?o.sendMode:${JSON.stringify(DEFAULT_DESIGN_SETTINGS.sendMode)};
var rm=typeof (o&&o.reduceMotion)==="boolean"?o.reduceMotion:${JSON.stringify(DEFAULT_DESIGN_SETTINGS.reduceMotion)};
var ts=typeof (o&&o.showTimestamps)==="boolean"?o.showTimestamps:${JSON.stringify(DEFAULT_DESIGN_SETTINGS.showTimestamps)};
d.setAttribute("data-radius",ra);
d.setAttribute("data-density",de);
d.setAttribute("data-messages",me);
d.setAttribute("data-bubbles",bs);
d.setAttribute("lang",la);
d.setAttribute("data-send-mode",sm);
d.setAttribute("data-motion",rm?"reduced":"full");
d.setAttribute("data-timestamps",ts?"on":"off");
}catch(e2){
d.setAttribute("data-radius",${JSON.stringify(DEFAULT_DESIGN_SETTINGS.radius)});
d.setAttribute("data-density",${JSON.stringify(DEFAULT_DESIGN_SETTINGS.density)});
d.setAttribute("data-messages",${JSON.stringify(DEFAULT_DESIGN_SETTINGS.messageLayout)});
d.setAttribute("data-bubbles",${JSON.stringify(DEFAULT_DESIGN_SETTINGS.bubbleStyle)});
d.setAttribute("lang",${JSON.stringify(DEFAULT_DESIGN_SETTINGS.language)});
d.setAttribute("data-send-mode",${JSON.stringify(DEFAULT_DESIGN_SETTINGS.sendMode)});
d.setAttribute("data-motion",${JSON.stringify(DEFAULT_DESIGN_SETTINGS.reduceMotion ? "reduced" : "full")});
d.setAttribute("data-timestamps",${JSON.stringify(DEFAULT_DESIGN_SETTINGS.showTimestamps ? "on" : "off")});
}
}catch(e){}})();`;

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
        <script dangerouslySetInnerHTML={BOOT_THEME} />

        <HeadFallback />
        <DocumentHeadTags />

        <link rel="canonical" href={url.href} />
      </head>
      <body class="bg-surface-0 text-text-primary font-sans antialiased min-h-dvh">
        <DesignTheme />
        <CursorTheme />
        <CursorMotion />
        <OverlayScrollbars />
        <RouterOutlet />
      </body>
    </>
  );
});
