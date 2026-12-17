import { component$, type QRL } from "@qwik.dev/core";
import { cx } from "~/components/ui/cx";
import { CURSOR_SIZES, type CursorSizeId } from "~/lib/cursor";
import { segButton, segGroupClass, segState, sectionLabel } from "./shared";

export interface CursorSectionProps {
  cursorSize: CursorSizeId;
  onChange$: QRL<(size: CursorSizeId) => void>;
}

/** Cursor size picker (Fine / Standard / Bold) synced with the cursor studio store. */
export const CursorSection = component$<CursorSectionProps>((props) => (
  <div>
    <h4 class={sectionLabel}>Cursor size</h4>
    <div role="group" aria-label="Cursor size" class={segGroupClass}>
      {CURSOR_SIZES.map((item) => {
        const active = props.cursorSize === item.id;
        return (
          <button
            key={item.id}
            type="button"
            aria-pressed={active}
            title={`${item.label} · ${item.px}px`}
            onClick$={() => props.onChange$(item.id)}
            class={cx(segButton, segState(active))}
          >
            {item.label}
            <span class="font-mono text-[9px]">{item.px}</span>
          </button>
        );
      })}
    </div>
  </div>
));
