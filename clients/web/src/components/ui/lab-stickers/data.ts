/* Static picker tab metadata, translation maps, demo sticker packs and emoji glyph helpers. */
import {
  applySkinTone,
  type EmojiCategoryId,
  type EmojiEntry,
  type SkinToneId,
} from "~/core/markdown";
import type { TranslationKey } from "~/core/i18n";
import type { DemoPack, IconName, PickerTabId } from "./types";

export const PICKER_TABS: readonly {
  id: PickerTabId;
  labelKey: TranslationKey;
  icon: IconName;
}[] = [
  { id: "emoji", labelKey: "stickers.tabEmoji", icon: "smile" },
  { id: "stickers", labelKey: "stickers.tabStickers", icon: "sparkles" },
  { id: "custom", labelKey: "stickers.tabCustomEmoji", icon: "image" },
  {
    id: "custom_stickers",
    labelKey: "stickers.tabCustomStickers",
    icon: "sparkles",
  },
];

export const CATEGORY_KEYS: Record<EmojiCategoryId, TranslationKey> = {
  smileys: "stickers.category.smileys",
  people: "stickers.category.people",
  nature: "stickers.category.nature",
  food: "stickers.category.food",
  activity: "stickers.category.activity",
  travel: "stickers.category.travel",
  objects: "stickers.category.objects",
  symbols: "stickers.category.symbols",
  flags: "stickers.category.flags",
};

export const TONE_KEYS: Record<SkinToneId, TranslationKey> = {
  default: "stickers.tone.default",
  light: "stickers.tone.light",
  "medium-light": "stickers.tone.mediumLight",
  medium: "stickers.tone.medium",
  "medium-dark": "stickers.tone.mediumDark",
  dark: "stickers.tone.dark",
};

export const CUSTOM_TONE: Record<string, string> = {
  accent: "bg-[var(--accent-soft)] text-[var(--accent-text)]",
  success: "bg-[var(--success-soft)] text-[var(--success)]",
  warning: "bg-[var(--warning-soft)] text-[var(--warning)]",
  danger: "bg-[var(--danger-soft)] text-[var(--danger)]",
  neutral: "bg-[var(--surface-2)] text-[var(--text-secondary)]",
};

export const DEMO_PACKS: readonly DemoPack[] = [
  {
    id: "fast-chat",
    name: "Fast Chat",
    stickers: [
      {
        id: "ship-it",
        label: "Ship it",
        glyph: "🚢",
        keywords: ["deploy", "launch"],
      },
      { id: "nice", label: "Nice", glyph: "👌", keywords: ["ok", "good"] },
      { id: "on-it", label: "On it", glyph: "🫡", keywords: ["yes", "roger"] },
      {
        id: "big-brain",
        label: "Big brain",
        glyph: "🧠",
        keywords: ["smart", "think"],
      },
      {
        id: "coffee",
        label: "Coffee",
        glyph: "☕",
        keywords: ["break", "morning"],
      },
      {
        id: "party",
        label: "Party",
        glyph: "🎉",
        keywords: ["celebrate", "ship"],
      },
    ],
  },
  {
    id: "design-review",
    name: "Design review",
    stickers: [
      {
        id: "approved",
        label: "Approved",
        glyph: "✅",
        keywords: ["done", "yes"],
      },
      {
        id: "sparkle",
        label: "Sparkle",
        glyph: "✨",
        keywords: ["polish", "new"],
      },
      { id: "eyes", label: "Eyes", glyph: "👀", keywords: ["look", "review"] },
      { id: "pin", label: "Pin", glyph: "📌", keywords: ["keep", "pinned"] },
      { id: "memo", label: "Memo", glyph: "📝", keywords: ["note", "draft"] },
      {
        id: "rocket",
        label: "Rocket",
        glyph: "🚀",
        keywords: ["launch", "fast"],
      },
    ],
  },
];

export const RECENT_INITIAL = ["😀", "👍", "🎉", "🫡", "🚀"] as const;

export function emojiGlyph(entry: EmojiEntry, tone: SkinToneId): string {
  return applySkinTone(entry.char, tone);
}
