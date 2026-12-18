import { component$ } from "@qwik.dev/core";
import { DesignThemeEngine } from "~/data/appearance/root-engines";
import {
  BUBBLE_STYLE_IDS,
  DEFAULT_DESIGN_SETTINGS,
  DESIGN_SETTINGS_KEY,
  FONT_SIZE_MESSAGE,
  FONT_SIZE_UI,
  TEXT_DENSITY,
  LANGUAGE_IDS,
  MESSAGE_LAYOUT_IDS,
  RADIUS_IDS,
  SEND_MODE_IDS,
} from "~/core/appearance/design";
import {
  DEFAULT_PALETTE,
  DEFAULT_THEME_MODE,
  PALETTE_IDS,
  THEME_MODE_KEY,
  THEME_PALETTE_KEY,
} from "~/core/appearance/theme";
import type { PreviewRuntimeModule } from "./contract";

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
o=o&&typeof o==="object"?o:{};
var ra=${JSON.stringify(RADIUS_IDS)}.indexOf(o.radius)>=0?o.radius:${JSON.stringify(DEFAULT_DESIGN_SETTINGS.radius)};
var legacyDensity={compact:90,comfortable:100,roomy:112};
var me=${JSON.stringify(MESSAGE_LAYOUT_IDS)}.indexOf(o.messageLayout)>=0?o.messageLayout:${JSON.stringify(DEFAULT_DESIGN_SETTINGS.messageLayout)};
var styleIds=${JSON.stringify(BUBBLE_STYLE_IDS)};
var legacyStyle=styleIds.indexOf(o.bubbleStyle)>=0?o.bubbleStyle:undefined;
var legacyMine=typeof o.bubbleMine==="boolean"?o.bubbleMine:undefined;
var bsMine=styleIds.indexOf(o.bubbleStyleMine)>=0?o.bubbleStyleMine:(legacyStyle!==undefined?(legacyStyle==="none"||legacyMine===false?"none":legacyStyle):(legacyMine===false?"none":${JSON.stringify(DEFAULT_DESIGN_SETTINGS.bubbleStyleMine)}));
var bsOther=styleIds.indexOf(o.bubbleStyleOther)>=0?o.bubbleStyleOther:(legacyStyle!==undefined?legacyStyle:${JSON.stringify(DEFAULT_DESIGN_SETTINGS.bubbleStyleOther)});
var fn=function(v,min,max,step,def){if(typeof v!=="number"||!isFinite(v))return def;var c=Math.min(max,Math.max(min,v));var s=Math.round(c/step)*step;var b=Math.min(max,Math.max(min,s));return Math.round(b*100)/100;};
var fm=fn(o.fontSizeMessage,${FONT_SIZE_MESSAGE.min},${FONT_SIZE_MESSAGE.max},${FONT_SIZE_MESSAGE.step},${FONT_SIZE_MESSAGE.default});
var fu=fn(o.fontSizeUi,${FONT_SIZE_UI.min},${FONT_SIZE_UI.max},${FONT_SIZE_UI.step},${FONT_SIZE_UI.default});
var td=fn(typeof o.textDensity==="number"?o.textDensity:legacyDensity[o.density],${TEXT_DENSITY.min},${TEXT_DENSITY.max},${TEXT_DENSITY.step},${TEXT_DENSITY.default});
var de=td<95?"compact":td>108?"roomy":"comfortable";
var la=${JSON.stringify(LANGUAGE_IDS)}.indexOf(o.language)>=0?o.language:${JSON.stringify(DEFAULT_DESIGN_SETTINGS.language)};
var sm=${JSON.stringify(SEND_MODE_IDS)}.indexOf(o.sendMode)>=0?o.sendMode:${JSON.stringify(DEFAULT_DESIGN_SETTINGS.sendMode)};
var rm=typeof o.reduceMotion==="boolean"?o.reduceMotion:${JSON.stringify(DEFAULT_DESIGN_SETTINGS.reduceMotion)};
var ts=typeof o.showTimestamps==="boolean"?o.showTimestamps:${JSON.stringify(DEFAULT_DESIGN_SETTINGS.showTimestamps)};
d.setAttribute("data-radius",ra);
d.setAttribute("data-density",de);
d.setAttribute("data-messages",me);
d.setAttribute("data-bubbles-mine",bsMine);
d.setAttribute("data-bubbles-other",bsOther);
d.setAttribute("data-bubbles",bsOther);
d.setAttribute("data-bubble-mine",bsMine!=="none"?"on":"off");
d.style.setProperty("--density-scale",String(Math.round((td/${TEXT_DENSITY.default})*1e6)/1e6));
d.style.setProperty("--font-size-message",fm+"px");
d.style.setProperty("--font-size-ui",fu+"px");
d.style.setProperty("--ui-font-scale",String(Math.round((fu/${FONT_SIZE_UI.default})*1e6)/1e6));
d.setAttribute("lang",la);
d.setAttribute("data-send-mode",sm);
d.setAttribute("data-motion",rm?"reduced":"full");
d.setAttribute("data-timestamps",ts?"on":"off");
}catch(e2){
d.setAttribute("data-radius",${JSON.stringify(DEFAULT_DESIGN_SETTINGS.radius)});
d.setAttribute("data-density",${JSON.stringify(DEFAULT_DESIGN_SETTINGS.density)});
d.setAttribute("data-messages",${JSON.stringify(DEFAULT_DESIGN_SETTINGS.messageLayout)});
d.setAttribute("data-bubbles-mine",${JSON.stringify(DEFAULT_DESIGN_SETTINGS.bubbleStyleMine)});
d.setAttribute("data-bubbles-other",${JSON.stringify(DEFAULT_DESIGN_SETTINGS.bubbleStyleOther)});
d.setAttribute("data-bubbles",${JSON.stringify(DEFAULT_DESIGN_SETTINGS.bubbleStyle)});
d.setAttribute("data-bubble-mine",${JSON.stringify(DEFAULT_DESIGN_SETTINGS.bubbleMine ? "on" : "off")});
d.style.setProperty("--density-scale","1");
d.style.setProperty("--font-size-message",${JSON.stringify(`${DEFAULT_DESIGN_SETTINGS.fontSizeMessage}px`)});
d.style.setProperty("--font-size-ui",${JSON.stringify(`${DEFAULT_DESIGN_SETTINGS.fontSizeUi}px`)});
d.style.setProperty("--ui-font-scale","1");
d.setAttribute("lang",${JSON.stringify(DEFAULT_DESIGN_SETTINGS.language)});
d.setAttribute("data-send-mode",${JSON.stringify(DEFAULT_DESIGN_SETTINGS.sendMode)});
d.setAttribute("data-motion",${JSON.stringify(DEFAULT_DESIGN_SETTINGS.reduceMotion ? "reduced" : "full")});
d.setAttribute("data-timestamps",${JSON.stringify(DEFAULT_DESIGN_SETTINGS.showTimestamps ? "on" : "off")});
}
}catch(e){}})();`;

/**
 * Custom cursor runtime is deferred for now; the app uses native cursors.
 * Kept in the repo but not imported or rendered here.
 */
const PreviewRuntimeImpl = component$(() => (
  <>
    <DesignThemeEngine />
  </>
));

const impl = {
  PREVIEW_BOOT_SCRIPT: BOOT_THEME,
  PreviewRuntime: PreviewRuntimeImpl,
  PREFETCH_PATHS: ["/", "/docs/", "/design/", "/templates/"] as const,
} satisfies PreviewRuntimeModule;

export const PREVIEW_BOOT_SCRIPT = impl.PREVIEW_BOOT_SCRIPT;
export const PreviewRuntime = impl.PreviewRuntime;
export const PREFETCH_PATHS = impl.PREFETCH_PATHS;
