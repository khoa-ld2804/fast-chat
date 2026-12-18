export type RadiusId = "sharp" | "soft" | "round";
export type DensityId = "compact" | "comfortable" | "roomy";
export type MessageLayoutId = "bubbles" | "stream" | "teams";
export type BubbleStyleId = "solid" | "outline" | "transparent" | "none";
export type BubbleTargetId = "mine" | "other";
export type LanguageId = "en" | "vi" | "ja" | "es" | "fr" | "zh";
import type { SendModeId } from "../../lib/send-strategy";
export type { SendModeId };

export interface DesignSettings {
  radius: RadiusId;
  /** Legacy mirror derived from `textDensity` (kept for old consumers). */
  density: DensityId;
  messageLayout: MessageLayoutId;
  /** Legacy mirror of `bubbleStyleOther` (kept for old consumers / pre-hydration CSS). */
  bubbleStyle: BubbleStyleId;
  /** Legacy mirror of `bubbleStyleMine !== "none"`. */
  bubbleMine: boolean;
  /** Independent bubble style for the current user's messages. */
  bubbleStyleMine: BubbleStyleId;
  /** Independent bubble style for everyone else's messages. */
  bubbleStyleOther: BubbleStyleId;
  /** Text density percentage (50–200, 1 step); 100 scales layout/message spacing 1×. */
  textDensity: number;
  /** Message text size in px (8–36, 0.1 step). */
  fontSizeMessage: number;
  /** Chat interface text size in px (6–40, 0.1 step). */
  fontSizeUi: number;
  language: LanguageId;
  sendMode: SendModeId;
  reduceMotion: boolean;
  showTimestamps: boolean;
}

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
  {
    id: "teams",
    label: "Teams",
    hint: "By team",
    blurb: "Your team on the right, other teams on the left",
  },
] as const;

export const BUBBLE_STYLE_OPTIONS = [
  { id: "solid", label: "Solid", blurb: "Filled bubble with accent depth" },
  { id: "outline", label: "Outline", blurb: "Bordered bubble, no fill" },
  { id: "transparent", label: "Transparent", blurb: "Almost invisible tint" },
  { id: "none", label: "No bubbles", blurb: "Plain text with no bubble shape" },
] as const;

export const BUBBLE_TARGET_OPTIONS = [
  { id: "mine", label: "Your messages", blurb: "Bubble style for messages you send" },
  { id: "other", label: "Others' messages", blurb: "Bubble style for messages from everyone else" },
] as const;

export const FONT_SIZE_MESSAGE = {
  min: 8,
  max: 36,
  step: 0.1,
  sliderStep: 0.5,
  default: 13.5,
} as const;

export const FONT_SIZE_UI = {
  min: 6,
  max: 40,
  step: 0.1,
  sliderStep: 0.5,
  default: 13.5,
} as const;

export const TEXT_DENSITY = {
  min: 50,
  max: 200,
  step: 1,
  default: 100,
} as const;

export const TEXT_DENSITY_DEFAULT = TEXT_DENSITY.default;
export const TEXT_DENSITY_MIN = TEXT_DENSITY.min;
export const TEXT_DENSITY_MAX = TEXT_DENSITY.max;
export const TEXT_DENSITY_STEP = TEXT_DENSITY.step;
export const FONT_SIZE_MESSAGE_DEFAULT = FONT_SIZE_MESSAGE.default;
export const FONT_SIZE_MESSAGE_MIN = FONT_SIZE_MESSAGE.min;
export const FONT_SIZE_MESSAGE_MAX = FONT_SIZE_MESSAGE.max;
export const FONT_SIZE_MESSAGE_STEP = FONT_SIZE_MESSAGE.step;
export const FONT_SIZE_UI_DEFAULT = FONT_SIZE_UI.default;
export const FONT_SIZE_UI_MIN = FONT_SIZE_UI.min;
export const FONT_SIZE_UI_MAX = FONT_SIZE_UI.max;
export const FONT_SIZE_UI_STEP = FONT_SIZE_UI.step;

export const LANGUAGE_OPTIONS = [
  { id: "en", label: "English" },
  { id: "vi", label: "Tiếng Việt" },
  { id: "ja", label: "日本語" },
  { id: "es", label: "Español" },
  { id: "fr", label: "Français" },
  { id: "zh", label: "简体中文" },
] as const;

export const SEND_MODE_OPTIONS = [
  { id: "enter", label: "Enter to send", blurb: "Enter sends, Shift+Enter inserts a new line" },
  { id: "editor", label: "Editor mode", blurb: "Ctrl/⌘+Enter sends, Enter inserts a new line" },
] as const;

/** Persistence keys shared by pure consumers, boot script, and data layer. */
export const DESIGN_SETTINGS_KEY = "chat.design";
export const DESIGN_SETTINGS_EVENT = "chat:design-change";

export const RADIUS_IDS: readonly RadiusId[] = RADIUS_OPTIONS.map((option) => option.id);
export const DENSITY_IDS: readonly DensityId[] = DENSITY_OPTIONS.map((option) => option.id);
export const MESSAGE_LAYOUT_IDS: readonly MessageLayoutId[] = MESSAGE_LAYOUT_OPTIONS.map(
  (option) => option.id,
);
export const BUBBLE_STYLE_IDS: readonly BubbleStyleId[] = BUBBLE_STYLE_OPTIONS.map(
  (option) => option.id,
);
export const BUBBLE_TARGET_IDS: readonly BubbleTargetId[] = BUBBLE_TARGET_OPTIONS.map(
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
  bubbleStyleMine: "solid",
  bubbleStyleOther: "solid",
  textDensity: TEXT_DENSITY.default,
  fontSizeMessage: FONT_SIZE_MESSAGE.default,
  fontSizeUi: FONT_SIZE_UI.default,
  language: "en",
  sendMode: "enter",
  reduceMotion: false,
  showTimestamps: true,
};

