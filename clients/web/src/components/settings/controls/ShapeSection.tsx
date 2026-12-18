import { component$, type QRL } from "@qwik.dev/core";
import {
  RADIUS_OPTIONS,
  TEXT_DENSITY,
  densityIdFor,
  type RadiusId,
} from "~/core/appearance/design";
import { RangeField } from "./RangeField";
import { optionRowClass, sectionLabel } from "./shared";

export interface ShapeSectionProps {
  radius: RadiusId;
  textDensity: number;
  onChangeRadius$: QRL<(radius: RadiusId) => void>;
  onChangeDensity$: QRL<(textDensity: number) => void>;
}

/** Corner radius picker + continuous text/layout density range. */
export const ShapeSection = component$<ShapeSectionProps>((props) => {
  const label = densityIdFor(props.textDensity);
  const readout = label.charAt(0).toUpperCase() + label.slice(1);
  return (
    <div class="flex flex-col gap-3">
      <div class="min-w-0">
        <h4 class={sectionLabel}>Corners</h4>
        <p class="m-0 mt-1 text-[9.5px] leading-tight text-[var(--text-tertiary)]">
          Shape of buttons and cards
        </p>
        <div role="group" aria-label="Corner radius" class="mt-1.5 flex gap-1">
          {RADIUS_OPTIONS.map((option) => {
            const active = props.radius === option.id;
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={active}
                title={option.blurb}
                onClick$={() => props.onChangeRadius$(option.id)}
                class={`${optionRowClass(active)} flex-1`}
              >
                <span
                  aria-hidden="true"
                  class="size-3 shrink-0 border border-current"
                  style={{ borderRadius: `${Math.max(1, option.preview / 4)}px` }}
                />
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      <RangeField
        label="Text density"
        hint={`${TEXT_DENSITY.min}–${TEXT_DENSITY.max}%`}
        value={props.textDensity}
        min={TEXT_DENSITY.min}
        max={TEXT_DENSITY.max}
        step={TEXT_DENSITY.step}
        unit="%"
        readout={readout}
        onChange$={props.onChangeDensity$}
      />
    </div>
  );
});
