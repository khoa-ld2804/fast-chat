/* Moderation panels for custom emoji rows and workspace sticker pack slots. */
import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import type { CustomEmojiDef } from "~/core/markdown";
import { useT } from "~/data/i18n/qwik";
import { cx, focusRing } from "../cx";
import { CUSTOM_TONE } from "./data";

interface StickerModerationPanelsProps {
  managementEmoji: readonly CustomEmojiDef[];
  hiddenEmoji: Record<string, boolean>;
  workspacePack: { name: string } | null;
  onToggleHidden$: QRL<(shortcode: string) => void>;
}

export const StickerModerationPanels = component$<StickerModerationPanelsProps>(
  (props) => {
    const t = useT();
    return (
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
            {props.managementEmoji.map((def) => {
              const hidden = props.hiddenEmoji[def.shortcode] === true;
              return (
                <li
                  key={def.shortcode}
                  class="flex flex-wrap items-center gap-2.5 py-2 first:pt-0 last:pb-0"
                >
                  <span
                    aria-hidden="true"
                    class={cx(
                      "inline-flex size-8 shrink-0 items-center justify-center rounded-[8px] text-[18px] leading-none transition-opacity duration-150",
                      CUSTOM_TONE[def.tone ?? "neutral"] ?? CUSTOM_TONE.neutral,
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
                      props.onToggleHidden$(def.shortcode);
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
              {props.workspacePack?.name ?? t("stickers.packs")}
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
    );
  },
);
