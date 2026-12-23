/* Search-hit aggregation across emoji, built-in sticker packs and custom emoji. */
import {
  searchCustomEmoji,
  searchEmoji,
  type SkinToneId,
} from "~/core/markdown";
import { DEMO_PACKS, emojiGlyph } from "./data";
import type { SearchHit } from "./types";

export function buildSearchHits(
  searchQuery: string,
  tone: SkinToneId,
): SearchHit[] {
  const emojiHits = searchQuery ? searchEmoji(searchQuery, 16) : [];
  const customEmoji = searchCustomEmoji(searchQuery);
  const stickerHits = searchQuery
    ? DEMO_PACKS.flatMap((pack) =>
        pack.stickers
          .filter((sticker) =>
            `${sticker.label} ${sticker.keywords.join(" ")}`
              .toLowerCase()
              .includes(searchQuery.toLowerCase()),
          )
          .map((sticker) => ({ ...sticker, pack: pack.name })),
      )
    : [];

  return searchQuery
    ? [
        ...emojiHits.map((entry) => ({
          key: `e-${entry.shortcodes[0] ?? entry.char}`,
          glyph: emojiGlyph(entry, tone),
          label: entry.name,
          kind: "emoji" as const,
        })),
        ...stickerHits.map((sticker) => ({
          key: `s-${sticker.id}`,
          glyph: sticker.glyph,
          label: `${sticker.label} · ${sticker.pack}`,
          kind: "sticker" as const,
        })),
        ...customEmoji.map((def) => ({
          key: `c-${def.shortcode}`,
          glyph: def.glyph ?? "?",
          label: def.name ?? `:${def.shortcode}:`,
          kind: "custom" as const,
        })),
      ]
    : [];
}
