import { isBrowser, useSignal, useVisibleTask$, type Signal } from "@qwik.dev/core";
import { withFadeTransition } from "./view-transition";

export type RadiusId = "sharp" | "soft" | "round";
export type DensityId = "compact" | "comfortable" | "roomy";
export type MessageLayoutId = "bubbles" | "stream";
export type BubbleStyleId = "solid" | "outline" | "transparent" | "none";
export type LanguageId = "en" | "vi" | "ja" | "es" | "fr" | "zh";
import type { SendModeId } from "./send-strategy";
export type { SendModeId };

export interface DesignSettings {
  radius: RadiusId;
  density: DensityId;
  messageLayout: MessageLayoutId;
  bubbleStyle: BubbleStyleId;
  bubbleMine: boolean;
  language: LanguageId;
  sendMode: SendModeId;
  reduceMotion: boolean;
  showTimestamps: boolean;
}

export const DESIGN_SETTINGS_KEY = "chat.design";
export const DESIGN_SETTINGS_EVENT = "chat:design-change";

export const RADIUS_OPTIONS = [
  { id: "sharp", label: "Sharp", blurb: "Almost square corners", preview: 2 },
  { id: "soft", label: "Soft", blurb: "Slightly rounded corners", preview: 5 },
  { id: "round", label: "Round", blurb: "Soft, more rounded corners", preview: 11 },
] as const;

export const DENSITY_OPTIONS = [
  { id: "compact", label: "Compact", blurb: "Tighter spacing, more messages on screen" },
  { id: "comfortable", label: "Comfortable", blurb: "Balanced spacing" },
  { id: "roomy", label: "Roomy", blurb: "More space between rows and panels" },
] as const;

export const MESSAGE_LAYOUT_OPTIONS = [
  {
    id: "bubbles",
    label: "Chat bubbles",
    hint: "Right & left",
    blurb: "Your messages on the right, everyone else's on the left",
  },
  {
    id: "stream",
    label: "Flat stream",
    hint: "One column",
    blurb: "Every message in one left-aligned column",
  },
] as const;

export const BUBBLE_STYLE_OPTIONS = [
  { id: "solid", label: "Solid", blurb: "Filled bubble with accent depth" },
  { id: "outline", label: "Outline", blurb: "Bordered bubble, no fill" },
  { id: "transparent", label: "Transparent", blurb: "Almost invisible tint" },
  { id: "none", label: "No bubbles", blurb: "Plain text with no bubble shape" },
] as const;

export const LANGUAGE_OPTIONS = [
  { id: "en", label: "English" },
  { id: "vi", label: "Tiếng Việt" },
  { id: "ja", label: "日本語" },
  { id: "es", label: "Español" },
  { id: "fr", label: "Français" },
  { id: "zh", label: "简体中文" },
] as const;

export const SEND_MODE_OPTIONS = [
  { id: "enter", label: "Press Enter to send", subtitle: "Shift+Enter adds a new line" },
  { id: "editor", label: "Enter adds a new line", subtitle: "Click Send or press Ctrl/⌘+Enter" },
] as const;

export const RADIUS_IDS: readonly RadiusId[] = RADIUS_OPTIONS.map((option) => option.id);
export const DENSITY_IDS: readonly DensityId[] = DENSITY_OPTIONS.map((option) => option.id);
export const MESSAGE_LAYOUT_IDS: readonly MessageLayoutId[] = MESSAGE_LAYOUT_OPTIONS.map(
  (option) => option.id,
);
export const BUBBLE_STYLE_IDS: readonly BubbleStyleId[] = BUBBLE_STYLE_OPTIONS.map(
  (option) => option.id,
);
export const LANGUAGE_IDS: readonly LanguageId[] = LANGUAGE_OPTIONS.map((option) => option.id);
export const SEND_MODE_IDS: readonly SendModeId[] = SEND_MODE_OPTIONS.map((option) => option.id);

export const DEFAULT_DESIGN_SETTINGS: DesignSettings = {
  radius: "soft",
  density: "comfortable",
  messageLayout: "bubbles",
  bubbleStyle: "solid",
  bubbleMine: true,
  language: "en",
  sendMode: "enter",
  reduceMotion: false,
  showTimestamps: true,
};

const RADIUS_ID_SET = new Set<string>(RADIUS_IDS);
const DENSITY_ID_SET = new Set<string>(DENSITY_IDS);
const MESSAGE_LAYOUT_ID_SET = new Set<string>(MESSAGE_LAYOUT_IDS);
const LANGUAGE_ID_SET = new Set<string>(LANGUAGE_IDS);
const BUBBLE_STYLE_ID_SET = new Set<string>(BUBBLE_STYLE_IDS);
const SEND_MODE_ID_SET = new Set<string>(SEND_MODE_IDS);

function isRadiusId(value: unknown): value is RadiusId {
  return typeof value === "string" && RADIUS_ID_SET.has(value);
}

function isDensityId(value: unknown): value is DensityId {
  return typeof value === "string" && DENSITY_ID_SET.has(value);
}

