/** LabStickers section component: owns section state and handlers, and composes the picker sheet with moderation panels. */
import { $, component$, useSignal } from "@qwik.dev/core";
import {
  DEFAULT_CUSTOM_EMOJIS,
  EMOJI_CATALOG,
  type EmojiCategoryId,
  type SkinToneId,
} from "~/core/markdown";
import { useT } from "~/data/i18n/qwik";
import { LabSection, Specimen } from "../LabShell";
import { RECENT_INITIAL } from "./data";
import { PickerSheet } from "./PickerSheet";
import { buildSearchHits } from "./search";
import { StickerModerationPanels } from "./StickerModerationPanels";
import type { PackScope, PickerTabId } from "./types";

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
  const searchHits = buildSearchHits(searchQuery, tone.value);

  const managementEmoji = DEFAULT_CUSTOM_EMOJIS.slice(0, 4);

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
        <PickerSheet
          tab={tab.value}
          query={query.value}
          searchQuery={searchQuery}
          category={category.value}
          tone={tone.value}
          recent={recent.value}
          categoryEntries={categoryEntries}
          searchHits={searchHits}
          picked={picked.value}
          packScope={packScope.value}
          workspacePack={workspacePack.value}
          draftOpen={draftOpen.value}
          draftName={draftName.value}
          onSelectTab$={selectTab}
          onQueryChange$={(value) => {
            query.value = value;
          }}
          onPickSymbol$={pickSymbol}
          onPickSticker$={pickSticker}
          onPickValue$={(value) => {
            picked.value = value;
          }}
          onSelectCategory$={(next) => {
            category.value = next;
          }}
          onSelectTone$={(next) => {
            tone.value = next;
          }}
          onSelectPackScope$={(scope) => {
            packScope.value = scope;
          }}
          onSetDraftName$={(value) => {
            draftName.value = value;
          }}
          onCreatePack$={createPack}
          onOpenDraft$={() => {
            draftOpen.value = true;
          }}
          onCloseDraft$={() => {
            draftOpen.value = false;
          }}
        />
      </Specimen>

      <Specimen
        label="stickers.moderation"
        caption="Custom emoji rows expose shortcode, name and hide/restore state for workspace admins. A new pack starts with dashed empty sticker slots."
      >
        <StickerModerationPanels
          managementEmoji={managementEmoji}
          hiddenEmoji={hiddenEmoji.value}
          workspacePack={workspacePack.value}
          onToggleHidden$={toggleHidden}
        />
      </Specimen>
    </LabSection>
  );
});
