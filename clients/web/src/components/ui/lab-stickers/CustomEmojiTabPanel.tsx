/* Custom emoji tab panel: workspace custom emoji grid and permission note. */
import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { DEFAULT_CUSTOM_EMOJIS } from "~/core/markdown";
import { useT } from "~/data/i18n/qwik";
import { cx, focusRing } from "../cx";
import { CUSTOM_TONE } from "./data";

interface CustomEmojiTabPanelProps {
  onPickValue$: QRL<(value: string) => void>;
}

export const CustomEmojiTabPanel = component$<CustomEmojiTabPanelProps>(
  (props) => {
    const t = useT();
    return (
      <div class="mt-2.5">
        <div class="grid grid-cols-4 gap-1.5">
          {DEFAULT_CUSTOM_EMOJIS.map((def) => (
            <button
              key={def.shortcode}
              type="button"
              aria-label={`:${def.shortcode}: ${def.name ?? ""}`}
              title={`:${def.shortcode}:`}
              onClick$={() => {
                props.onPickValue$(`:${def.shortcode}:`);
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
                  CUSTOM_TONE[def.tone ?? "neutral"] ?? CUSTOM_TONE.neutral,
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
    );
  },
);
