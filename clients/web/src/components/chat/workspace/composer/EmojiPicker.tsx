import {
  $,
  component$,
  useComputed$,
  useSignal,
  type QRL,
} from "@qwik.dev/core";
import { Icon, type IconName } from "~/components/Icon";
import { cx, focusRing } from "~/components/ui/cx";
import {
  EMOJI_CATEGORIES,
  SKIN_TONES,
  applySkinTone,
  searchCustomEmoji,
  searchEmoji,
  type CustomEmojiDef,
  type EmojiCategoryId,
  type EmojiEntry,
  type SkinToneId,
} from "~/core/markdown";

export type PickerTab = "emoji" | "stickers" | "custom" | "custom_stickers";

export interface StickerDef {
  id: string;
  label: string;
  glyph: string;
  keywords: string[];
}

export interface StickerPack {
  id: string;
  name: string;
  stickers: StickerDef[];
}

/** Built-in demo sticker packs (custom packs come from the workspace API later). */
export const STICKER_PACKS: readonly StickerPack[] = [
  {
    id: "fast-chat",
    name: "Fast Chat",
    stickers: [
      { id: "ship-it", label: "Ship it", glyph: "🚢", keywords: ["deploy", "launch"] },
      { id: "nice", label: "Nice", glyph: "👌", keywords: ["ok", "good"] },
      { id: "on-it", label: "On it", glyph: "🫡", keywords: ["yes", "roger"] },
      { id: "brain", label: "Big brain", glyph: "🧠", keywords: ["smart"] },
      { id: "coffee", label: "Coffee break", glyph: "☕", keywords: ["break", "fuel"] },
      { id: "sparkle", label: "Sparkle", glyph: "✨", keywords: ["shine", "clean"] },
    ],
  },
  {
    id: "design",
    name: "Design",
    stickers: [
      { id: "palette", label: "Palette", glyph: "🎨", keywords: ["tokens", "color"] },
      { id: "target", label: "Bullseye", glyph: "🎯", keywords: ["goal", "pixel"] },
      { id: "rocket", label: "Launch", glyph: "🚀", keywords: ["ship"] },
      { id: "fire", label: "Fire", glyph: "🔥", keywords: ["hot", "lit"] },
      { id: "trophy", label: "Trophy", glyph: "🏆", keywords: ["win", "award"] },
      { id: "eyes", label: "Watching", glyph: "👀", keywords: ["review"] },
    ],
  },
];

export const RECENT_EMOJI = ["👍", "🎉", "❤️", "😂", "🔥", "👀", "✅", "🙌"] as const;

const TABS: ReadonlyArray<{ id: PickerTab; label: string; short: string; icon: IconName }> = [
  { id: "emoji", label: "Emoji", short: "Emoji", icon: "smile" },
  { id: "stickers", label: "Stickers", short: "Stickers", icon: "sparkles" },
  { id: "custom", label: "Custom emoji", short: "Custom", icon: "image" },
  { id: "custom_stickers", label: "Custom stickers", short: "My stickers", icon: "file-text" },
];

export interface EmojiPickerProps {
  /** Receives emoji characters (tone applied) or `:shortcode:` for custom emoji. */
  onPick$: QRL<(insert: string) => void>;
  /** Optional sticker send callback; falls back to inserting the sticker glyph. */
  onPickSticker$?: QRL<(sticker: StickerDef) => void>;
  customEmojis?: readonly CustomEmojiDef[];
  /** Popover placement classes. */
  class?: string;
  /** Narrower layout for the reaction picker. */
  compact?: boolean;
  autoFocus?: boolean;
  onClose$?: QRL<() => void>;
  initialTab?: PickerTab;
}

interface PickerItem {
  key: string;
  label: string;
  kind: "emoji" | "custom" | "sticker";
  insert: string;
  /** Emoji entry for tone-capable rendering. */
  entry?: EmojiEntry;
  custom?: CustomEmojiDef;
  sticker?: StickerDef;
}

const tabButton = (active: boolean) =>
  cx(
    "inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-[7px] px-2.5 text-[11.5px] font-medium transition-colors duration-150",
    focusRing,
    active
      ? "bg-[var(--accent-soft)] text-[var(--accent-text)] shadow-[inset_0_0_0_1px_var(--accent-border)]"
      : "text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
  );