function isMessageLayoutId(value: unknown): value is MessageLayoutId {
  return typeof value === "string" && MESSAGE_LAYOUT_ID_SET.has(value);
}

function isLanguageId(value: unknown): value is LanguageId {
  return typeof value === "string" && LANGUAGE_ID_SET.has(value);
}

function isBubbleStyleId(value: unknown): value is BubbleStyleId {
  return typeof value === "string" && BUBBLE_STYLE_ID_SET.has(value);
}

function isSendModeId(value: unknown): value is SendModeId {
  return typeof value === "string" && SEND_MODE_ID_SET.has(value);
}

export function normalizeDesignSettings(raw: unknown): DesignSettings {
  const value = raw && typeof raw === "object" ? (raw as Partial<Record<keyof DesignSettings, unknown>>) : {};
  return {
    radius: isRadiusId(value.radius) ? value.radius : DEFAULT_DESIGN_SETTINGS.radius,
    density: isDensityId(value.density) ? value.density : DEFAULT_DESIGN_SETTINGS.density,
    messageLayout: isMessageLayoutId(value.messageLayout)
      ? value.messageLayout
      : DEFAULT_DESIGN_SETTINGS.messageLayout,
    bubbleStyle: isBubbleStyleId(value.bubbleStyle)
      ? value.bubbleStyle
      : DEFAULT_DESIGN_SETTINGS.bubbleStyle,
    bubbleMine: typeof value.bubbleMine === "boolean"
      ? value.bubbleMine
      : DEFAULT_DESIGN_SETTINGS.bubbleMine,
    language: isLanguageId(value.language) ? value.language : DEFAULT_DESIGN_SETTINGS.language,
    sendMode: isSendModeId(value.sendMode) ? value.sendMode : DEFAULT_DESIGN_SETTINGS.sendMode,
    reduceMotion: typeof value.reduceMotion === "boolean"
      ? value.reduceMotion
      : DEFAULT_DESIGN_SETTINGS.reduceMotion,
    showTimestamps: typeof value.showTimestamps === "boolean"
      ? value.showTimestamps
      : DEFAULT_DESIGN_SETTINGS.showTimestamps,
  };
}

export function parseDesignSettings(json: string | null): DesignSettings {
  if (!json) return { ...DEFAULT_DESIGN_SETTINGS };
  try {
    return normalizeDesignSettings(JSON.parse(json));
  } catch {
    return { ...DEFAULT_DESIGN_SETTINGS };
  }
}

export function loadDesignSettings(): DesignSettings {
  if (!isBrowser) return { ...DEFAULT_DESIGN_SETTINGS };
  try {
    return parseDesignSettings(localStorage.getItem(DESIGN_SETTINGS_KEY));
  } catch {
    return { ...DEFAULT_DESIGN_SETTINGS };
  }
}

export function applyDesignSettings(settings: DesignSettings): void {
  if (!isBrowser) return;
  const root = document.documentElement;
  root.dataset.radius = settings.radius;
  root.dataset.density = settings.density;
  root.dataset.messages = settings.messageLayout;
  root.dataset.bubbles = settings.bubbleStyle;
  root.dataset.bubbleMine = settings.bubbleMine ? "on" : "off";
  root.lang = settings.language;
  root.dataset.sendMode = settings.sendMode;
  root.dataset.motion = settings.reduceMotion ? "reduced" : "full";
  root.dataset.timestamps = settings.showTimestamps ? "on" : "off";
}

/** Reactive send-key preference; SSR-safe initial value is "enter". */
export function useSendMode(): Signal<SendModeId> {
  const sendMode = useSignal<SendModeId>("enter");
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    if (!isBrowser) return;
    const sync = (next?: DesignSettings) => {
      sendMode.value = (next ?? loadDesignSettings()).sendMode;
    };
    sync();
    const onSettings = (event: Event) => {
      sync(normalizeDesignSettings((event as CustomEvent<unknown>).detail));
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key !== DESIGN_SETTINGS_KEY) return;
      sync(parseDesignSettings(event.newValue));
    };
    window.addEventListener(DESIGN_SETTINGS_EVENT, onSettings);
    window.addEventListener("storage", onStorage);
    cleanup(() => {
      window.removeEventListener(DESIGN_SETTINGS_EVENT, onSettings);
      window.removeEventListener("storage", onStorage);
    });
  });
  return sendMode;
}

/** Persist, apply immediately, and notify DesignTheme (other tabs stay in sync). */
export function saveDesignSettings(settings: DesignSettings): void {
  if (!isBrowser) return;
  const normalized = normalizeDesignSettings(settings);
  withFadeTransition(() => {
    applyDesignSettings(normalized);
    window.dispatchEvent(
      new CustomEvent<DesignSettings>(DESIGN_SETTINGS_EVENT, { detail: normalized }),
    );
  });
  try {
    localStorage.setItem(DESIGN_SETTINGS_KEY, JSON.stringify(normalized));
  } catch {
    /* Storage can be unavailable; the live attributes still apply in this tab. */
  }
}
