/* Sticker tab panel: built-in/workspace pack scope switch, pack grid, draft pack form and empty state. */
import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { useT } from "~/data/i18n/qwik";
import { Button } from "../Button";
import { cx, focusRing } from "../cx";
import { Input } from "../Input";
import { DEMO_PACKS } from "./data";
import { EmptyPickerNote } from "./EmptyPickerNote";
import type { PackScope } from "./types";

interface StickerTabPanelProps {
  packScope: PackScope;
  workspacePack: { name: string } | null;
  draftOpen: boolean;
  draftName: string;
  addStickerLabel: string;
  onSelectPackScope$: QRL<(scope: PackScope) => void>;
  onPickSticker$: QRL<(label: string, glyph: string) => void>;
  onPickValue$: QRL<(value: string) => void>;
  onSetDraftName$: QRL<(value: string) => void>;
  onCreatePack$: QRL<() => void>;
  onOpenDraft$: QRL<() => void>;
  onCloseDraft$: QRL<() => void>;
}

export const StickerTabPanel = component$<StickerTabPanelProps>((props) => {
  const t = useT();
  return (
    <div class="mt-2.5">
      <div
        role="group"
        aria-label={t("stickers.packs")}
        class="inline-flex rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-0)] p-0.5"
      >
        {(["builtin", "workspace"] as const).map((scope) => {
          const active = props.packScope === scope;
          return (
            <button
              key={scope}
              type="button"
              aria-pressed={active}
              onClick$={() => {
                props.onSelectPackScope$(scope);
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

      {props.packScope === "builtin" ? (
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
                      props.onPickSticker$(sticker.label, sticker.glyph);
                    }}
                    class={cx(
                      "flex min-h-[62px] min-w-0 flex-col items-center justify-center gap-1 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-1)] px-1.5 py-2 transition-colors duration-150 hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)]",
                      focusRing,
                    )}
                  >
                    <span aria-hidden="true" class="text-[24px] leading-none">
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
      ) : props.workspacePack ? (
        <section
          aria-label={props.workspacePack.name}
          class="mt-2 rounded-[var(--radius-lg)] border border-[var(--accent-border)] bg-[var(--surface-0)] p-2.5"
        >
          <div class="flex items-center justify-between gap-2">
            <h4 class="min-w-0 truncate text-[11.5px] font-semibold text-[var(--text-primary)]">
              {props.workspacePack.name}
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
                  props.onPickValue$(props.addStickerLabel);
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
      ) : props.draftOpen ? (
        <div class="mt-2 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-0)] p-2.5">
          <label class="block text-[10.5px] font-semibold text-[var(--text-secondary)]">
            {t("stickers.packName")}
            <Input
              value={props.draftName}
              placeholder={t("stickers.packName")}
              onValue$={(value) => {
                props.onSetDraftName$(value);
              }}
            />
          </label>
          <div class="mt-2 flex flex-wrap gap-1.5">
            <Button
              size="sm"
              disabled={!props.draftName.trim()}
              onClick$={props.onCreatePack$}
            >
              <Icon name="plus" size={14} />
              {t("stickers.createPack")}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick$={props.onCloseDraft$}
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
                props.onOpenDraft$();
              }}
            >
              <Icon name="plus" size={14} />
              {t("stickers.createPack")}
            </Button>
          }
        />
      )}
    </div>
  );
});