export const EmojiPicker = component$<EmojiPickerProps>((props) => {
  const tab = useSignal<PickerTab>(props.initialTab ?? "emoji");
  const query = useSignal("");
  const category = useSignal<EmojiCategoryId>("smileys");
  const tone = useSignal<SkinToneId>("default");
  const toneOpen = useSignal(false);
  const recent = useSignal<string[]>([...RECENT_EMOJI]);
  const active = useSignal(0);

  const emojis = useComputed$(() => searchEmoji(query.value, 120));
  const custom = useComputed$(() => searchCustomEmoji(query.value, props.customEmojis ?? []));
  const stickers = useComputed$(() => {
    const q = query.value.trim().toLowerCase();
    const all = STICKER_PACKS.flatMap((pack) => pack.stickers);
    if (!q) return all;
    return all.filter((s) => `${s.label} ${s.keywords.join(" ")}`.toLowerCase().includes(q));
  });

  const searching = useComputed$(() => query.value.trim().length > 0);
  const categoryEmojis = useComputed$(() =>
    emojis.value.filter((entry) => entry.category === category.value),
  );
  const customAll = useComputed$(() => searchCustomEmoji("", props.customEmojis ?? []));

  const flatItems = useComputed$<PickerItem[]>(() => {
    const q = query.value.trim();
    const items: PickerItem[] = [];
    const styled = (entry: EmojiEntry) =>
      entry.tone ? applySkinTone(entry.char, tone.value) : entry.char;
    const pushEmoji = (entry: EmojiEntry) => {
      items.push({
        key: `e-${entry.shortcodes[0]}`,
        label: entry.name,
        kind: "emoji",
        insert: styled(entry),
        entry,
      });
    };
    if (q) {
      for (const entry of emojis.value.slice(0, 48)) pushEmoji(entry);
      for (const def of custom.value) {
        items.push({
          key: `c-${def.shortcode}`,
          label: def.name,
          kind: "custom",
          insert: `:${def.shortcode}:`,
          custom: def,
        });
      }
      for (const sticker of stickers.value.slice(0, 24)) {
        items.push({
          key: `s-${sticker.id}`,
          label: sticker.label,
          kind: "sticker",
          insert: sticker.glyph,
          sticker,
        });
      }
      return items;
    }
    if (tab.value === "emoji") {
      for (const entry of categoryEmojis.value) pushEmoji(entry);
    } else if (tab.value === "custom") {
      for (const def of customAll.value) {
        items.push({
          key: `c-${def.shortcode}`,
          label: def.name,
          kind: "custom",
          insert: `:${def.shortcode}:`,
          custom: def,
        });
      }
    } else if (tab.value === "stickers") {
      for (const sticker of stickers.value) {
        items.push({
          key: `s-${sticker.id}`,
          label: sticker.label,
          kind: "sticker",
          insert: sticker.glyph,
          sticker,
        });
      }
    }
    return items;
  });

  const activeIndex = useComputed$(() => {
    const len = flatItems.value.length;
    return len === 0 ? -1 : Math.min(active.value, len - 1);
  });

  const pickItem = $((item: PickerItem) => {
    if (item.kind === "sticker" && item.sticker && props.onPickSticker$) {
      props.onPickSticker$(item.sticker);
      return;
    }
    props.onPick$(item.insert);
    if (item.kind === "emoji" && !recent.value.includes(item.insert)) {
      recent.value = [item.insert, ...recent.value].slice(0, 16);
    }
  });

  const selectTab = $((next: PickerTab) => {
    tab.value = next;
    active.value = 0;
  });

  const onSearchKeyDown = $((e: KeyboardEvent) => {
    const items = flatItems.value;
    if (e.key === "Escape") {
      if (props.onClose$) {
        e.preventDefault();
        e.stopPropagation();
        props.onClose$();
      }
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowRight") {
      if (items.length === 0) return;
      e.preventDefault();
      active.value = (activeIndex.value + 1) % items.length;
    } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
      if (items.length === 0) return;
      e.preventDefault();
      active.value = (activeIndex.value - 1 + items.length) % items.length;
    } else if (e.key === "Enter") {
      const item = items[activeIndex.value];
      if (item) {
        e.preventDefault();
        pickItem(item);
      }
    }
  });

  const activeTone = useComputed$(() => SKIN_TONES.find((t) => t.id === tone.value) ?? SKIN_TONES[0]!);
  const showTone = useComputed$(
    () => tab.value === "emoji" || (tab.value !== "stickers" && tab.value !== "custom_stickers"),
  );

  const renderEmojiButton = (item: PickerItem, index: number, extraClass?: string) => {
    const isActive = searching.value ? activeIndex.value === index : false;
    if (item.kind === "custom" && item.custom) {
      const def = item.custom;
      return (
        <button
          key={item.key}
          type="button"
          title={`:${def.shortcode}: — ${def.name}`}
          aria-label={`Insert :${def.shortcode}: ${def.name}`}
          onClick$={() => pickItem(item)}
          class={cx(
            "inline-flex h-10 items-center justify-center gap-1 rounded-[7px] px-1 text-[11px] font-medium text-[var(--text-primary)] transition-colors duration-150 hover:bg-[var(--surface-2)]",
            focusRing,
            isActive && "bg-[var(--accent-soft)] ring-1 ring-[var(--accent-border)]",
            extraClass,
          )}
        >
          <span class="text-[16px] leading-none" aria-hidden="true">{def.glyph ?? "◆"}</span>
          <span class="max-w-[54px] truncate">:{def.shortcode}:</span>
        </button>
      );
    }
    if (item.kind === "sticker" && item.sticker) {
      return (
        <button
          key={item.key}
          type="button"
          title={item.sticker.label}
          aria-label={`Send sticker ${item.sticker.label}`}
          onClick$={() => pickItem(item)}
          class={cx(
            "flex flex-col items-center justify-center gap-1 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-2)] px-1.5 py-2 text-[10px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]",
            focusRing,
            isActive && "border-[var(--accent)] ring-2 ring-[var(--accent-border)]",
            extraClass,
          )}
        >
          <span class="text-[26px] leading-none" aria-hidden="true">{item.sticker.glyph}</span>
          <span class="max-w-full truncate">{item.sticker.label}</span>
        </button>
      );
    }
    return (
      <button
        key={item.key}
        type="button"
        title={item.label}
        aria-label={`Insert ${item.label}`}
        onClick$={() => pickItem(item)}
        class={cx(
          "inline-flex size-8 items-center justify-center rounded-[7px] text-[19px] leading-none transition-colors duration-150 hover:bg-[var(--surface-2)]",
          focusRing,
          isActive && "bg-[var(--accent-soft)] ring-1 ring-[var(--accent-border)]",
          extraClass,
        )}
      >
        {item.insert}
      </button>
    );
  };

  const recentItems: PickerItem[] = recent.value.map((char) => ({
    key: `r-${char}`,
    label: `Recent ${char}`,
    kind: "emoji",
    insert: char,
  }));

  const dialogClass = cx(
    "pointer-events-auto flex flex-col overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface-1)] shadow-[var(--shadow-2)]",
    props.compact ? "w-[300px] max-w-[calc(100vw-1rem)]" : "w-[318px] max-w-[calc(100vw-1rem)]",
    props.class,
  );

  const panelBody = (
    <>
      <div class="flex items-center gap-2 px-2 pt-2">
        <div class="flex min-w-0 flex-1 items-center gap-1.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-2 focus-within:border-[var(--accent)]">
          <Icon name="search" size={13} class="shrink-0 text-[var(--text-tertiary)]" />
          <input
            type="text"
            value={query.value}
            aria-label="Search emoji"
            placeholder="Search emoji…"
            autoComplete="off"
            spellcheck={false}
            autoFocus={props.autoFocus}
            onInput$={(_, el) => {
              query.value = el.value;
              active.value = 0;
            }}
            onKeyDown$={(e) => onSearchKeyDown(e)}
            class="h-8 min-w-0 flex-1 bg-transparent text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none"
          />
          {query.value && (
            <button
              type="button"
              aria-label="Clear emoji search"
              title="Clear search"
              onClick$={() => {
                query.value = "";
                active.value = 0;
              }}
              class={cx("inline-flex size-5 items-center justify-center rounded-full text-[var(--text-tertiary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]", focusRing)}
            >
              <Icon name="x" size={11} />
            </button>
          )}
        </div>
        {showTone.value && (
          <button
            type="button"
            title={`Skin tone: ${activeTone.value.label}`}
            aria-label={`Skin tone: ${activeTone.value.label}`}
            aria-expanded={toneOpen.value}
            aria-pressed={toneOpen.value}
            onClick$={() => {
              toneOpen.value = !toneOpen.value;
            }}
            class={cx(
              "inline-flex size-8 shrink-0 items-center justify-center rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-0)] text-[15px] transition-colors duration-150 hover:border-[var(--border-strong)]",
              focusRing,
              toneOpen.value && "border-[var(--accent)] bg-[var(--accent-soft)]",
            )}
          >
            <span aria-hidden="true">{activeTone.value.swatch}</span>
          </button>
        )}
      </div>

      {toneOpen.value && showTone.value && (
        <div
          role="group"
          aria-label="Skin tone"
          class="mx-2 mt-2 flex items-center justify-between gap-1 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-0)] p-1"
        >
          {SKIN_TONES.map((t) => (
            <button
              key={t.id}
              type="button"
              title={t.label}
              aria-label={`Skin tone: ${t.label}`}
              aria-pressed={tone.value === t.id}
              onClick$={() => {
                tone.value = t.id;
                toneOpen.value = false;
              }}
              class={cx(
                "inline-flex size-7 items-center justify-center rounded-[6px] text-[16px] leading-none transition-colors duration-150 hover:bg-[var(--surface-2)]",
                focusRing,
                tone.value === t.id && "bg-[var(--accent-soft)] ring-1 ring-[var(--accent-border)]",
              )}
            >
              <span aria-hidden="true">{t.swatch}</span>
            </button>
          ))}
        </div>
      )}

      <div
        role="tablist"
        aria-label="Emoji and sticker tabs"
        class="mt-2 flex items-center gap-0.5 overflow-x-auto border-b border-[var(--border-subtle)] px-2 pb-1.5"
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab.value === t.id && !searching.value}
            title={t.label}
            onClick$={() => selectTab(t.id)}
            class={tabButton(tab.value === t.id && !searching.value)}
          >
            <Icon name={t.icon} size={12} />
            <span>{t.short}</span>
          </button>
        ))}
      </div>

      <div class="flex min-h-0 flex-1 flex-col">
        {searching.value ? (
          <div class="ui-pop-in max-h-[236px] overflow-y-auto p-2" role="listbox" aria-label="Emoji search results">
            {flatItems.value.length === 0 ? (
              <div class="px-2 py-6 text-center text-[12px] text-[var(--text-tertiary)]">
                No emoji or stickers match “{query.value.trim()}”
              </div>
            ) : (
              <div class="grid grid-cols-8 gap-0.5">
                {flatItems.value.map((item, index) => renderEmojiButton(item, index))}
              </div>
            )}
            {flatItems.value.length > 0 && (
              <div class="mt-2 flex items-center justify-between border-t border-[var(--border-subtle)] px-1 pt-1.5 text-[10px] text-[var(--text-tertiary)]">
                <span>↑↓ browse · ↵ insert · Esc close</span>
                <span>{flatItems.value.length} matches</span>
              </div>
            )}
          </div>
        ) : tab.value === "emoji" ? (
          <>
            <div class="flex items-center gap-1 overflow-x-auto px-2 pt-2 pb-1" role="tablist" aria-label="Emoji categories">
              {EMOJI_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={category.value === cat.id}
                  onClick$={() => {
                    category.value = cat.id;
                    active.value = 0;
                  }}
                  class={cx(
                    "inline-flex h-6 shrink-0 items-center rounded-full px-2 text-[10.5px] font-medium transition-colors duration-150",
                    focusRing,
                    category.value === cat.id
                      ? "bg-[var(--accent-soft)] text-[var(--accent-text)]"
                      : "text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
                  )}
                >
                  {cat.label}
                </button>
              ))}
            </div>
            <div class="max-h-[232px] overflow-y-auto px-2 pb-2">
              <div class="px-1 pb-1 font-mono text-[9px] uppercase tracking-[0.14em] text-[var(--text-tertiary)]">
                {EMOJI_CATEGORIES.find((c) => c.id === category.value)?.label}
              </div>
              <div class="grid grid-cols-8 gap-0.5">
                {categoryEmojis.value.map((entry) =>
                  renderEmojiButton(
                    {
                      key: `e-${entry.shortcodes[0]}`,
                      label: entry.name,
                      kind: "emoji",
                      insert: entry.tone ? applySkinTone(entry.char, tone.value) : entry.char,
                      entry,
                    },
                    -1,
                  ),
                )}
              </div>
              {recentItems.length > 0 && (
                <div class="mt-1.5 border-t border-[var(--border-subtle)] pt-1.5">
                  <div class="px-1 pb-1 font-mono text-[9px] uppercase tracking-[0.14em] text-[var(--text-tertiary)]">
                    Recent
                  </div>
                  <div class="grid grid-cols-8 gap-0.5">
                    {recentItems.map((item) => renderEmojiButton(item, -1))}
                  </div>
                </div>
              )}
            </div>
          </>
        ) : tab.value === "custom" ? (
          <div class="max-h-[264px] overflow-y-auto p-2">
            <div class="grid grid-cols-2 gap-1.5">
              {customAll.value.map((def) => {
                const item: PickerItem = {
                  key: `c-${def.shortcode}`,
                  label: def.name,
                  kind: "custom",
                  insert: `:${def.shortcode}:`,
                  custom: def,
                };
                return (
                  <button
                    key={item.key}
                    type="button"
                    title={`:${def.shortcode}: — ${def.name}`}
                    aria-label={`Insert :${def.shortcode}: ${def.name}`}
                    onClick$={() => pickItem(item)}
                    class={cx(
                      "flex items-center gap-2 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-2 py-1.5 text-left transition-colors duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--surface-2)]",
                      focusRing,
                    )}
                  >
                    <span class="inline-flex size-7 shrink-0 items-center justify-center rounded-[6px] bg-[var(--surface-2)] text-[15px]" aria-hidden="true">
                      {def.glyph ?? "◆"}
                    </span>
                    <span class="min-w-0">
                      <span class="block truncate text-[11.5px] font-semibold text-[var(--text-primary)]">{def.name}</span>
                      <span class="block truncate font-mono text-[10px] text-[var(--text-tertiary)]">:{def.shortcode}:</span>
                    </span>
                  </button>
                );
              })}
            </div>
            <p class="mt-2 px-1 text-[10.5px] leading-snug text-[var(--text-tertiary)]">
              Workspace custom emoji insert their shortcode and resolve in messages.
            </p>
          </div>
        ) : tab.value === "stickers" ? (
          <div class="max-h-[264px] overflow-y-auto p-2">
            {STICKER_PACKS.map((pack) => (
              <div key={pack.id} class="mb-2 last:mb-0">
                <div class="px-1 pb-1 font-mono text-[9px] uppercase tracking-[0.14em] text-[var(--text-tertiary)]">
                  {pack.name}
                </div>
                <div class="grid grid-cols-3 gap-1.5">
                  {pack.stickers.map((sticker) =>
                    renderEmojiButton(
                      {
                        key: `s-${sticker.id}`,
                        label: sticker.label,
                        kind: "sticker",
                        insert: sticker.glyph,
                        sticker,
                      },
                      -1,
                    ),
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div class="flex flex-col items-center justify-center gap-1.5 px-5 py-8 text-center">
            <span class="inline-flex size-9 items-center justify-center rounded-full bg-[var(--surface-2)] text-[var(--text-tertiary)]" aria-hidden="true">
              <Icon name="sparkles" size={16} />
            </span>
            <p class="text-[12px] font-semibold text-[var(--text-primary)]">No custom stickers yet</p>
            <p class="max-w-[220px] text-[10.5px] leading-snug text-[var(--text-tertiary)]">
              Custom sticker packs from your workspace will appear here.
            </p>
          </div>
        )}
      </div>
    </>
  );

  return (
    <div
      data-emoji-popover
      role="dialog"
      aria-label="Emoji and stickers"
      class={dialogClass}
    >
      {panelBody}
    </div>
  );
});