export function isRadiusId(value: unknown): value is RadiusId {
  return typeof value === "string" && (RADIUS_IDS as readonly string[]).includes(value);
}

export function isDensityId(value: unknown): value is DensityId {
  return typeof value === "string" && (DENSITY_IDS as readonly string[]).includes(value);
}

export function isMessageLayoutId(value: unknown): value is MessageLayoutId {
  return typeof value === "string" && (MESSAGE_LAYOUT_IDS as readonly string[]).includes(value);
}

export function isBubbleStyleId(value: unknown): value is BubbleStyleId {
  return typeof value === "string" && (BUBBLE_STYLE_IDS as readonly string[]).includes(value);
}

export function isLanguageId(value: unknown): value is LanguageId {
  return typeof value === "string" && (LANGUAGE_IDS as readonly string[]).includes(value);
}

export function isSendModeId(value: unknown): value is SendModeId {
  return typeof value === "string" && (SEND_MODE_IDS as readonly string[]).includes(value);
}

/** Resolved per-side bubble styles for UI/consumers (independent choices). */
export function resolveBubbleStyles(
  settings: Pick<DesignSettings, "bubbleStyleMine" | "bubbleStyleOther">,
): { mine: BubbleStyleId; other: BubbleStyleId } {
  return { mine: settings.bubbleStyleMine, other: settings.bubbleStyleOther };
}

/** CSS scale factor for fixed-px UI utilities; 1 at the 13.5px default. */
export function uiFontScale(fontSizeUi: number): number {
  return Math.round((fontSizeUi / FONT_SIZE_UI.default) * 1e6) / 1e6;
}

/** CSS scale factor for layout and message rhythm; 1 at the 100% default. */
export function densityScale(textDensity: number): number {
  return Math.round((normalizeTextDensity(textDensity) / TEXT_DENSITY.default) * 1e6) / 1e6;
}

const DENSITY_TEXT: Record<DensityId, number> = {
  compact: 90,
  comfortable: 100,
  roomy: 112,
};

/** Nearest legacy label for a continuous density value. */
export function densityIdFor(textDensity: number): DensityId {
  const value = normalizeTextDensity(textDensity);
  if (value < 95) return "compact";
  if (value > 108) return "roomy";
  return "comfortable";
}

export function normalizeTextDensity(value: unknown): number {
  return normalizeRanged(value, TEXT_DENSITY, DENSITY_TEXT.comfortable);
}

function normalizeRanged(
  value: unknown,
  spec: { min: number; max: number; step: number },
  fallback: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  const clamped = Math.min(spec.max, Math.max(spec.min, value));
  const stepped = Math.round(clamped / spec.step) * spec.step;
  const bounded = Math.min(spec.max, Math.max(spec.min, stepped));
  return Math.round(bounded * 100) / 100;
}

function normalizeFontSize(
  value: unknown,
  spec: { min: number; max: number; step: number; default: number },
): number {
  return normalizeRanged(value, spec, spec.default);
}

export function normalizeDesignSettings(raw: unknown): DesignSettings {
  const value = raw && typeof raw === "object" ? (raw as Partial<Record<keyof DesignSettings, unknown>>) : {};

  const legacyStyle = isBubbleStyleId(value.bubbleStyle) ? value.bubbleStyle : undefined;
  const legacyMine = typeof value.bubbleMine === "boolean" ? value.bubbleMine : undefined;

  // Per-side values win when valid. Otherwise migrate legacy {bubbleStyle, bubbleMine}:
  // other = bubbleStyle; mine = bubbleStyle unless bubbleMine === false or style is "none" → "none".
  let bubbleStyleMine: BubbleStyleId;
  if (isBubbleStyleId(value.bubbleStyleMine)) {
    bubbleStyleMine = value.bubbleStyleMine;
  } else if (legacyStyle !== undefined) {
    bubbleStyleMine =
      legacyStyle === "none" || legacyMine === false ? "none" : legacyStyle;
  } else {
    bubbleStyleMine = legacyMine === false ? "none" : DEFAULT_DESIGN_SETTINGS.bubbleStyleMine;
  }

  let bubbleStyleOther: BubbleStyleId;
  if (isBubbleStyleId(value.bubbleStyleOther)) {
    bubbleStyleOther = value.bubbleStyleOther;
  } else if (legacyStyle !== undefined) {
    bubbleStyleOther = legacyStyle;
  } else {
    bubbleStyleOther = DEFAULT_DESIGN_SETTINGS.bubbleStyleOther;
  }

  // Continuous textDensity wins; otherwise migrate the legacy density preset.
  const legacyDensity = isDensityId(value.density) ? DENSITY_TEXT[value.density] : undefined;
  const textDensity = normalizeTextDensity(
    typeof value.textDensity === "number" ? value.textDensity : legacyDensity,
  );

  return {
    radius: isRadiusId(value.radius) ? value.radius : DEFAULT_DESIGN_SETTINGS.radius,
    density: densityIdFor(textDensity),
    messageLayout: isMessageLayoutId(value.messageLayout)
      ? value.messageLayout
      : DEFAULT_DESIGN_SETTINGS.messageLayout,
    // Legacy mirrors derived from the independent values so old consumers stay valid.
    bubbleStyle: bubbleStyleOther,
    bubbleMine: bubbleStyleMine !== "none",
    bubbleStyleMine,
    bubbleStyleOther,
    textDensity,
    fontSizeMessage: normalizeFontSize(value.fontSizeMessage, FONT_SIZE_MESSAGE),
    fontSizeUi: normalizeFontSize(value.fontSizeUi, FONT_SIZE_UI),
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
