import { $, component$, useSignal, type JSXChildren } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import {
  DEFAULT_CUSTOM_EMOJIS,
  EMOJI_CATALOG,
  EMOJI_CATEGORIES,
  SKIN_TONES,
  applySkinTone,
  searchCustomEmoji,
  searchEmoji,
  type EmojiCategoryId,
  type EmojiEntry,
  type SkinToneId,
} from "~/core/markdown";
import type { TranslationKey } from "~/core/i18n";
import { useT } from "~/data/i18n/qwik";
import { Button } from "./Button";
import { cx, focusRing } from "./cx";
import { Input } from "./Input";
import { LabSection, Specimen } from "./LabShell";

type PickerTabId = "emoji" | "stickers" | "custom" | "custom_stickers";
type PackScope = "builtin" | "workspace";
type IconName = Parameters<typeof Icon>[0]["name"];

const PICKER_TABS: readonly {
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

const CATEGORY_KEYS: Record<EmojiCategoryId, TranslationKey> = {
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

const TONE_KEYS: Record<SkinToneId, TranslationKey> = {
  default: "stickers.tone.default",
  light: "stickers.tone.light",
  "medium-light": "stickers.tone.mediumLight",
  medium: "stickers.tone.medium",
  "medium-dark": "stickers.tone.mediumDark",
  dark: "stickers.tone.dark",
};

const CUSTOM_TONE: Record<string, string> = {
  accent: "bg-[var(--accent-soft)] text-[var(--accent-text)]",
  success: "bg-[var(--success-soft)] text-[var(--success)]",
  warning: "bg-[var(--warning-soft)] text-[var(--warning)]",
  danger: "bg-[var(--danger-soft)] text-[var(--danger)]",
  neutral: "bg-[var(--surface-2)] text-[var(--text-secondary)]",
};

interface DemoSticker {
  id: string;
  label: string;
  glyph: string;
  keywords: readonly string[];
}

interface DemoPack {
  id: string;
  name: string;
  stickers: readonly DemoSticker[];
}

const DEMO_PACKS: readonly DemoPack[] = [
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

const RECENT_INITIAL = ["😀", "👍", "🎉", "🫡", "🚀"] as const;

interface SearchHit {
  key: string;
  glyph: string;
  label: string;
  kind: "emoji" | "sticker" | "custom";
}

function emojiGlyph(entry: EmojiEntry, tone: SkinToneId): string {
  return applySkinTone(entry.char, tone);
}

export const LabStickers = component$(() => {
  const t = useT();
  const tab = useSignal<PickerTabId>("emoji");
  const query = useSignal("");
  const category = useSignal<EmojiCategoryId>("smileys");
  const tone = useSignal<SkinToneId>("default");
  const picked = useSignal("");
  const recent = useSignal<readonly string[]>([...RECENT_INITIAL]);
  const packScope = useSignal<PackScope>("builtin");
  const draftOpen = useSignal(false);
  const draftName = useSignal("");
  const workspacePack = useSignal<{ name: string } | null>(null);
  const hiddenEmoji = useSignal<Record<string, boolean>>({});

  const pickSymbol = $((glyph: string) => {
    picked.value = glyph;
    recent.value = [
      glyph,
      ...recent.value.filter((item) => item !== glyph),
    ].slice(0, 8);
  });

  const pickSticker = $((label: string, glyph: string) => {
    picked.value = `${glyph} ${label}`;
  });

  const createPack = $(() => {
    const name = draftName.value.trim();
    if (!name) return;
    workspacePack.value = { name };
    draftName.value = "";
    draftOpen.value = false;
  });

  const toggleHidden = $((shortcode: string) => {
    hiddenEmoji.value = {
      ...hiddenEmoji.value,
      [shortcode]: !hiddenEmoji.value[shortcode],
    };
  });

  const searchQuery = query.value.trim();
  const categoryEntries = EMOJI_CATALOG.filter(
    (entry) => entry.category === category.value,
  ).slice(0, 24);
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

  const searchHits: SearchHit[] = searchQuery
    ? [
        ...emojiHits.map((entry) => ({
          key: `e-${entry.shortcodes[0] ?? entry.char}`,
          glyph: emojiGlyph(entry, tone.value),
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

  const managementEmoji = DEFAULT_CUSTOM_EMOJIS.slice(0, 4);
  const addStickerLabel = t("stickers.addSticker");

  const selectTab = $((next: PickerTabId) => {
    tab.value = next;
    query.value = "";
  });

  return (
    <LabSection
      id="stickers"
      index="12"
      title={t("stickers.title")}
      intro="Unicode emoji, stickers, workspace custom emoji and custom sticker packs stay distinct. One picker pattern serves the composer and every reaction control, with search, skin tone, recent picks and honest empty or moderation states."
    >
      <Specimen
        label="picker.sheet"
        caption="Tabs switch the asset type without losing the query field; search spans emoji, stickers, packs and custom emoji. Skin tone applies live to supported Unicode emoji."
      >
        <div class="w-full max-w-[380px] overflow-hidden rounded-[var(--radius-2xl)] border border-[var(--border-strong)] bg-[var(--surface-1)] shadow-[var(--shadow-2)]">
          <div
            role="tablist"
            aria-label={t("stickers.title")}
            class="flex gap-1 overflow-x-auto border-b border-[var(--border-subtle)] px-2 pt-2 [-webkit-overflow-scrolling:touch] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {PICKER_TABS.map((item) => {
              const active = tab.value === item.id && !searchQuery;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick$={() => {
                    selectTab(item.id);
                  }}
                  class={cx(
                    "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-t-[var(--radius-sm)] border-b-2 px-2.5 text-[11.5px] font-semibold whitespace-nowrap transition-colors duration-150",
                    focusRing,
                    active
                      ? "border-[var(--accent)] text-[var(--text-primary)]"
                      : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                  )}
                >
                  <Icon name={item.icon} size={13} />
                  {t(item.labelKey)}
                </button>
              );
            })}
          </div>

          <div class="p-2.5 sm:p-3">
            <div class="relative">
              <Input
                type="search"
                leading={<Icon name="search" size={14} />}
                value={query.value}
                placeholder={t("stickers.searchPlaceholder")}
                aria-label={t("stickers.searchPlaceholder")}
                trailing={<span aria-hidden="true" class="inline-block w-5" />}
                onValue$={(value) => {
                  query.value = value;
                }}
              />
              {query.value ? (
                <button
                  type="button"
                  aria-label={t("common.close")}
                  onClick$={() => {
                    query.value = "";
                  }}
                  class={cx(
                    "absolute inset-y-0 right-0 inline-flex w-9 items-center justify-center rounded-r-[var(--radius-md)] text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
                    focusRing,
                  )}
                >
                  <Icon name="x" size={13} />
                </button>
              ) : null}
            </div>

            {searchQuery ? (
              <div class="mt-2.5">
                <p class="text-[10.5px] font-semibold text-[var(--text-tertiary)]">
                  {t("common.search")} · “{searchQuery}”
                </p>
                {searchHits.length > 0 ? (
                  <div class="mt-1.5 grid grid-cols-2 gap-1.5">
                    {searchHits.map((hit) => (
                      <button
                        key={hit.key}
                        type="button"
                        onClick$={() => {
                          picked.value = `${hit.glyph} ${hit.label}`;
                        }}
                        class={cx(
                          "flex min-h-10 min-w-0 items-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-2 py-1.5 text-left transition-colors duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--surface-2)]",
                          focusRing,
                        )}
                      >
                        <span
                          aria-hidden="true"
                          class="shrink-0 text-[18px] leading-none"
                        >
                          {hit.glyph}
                        </span>
                        <span class="min-w-0">
                          <span class="block truncate text-[11px] font-medium text-[var(--text-primary)]">
                            {hit.label}
                          </span>
                          <span class="block text-[9.5px] text-[var(--text-tertiary)]">
                            {hit.kind === "emoji"
                              ? t("stickers.tabEmoji")
                              : hit.kind === "sticker"
                                ? t("stickers.tabStickers")
                                : t("stickers.tabCustomEmoji")}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <EmptyPickerNote
                    message={t("stickers.noResults", { query: searchQuery })}
                  />
                )}
              </div>
            ) : tab.value === "emoji" ? (
              <>
                <div class="mt-2 flex items-center gap-1.5">
                  <span class="shrink-0 text-[10px] font-medium text-[var(--text-tertiary)]">
                    {t("stickers.recent")}
                  </span>
                  <div class="flex min-w-0 gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    {recent.value.map((glyph, index) => (
                      <button
                        key={`${glyph}-${index}`}
                        type="button"
                        aria-label={`${t("stickers.recent")} ${glyph}`}
                        onClick$={() => {
                          pickSymbol(glyph);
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
                      const active = category.value === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          aria-pressed={active}
                          onClick$={() => {
                            category.value = item.id;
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
                      const active = tone.value === option.id;
                      const label = t(TONE_KEYS[option.id]);
                      return (
                        <button
                          key={option.id}
                          type="button"
                          aria-label={`${t("stickers.skinTone")}: ${label}`}
                          title={label}
                          aria-pressed={active}
                          onClick$={() => {
                            tone.value = option.id;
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
                  {categoryEntries.map((entry) => {
                    const glyph = emojiGlyph(entry, tone.value);
                    return (
                      <button
                        key={entry.shortcodes[0] ?? entry.char}
                        type="button"
                        aria-label={entry.name}
                        title={`:${entry.shortcodes[0] ?? entry.name}:`}
                        onClick$={() => {
                          pickSymbol(glyph);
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
            ) : tab.value === "stickers" ? (
              <div class="mt-2.5">
                <div
                  role="group"
                  aria-label={t("stickers.packs")}
                  class="inline-flex rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-0)] p-0.5"
                >
                  {(["builtin", "workspace"] as const).map((scope) => {
                    const active = packScope.value === scope;
                    return (
                      <button
                        key={scope}
                        type="button"
                        aria-pressed={active}
                        onClick$={() => {
                          packScope.value = scope;
                        }}
                        class={cx(
                          "inline-flex h-9 items-center rounded-[4px] px-2.5 text-[11px] font-medium transition-colors duration-150 md:h-7",
                          focusRing,
                          active
                            ? "bg-[var(--accent)] text-[var(--text-on-accent)]"
                            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                        )}
                      >
                        {scope === "builtin"
                          ? t("stickers.builtIn")
                          : t("stickers.workspace")}
                      </button>
                    );
                  })}
                </div>

                {packScope.value === "builtin" ? (
                  <div class="mt-2 flex flex-col gap-2.5">
                    {DEMO_PACKS.map((pack) => (
                      <section
                        key={pack.id}
                        aria-label={pack.name}
                        class="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-0)] p-2"
                      >
                        <h4 class="px-1 text-[11px] font-semibold text-[var(--text-secondary)]">
                          {pack.name}
                        </h4>
                        <div class="mt-1.5 grid grid-cols-3 gap-1.5">
                          {pack.stickers.map((sticker) => (
                            <button
                              key={sticker.id}
                              type="button"
                              aria-label={t("stickers.altText", {
                                label: sticker.label,
                              })}
                              title={sticker.label}
                              onClick$={() => {
                                pickSticker(sticker.label, sticker.glyph);
                              }}
                              class={cx(
                                "flex min-h-[62px] min-w-0 flex-col items-center justify-center gap-1 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-1)] px-1.5 py-2 transition-colors duration-150 hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)]",
                                focusRing,
                              )}
                            >
                              <span
                                aria-hidden="true"
                                class="text-[24px] leading-none"
                              >
                                {sticker.glyph}
                              </span>
                              <span class="max-w-full truncate text-[10px] font-medium text-[var(--text-secondary)]">
                                {sticker.label}
                              </span>
                            </button>
                          ))}
                        </div>
                      </section>
                    ))}
                  </div>
                ) : workspacePack.value ? (
                  <section
                    aria-label={workspacePack.value.name}
                    class="mt-2 rounded-[var(--radius-lg)] border border-[var(--accent-border)] bg-[var(--surface-0)] p-2.5"
                  >
                    <div class="flex items-center justify-between gap-2">
                      <h4 class="min-w-0 truncate text-[11.5px] font-semibold text-[var(--text-primary)]">
                        {workspacePack.value.name}
                      </h4>
                      <span class="shrink-0 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-2)] px-2 py-0.5 text-[9px] font-medium text-[var(--text-tertiary)]">
                        {t("stickers.today")}
                      </span>
                    </div>
                    <div class="mt-2 grid grid-cols-3 gap-1.5">
                      {[0, 1, 2].map((slot) => (
                        <button
                          key={slot}
                          type="button"
                          aria-label={t("stickers.addSticker")}
                          onClick$={() => {
                            picked.value = addStickerLabel;
                          }}
                          class={cx(
                            "flex min-h-[62px] flex-col items-center justify-center gap-1 rounded-[var(--radius-md)] border border-dashed border-[var(--border-strong)] bg-[var(--surface-1)] text-[var(--text-tertiary)] transition-colors duration-150 hover:border-[var(--accent-border)] hover:text-[var(--accent-text)]",
                            focusRing,
                          )}
                        >
                          <Icon name="plus" size={16} />
                          <span class="text-[9.5px] font-medium">
                            {t("stickers.addSticker")}
                          </span>
                        </button>
                      ))}
                    </div>
                    <p class="mt-2 text-[10px] leading-snug text-[var(--text-tertiary)]">
                      {t("stickers.gifToSticker")}
                    </p>
                  </section>
                ) : draftOpen.value ? (
                  <div class="mt-2 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-0)] p-2.5">
                    <label class="block text-[10.5px] font-semibold text-[var(--text-secondary)]">
                      {t("stickers.packName")}
                      <Input
                        value={draftName.value}
                        placeholder={t("stickers.packName")}
                        onValue$={(value) => {
                          draftName.value = value;
                        }}
                      />
                    </label>
                    <div class="mt-2 flex flex-wrap gap-1.5">
                      <Button
                        size="sm"
                        disabled={!draftName.value.trim()}
                        onClick$={createPack}
                      >
                        <Icon name="plus" size={14} />
                        {t("stickers.createPack")}
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick$={() => {
                          draftOpen.value = false;
                        }}
                      >
                        {t("common.cancel")}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <EmptyPickerNote
                    icon="sparkles"
                    title={t("stickers.noCustomStickers")}
                    message={t("stickers.noCustomStickersBody")}
                    action={
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick$={() => {
                          draftOpen.value = true;
                        }}
                      >
                        <Icon name="plus" size={14} />
                        {t("stickers.createPack")}
                      </Button>
                    }
                  />
                )}
              </div>
            ) : tab.value === "custom" ? (
              <div class="mt-2.5">
                <div class="grid grid-cols-4 gap-1.5">
                  {DEFAULT_CUSTOM_EMOJIS.map((def) => (
                    <button
                      key={def.shortcode}
                      type="button"
                      aria-label={`:${def.shortcode}: ${def.name ?? ""}`}
                      title={`:${def.shortcode}:`}
                      onClick$={() => {
                        picked.value = `:${def.shortcode}:`;
                      }}
                      class={cx(
                        "flex min-h-[58px] min-w-0 flex-col items-center justify-center gap-1 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-1 py-1.5 transition-colors duration-150 hover:border-[var(--accent-border)]",
                        focusRing,
                      )}
                    >
                      <span
                        aria-hidden="true"
                        class={cx(
                          "inline-flex size-8 items-center justify-center rounded-[8px] text-[19px] leading-none",
                          CUSTOM_TONE[def.tone ?? "neutral"] ??
                            CUSTOM_TONE.neutral,
                        )}
                      >
                        {def.glyph ?? "?"}
                      </span>
                      <span class="max-w-full truncate font-mono text-[9px] text-[var(--text-tertiary)]">
                        :{def.shortcode}:
                      </span>
                    </button>
                  ))}
                </div>
                <p class="mt-2 flex items-start gap-1.5 text-[10px] leading-snug text-[var(--text-tertiary)]">
                  <span aria-hidden="true" class="mt-px shrink-0">
                    <Icon name="lock" size={11} />
                  </span>
                  {t("stickers.permissionNote")}
                </p>
              </div>
            ) : (
              <EmptyPickerNote
                icon="sparkles"
                title={t("stickers.noCustomStickers")}
                message={t("stickers.noCustomStickersBody")}
                action={
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick$={() => {
                      selectTab("stickers");
                      packScope.value = "workspace";
                    }}
                  >
                    <Icon name="plus" size={14} />
                    {t("stickers.createPack")}
                  </Button>
                }
              />
            )}
          </div>

          <div class="flex min-h-11 items-center gap-2 border-t border-[var(--border-subtle)] bg-[var(--surface-0)] px-3 py-2">
            <span
              aria-hidden="true"
              class="shrink-0 text-[var(--text-tertiary)]"
            >
              <Icon name="smile" size={14} />
            </span>
            <p
              class="min-w-0 flex-1 truncate text-[11px] text-[var(--text-secondary)]"
              aria-live="polite"
            >
              {picked.value
                ? t("stickers.selected", { value: picked.value })
                : t("stickers.pickHint")}
            </p>
            {picked.value ? (
              <button
                type="button"
                onClick$={() => {
                  picked.value = "";
                }}
                class={cx(
                  "inline-flex h-9 shrink-0 items-center rounded-full px-2.5 text-[10.5px] font-medium text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
                  focusRing,
                )}
              >
                {t("common.dismiss")}
              </button>
            ) : null}
          </div>
        </div>
      </Specimen>

      <Specimen
        label="stickers.moderation"
        caption="Custom emoji rows expose shortcode, name and hide/restore state for workspace admins. A new pack starts with dashed empty sticker slots."
      >
        <div class="grid gap-3 lg:grid-cols-2">
          <div class="min-w-0 rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--surface-0)] p-3 sm:p-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h3 class="text-[12.5px] font-semibold text-[var(--text-primary)]">
                {t("stickers.tabCustomEmoji")}
              </h3>
              <span class="inline-flex items-center gap-1 text-[10px] text-[var(--text-tertiary)]">
                <Icon name="lock" size={11} />
                {t("stickers.permissionNote")}
              </span>
            </div>
            <ul class="mt-2.5 flex flex-col divide-y divide-[var(--border-subtle)]">
              {managementEmoji.map((def) => {
                const hidden = hiddenEmoji.value[def.shortcode] === true;
                return (
                  <li
                    key={def.shortcode}
                    class="flex flex-wrap items-center gap-2.5 py-2 first:pt-0 last:pb-0"
                  >
                    <span
                      aria-hidden="true"
                      class={cx(
                        "inline-flex size-8 shrink-0 items-center justify-center rounded-[8px] text-[18px] leading-none transition-opacity duration-150",
                        CUSTOM_TONE[def.tone ?? "neutral"] ??
                          CUSTOM_TONE.neutral,
                        hidden && "opacity-35",
                      )}
                    >
                      {def.glyph ?? "?"}
                    </span>
                    <div class="min-w-0 flex-1 basis-[120px]">
                      <p class="truncate text-[11.5px] font-semibold text-[var(--text-primary)]">
                        {def.name ?? def.shortcode}{" "}
                        <span class="font-mono text-[10px] font-normal text-[var(--text-tertiary)]">
                          :{def.shortcode}:
                        </span>
                      </p>
                      <p class="truncate text-[10px] text-[var(--text-tertiary)]">
                        {(def.keywords ?? []).join(" · ")}
                      </p>
                    </div>
                    {hidden ? (
                      <span class="rounded-full border border-[var(--border-subtle)] bg-[var(--surface-2)] px-2 py-0.5 text-[9.5px] font-medium text-[var(--text-tertiary)]">
                        {t("stickers.hidden")}
                      </span>
                    ) : null}
                    <button
                      type="button"
                      aria-pressed={!hidden}
                      aria-label={t(
                        hidden ? "stickers.restore" : "stickers.hide",
                      )}
                      onClick$={() => {
                        toggleHidden(def.shortcode);
                      }}
                      class={cx(
                        "inline-flex h-9 shrink-0 items-center rounded-full border px-2.5 text-[10.5px] font-medium transition-colors duration-150 md:h-8",
                        focusRing,
                        hidden
                          ? "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
                          : "border-[var(--border-subtle)] bg-[var(--surface-1)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]",
                      )}
                    >
                      {t(hidden ? "stickers.restore" : "stickers.hide")}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          <div class="min-w-0 rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--surface-0)] p-3 sm:p-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h3 class="text-[12.5px] font-semibold text-[var(--text-primary)]">
                {workspacePack.value?.name ?? t("stickers.packs")}
              </h3>
              <span class="rounded-full border border-[var(--border-subtle)] bg-[var(--surface-2)] px-2 py-0.5 text-[9.5px] font-medium text-[var(--text-tertiary)]">
                {t("stickers.workspace")}
              </span>
            </div>
            <div class="mt-2.5 grid grid-cols-3 gap-2">
              {[0, 1, 2].map((slot) => (
                <div
                  key={slot}
                  class="flex min-h-[76px] flex-col items-center justify-center gap-1.5 rounded-[var(--radius-md)] border border-dashed border-[var(--border-strong)] bg-[var(--surface-1)] text-center text-[var(--text-tertiary)]"
                >
                  <Icon name="plus" size={16} />
                  <span class="px-1 text-[9.5px] leading-tight font-medium">
                    {t("stickers.addSticker")}
                  </span>
                </div>
              ))}
            </div>
            <p class="mt-2.5 text-[10.5px] leading-relaxed text-[var(--text-tertiary)]">
              {t("stickers.gifToSticker")}
            </p>
            <p class="mt-1 text-[10.5px] leading-relaxed text-[var(--text-tertiary)]">
              {t("stickers.noCustomStickersBody")}
            </p>
          </div>
        </div>
      </Specimen>
    </LabSection>
  );
});

interface EmptyPickerNoteProps {
  message: string;
  title?: string;
  icon?: IconName;
  action?: JSXChildren;
}

const EmptyPickerNote = component$<EmptyPickerNoteProps>((props) => (
  <div class="mt-2 flex min-h-[150px] flex-col items-center justify-center gap-2 rounded-[var(--radius-lg)] border border-dashed border-[var(--border-subtle)] bg-[var(--surface-0)] p-4 text-center">
    <span
      aria-hidden="true"
      class="inline-flex size-9 items-center justify-center rounded-full bg-[var(--surface-2)] text-[var(--text-tertiary)]"
    >
      <Icon name={props.icon ?? "search"} size={16} />
    </span>
    {props.title ? (
      <p class="text-[12px] font-semibold text-[var(--text-primary)]">
        {props.title}
      </p>
    ) : null}
    <p class="max-w-[240px] text-[11px] leading-snug text-[var(--text-tertiary)]">
      {props.message}
    </p>
    {props.action}
  </div>
));
