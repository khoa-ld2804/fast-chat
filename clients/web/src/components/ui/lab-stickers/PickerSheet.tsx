/* Picker sheet shell: tabs, search, tab panels, custom-stickers empty state and footer. */
import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import type { EmojiCategoryId, EmojiEntry, SkinToneId } from "~/core/markdown";
import { useT } from "~/data/i18n/qwik";
import { Button } from "../Button";
import { cx, focusRing } from "../cx";
import { Input } from "../Input";
import { CustomEmojiTabPanel } from "./CustomEmojiTabPanel";
import { PICKER_TABS } from "./data";
import { EmojiTabPanel } from "./EmojiTabPanel";
import { EmptyPickerNote } from "./EmptyPickerNote";
import { StickerTabPanel } from "./StickerTabPanel";
import type { PackScope, PickerTabId, SearchHit } from "./types";

interface PickerSheetProps {
  tab: PickerTabId;
  query: string;
  searchQuery: string;
  category: EmojiCategoryId;
  tone: SkinToneId;
  recent: readonly string[];
  categoryEntries: readonly EmojiEntry[];
  searchHits: readonly SearchHit[];
  picked: string;
  packScope: PackScope;
  workspacePack: { name: string } | null;
  draftOpen: boolean;
  draftName: string;
  onSelectTab$: QRL<(next: PickerTabId) => void>;
  onQueryChange$: QRL<(value: string) => void>;
  onPickSymbol$: QRL<(glyph: string) => void>;
  onPickSticker$: QRL<(label: string, glyph: string) => void>;
  onPickValue$: QRL<(value: string) => void>;
  onSelectCategory$: QRL<(category: EmojiCategoryId) => void>;
  onSelectTone$: QRL<(tone: SkinToneId) => void>;
  onSelectPackScope$: QRL<(scope: PackScope) => void>;
  onSetDraftName$: QRL<(value: string) => void>;
  onCreatePack$: QRL<() => void>;
  onOpenDraft$: QRL<() => void>;
  onCloseDraft$: QRL<() => void>;
}

export const PickerSheet = component$<PickerSheetProps>((props) => {
  const t = useT();
  const addStickerLabel = t("stickers.addSticker");
  return (
    <div class="w-full max-w-[380px] overflow-hidden rounded-[var(--radius-2xl)] border border-[var(--border-strong)] bg-[var(--surface-1)] shadow-[var(--shadow-2)]">
      <div
        role="tablist"
        aria-label={t("stickers.title")}
        class="flex gap-1 overflow-x-auto border-b border-[var(--border-subtle)] px-2 pt-2 [-webkit-overflow-scrolling:touch] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {PICKER_TABS.map((item) => {
          const active = props.tab === item.id && !props.searchQuery;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick$={() => {
                props.onSelectTab$(item.id);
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
            value={props.query}
            placeholder={t("stickers.searchPlaceholder")}
            aria-label={t("stickers.searchPlaceholder")}
            trailing={<span aria-hidden="true" class="inline-block w-5" />}
            onValue$={(value) => {
              props.onQueryChange$(value);
            }}
          />
          {props.query ? (
            <button
              type="button"
              aria-label={t("common.close")}
              onClick$={() => {
                props.onQueryChange$("");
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

        {props.searchQuery ? (
          <div class="mt-2.5">
            <p class="text-[10.5px] font-semibold text-[var(--text-tertiary)]">
              {t("common.search")} · “{props.searchQuery}”
            </p>
            {props.searchHits.length > 0 ? (
              <div class="mt-1.5 grid grid-cols-2 gap-1.5">
                {props.searchHits.map((hit) => (
                  <button
                    key={hit.key}
                    type="button"
                    onClick$={() => {
                      props.onPickValue$(`${hit.glyph} ${hit.label}`);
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
                message={t("stickers.noResults", {
                  query: props.searchQuery,
                })}
              />
            )}
          </div>
        ) : props.tab === "emoji" ? (
          <EmojiTabPanel
            recent={props.recent}
            category={props.category}
            tone={props.tone}
            categoryEntries={props.categoryEntries}
            onPickSymbol$={props.onPickSymbol$}
            onSelectCategory$={props.onSelectCategory$}
            onSelectTone$={props.onSelectTone$}
          />
        ) : props.tab === "stickers" ? (
          <StickerTabPanel
            packScope={props.packScope}
            workspacePack={props.workspacePack}
            draftOpen={props.draftOpen}
            draftName={props.draftName}
            addStickerLabel={addStickerLabel}
            onSelectPackScope$={props.onSelectPackScope$}
            onPickSticker$={props.onPickSticker$}
            onPickValue$={props.onPickValue$}
            onSetDraftName$={props.onSetDraftName$}
            onCreatePack$={props.onCreatePack$}
            onOpenDraft$={props.onOpenDraft$}
            onCloseDraft$={props.onCloseDraft$}
          />
        ) : props.tab === "custom" ? (
          <CustomEmojiTabPanel onPickValue$={props.onPickValue$} />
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
                  props.onSelectTab$("stickers");
                  props.onSelectPackScope$("workspace");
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
        <span aria-hidden="true" class="shrink-0 text-[var(--text-tertiary)]">
          <Icon name="smile" size={14} />
        </span>
        <p
          class="min-w-0 flex-1 truncate text-[11px] text-[var(--text-secondary)]"
          aria-live="polite"
        >
          {props.picked
            ? t("stickers.selected", { value: props.picked })
            : t("stickers.pickHint")}
        </p>
        {props.picked ? (
          <button
            type="button"
            onClick$={() => {
              props.onPickValue$("");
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
  );
});
