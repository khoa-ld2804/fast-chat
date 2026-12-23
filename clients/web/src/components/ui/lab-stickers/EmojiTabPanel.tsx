/* Emoji tab panel: recent picks, category chips, skin tone selector and emoji grid. */
import { component$, type QRL } from "@qwik.dev/core";
import {
  EMOJI_CATEGORIES,
  SKIN_TONES,
  type EmojiCategoryId,
  type EmojiEntry,
  type SkinToneId,
} from "~/core/markdown";
import { useT } from "~/data/i18n/qwik";
import { cx, focusRing } from "../cx";
import { CATEGORY_KEYS, TONE_KEYS, emojiGlyph } from "./data";

interface EmojiTabPanelProps {
  recent: readonly string[];
  category: EmojiCategoryId;
  tone: SkinToneId;
  categoryEntries: readonly EmojiEntry[];
  onPickSymbol$: QRL<(glyph: string) => void>;
  onSelectCategory$: QRL<(category: EmojiCategoryId) => void>;
  onSelectTone$: QRL<(tone: SkinToneId) => void>;
}

export const EmojiTabPanel = component$<EmojiTabPanelProps>((props) => {
  const t = useT();
  return (
    <>
      <div class="mt-2 flex items-center gap-1.5">
        <span class="shrink-0 text-[10px] font-medium text-[var(--text-tertiary)]">
          {t("stickers.recent")}
        </span>
        <div class="flex min-w-0 gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {props.recent.map((glyph, index) => (
            <button
              key={`${glyph}-${index}`}
              type="button"
              aria-label={`${t("stickers.recent")} ${glyph}`}
              onClick$={() => {
                props.onPickSymbol$(glyph);
              }}
              class={cx(
                "inline-flex size-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[17px] leading-none transition-colors duration-150 hover:bg-[var(--surface-2)] md:size-8",
                focusRing,
              )}
            >
              {glyph}
            </button>
          ))}
        </div>
      </div>

      <div class="mt-2 flex flex-wrap items-center justify-between gap-1.5">
        <div class="flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none] max-sm:basis-full [&::-webkit-scrollbar]:hidden">
          {EMOJI_CATEGORIES.map((item) => {
            const active = props.category === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick$={() => {
                  props.onSelectCategory$(item.id);
                }}
                class={cx(
                  "inline-flex h-9 shrink-0 items-center rounded-full border px-2.5 text-[10px] font-medium transition-colors duration-150 md:h-7 md:px-2",
                  focusRing,
                  active
                    ? "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
                    : "border-transparent text-[var(--text-tertiary)] hover:border-[var(--border-subtle)] hover:text-[var(--text-primary)]",
                )}
              >
                {t(CATEGORY_KEYS[item.id])}
              </button>
            );
          })}
        </div>
        <div
          role="group"
          aria-label={t("stickers.skinTone")}
          class="flex shrink-0 items-center gap-0.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-0)] p-0.5"
        >
          {SKIN_TONES.map((option) => {
            const active = props.tone === option.id;
            const label = t(TONE_KEYS[option.id]);
            return (
              <button
                key={option.id}
                type="button"
                aria-label={`${t("stickers.skinTone")}: ${label}`}
                title={label}
                aria-pressed={active}
                onClick$={() => {
                  props.onSelectTone$(option.id);
                }}
                class={cx(
                  "inline-flex size-9 items-center justify-center rounded-[4px] text-[13px] leading-none transition-colors duration-150 md:size-6",
                  focusRing,
                  active
                    ? "bg-[var(--accent-soft)]"
                    : "hover:bg-[var(--surface-2)]",
                )}
              >
                <span aria-hidden="true">{option.swatch}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div class="mt-2 grid grid-cols-6 gap-0.5 sm:grid-cols-8">
        {props.categoryEntries.map((entry) => {
          const glyph = emojiGlyph(entry, props.tone);
          return (
            <button
              key={entry.shortcodes[0] ?? entry.char}
              type="button"
              aria-label={entry.name}
              title={`:${entry.shortcodes[0] ?? entry.name}:`}
              onClick$={() => {
                props.onPickSymbol$(glyph);
              }}
              class={cx(
                "inline-flex size-9 items-center justify-center rounded-[var(--radius-sm)] text-[19px] leading-none transition-colors duration-150 hover:bg-[var(--surface-2)]",
                focusRing,
              )}
            >
              {glyph}
            </button>
          );
        })}
      </div>
    </>
  );
});
