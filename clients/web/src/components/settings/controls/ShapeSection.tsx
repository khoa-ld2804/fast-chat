import { component$, type QRL } from "@qwik.dev/core";
import { cx } from "~/components/ui/cx";
import {
  DENSITY_OPTIONS,
  RADIUS_OPTIONS,
  type DensityId,
  type RadiusId,
} from "~/lib/design";
import { optionRowClass, sectionLabel } from "./shared";

const DENSITY_BARS: Record<DensityId, { wrap: string; bar: string }> = {
  compact: { wrap: "gap-[2px]", bar: "h-[2px]" },
  comfortable: { wrap: "gap-[4px]", bar: "h-[2.5px]" },
  roomy: { wrap: "gap-[6px]", bar: "h-[3px]" },
};

export interface ShapeSectionProps {
  radius: RadiusId;
  density: DensityId;
  onChangeRadius$: QRL<(radius: RadiusId) => void>;
  onChangeDensity$: QRL<(density: DensityId) => void>;
}

/** Corner radius and layout density pickers side by side. */
export const ShapeSection = component$<ShapeSectionProps>((props) => (
  <div class="grid grid-cols-2 gap-3">
    <div class="min-w-0">
      <h4 class={sectionLabel}>Corners</h4>
      <p class="mt-1 text-[9.5px] leading-tight text-[var(--text-tertiary)]">
        Shape of buttons and cards
      </p>
      <div role="group" aria-label="Corner radius" class="mt-1.5 flex flex-col gap-1">
        {RADIUS_OPTIONS.map((option) => {
          const active = props.radius === option.id;
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={active}
              title={option.blurb}
              onClick$={() => props.onChangeRadius$(option.id)}
              class={optionRowClass(active)}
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

    <div class="min-w-0">
      <h4 class={sectionLabel}>Density</h4>
      <p class="mt-1 text-[9.5px] leading-tight text-[var(--text-tertiary)]">
        Spacing across the interface
      </p>
      <div role="group" aria-label="Layout density" class="mt-1.5 flex flex-col gap-1">
        {DENSITY_OPTIONS.map((option) => {
          const active = props.density === option.id;
          const bars = DENSITY_BARS[option.id];
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={active}
              title={option.blurb}
              onClick$={() => props.onChangeDensity$(option.id)}
              class={optionRowClass(active)}
            >
              <span aria-hidden="true" class={cx("flex w-3.5 shrink-0 flex-col", bars.wrap)}>
                <span class={cx("block w-full rounded-full bg-current opacity-85", bars.bar)} />
                <span class={cx("block w-4/5 rounded-full bg-current opacity-55", bars.bar)} />
                <span class={cx("block w-3/5 rounded-full bg-current opacity-35", bars.bar)} />
              </span>
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  </div>
));
