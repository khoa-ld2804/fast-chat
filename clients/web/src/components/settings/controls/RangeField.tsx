import { $, component$, useSignal, type QRL } from "@qwik.dev/core";
import { cx } from "~/components/ui/cx";
import { sectionLabel } from "./shared";

export interface RangeFieldProps {
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  /** Coarser step for drag/arrow slider input; numeric entry keeps `step`. */
  sliderStep?: number;
  unit?: string;
  /** Short value readout next to the label (e.g. a human label for the current point). */
  readout?: string;
  onChange$: QRL<(value: number) => void>;
}

/** Format a numeric value without trailing `.0` noise. */
export function formatRangeValue(value: number, step: number): string {
  const decimals = step < 1 ? Math.min(2, Math.max(0, Math.ceil(-Math.log10(step)))) : 0;
  const rounded = Number(value.toFixed(decimals));
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(decimals);
}

/** Snap + clamp any numeric input to the range spec. */
export function snapRangeValue(
  value: number,
  spec: { min: number; max: number; step: number },
): number {
  if (!Number.isFinite(value)) return spec.min;
  const stepped = Math.round(value / spec.step) * spec.step;
  const clamped = Math.min(spec.max, Math.max(spec.min, stepped));
  return Math.round(clamped * 100) / 100;
}

/**
 * Continuous range slider + precise numeric entry on one compact row.
 * The numeric field keeps a local draft while typing; commits snap/clamp on
 * Enter/blur so partial input never jumps under the cursor.
 */
export const RangeField = component$<RangeFieldProps>((props) => {
  const draft = useSignal<string | null>(null);
  const sliderStep = props.sliderStep ?? props.step;
  const inputId = `range-exact-${props.label.replace(/\s+/g, "-").toLowerCase()}`;

  const commitRaw = $((raw: string) => {
    const trimmed = raw.trim();
    const parsed = trimmed === "" ? Number.NaN : Number(trimmed);
    const next = Number.isFinite(parsed)
      ? snapRangeValue(parsed, { min: props.min, max: props.max, step: props.step })
      : props.value;
    draft.value = null;
    if (next !== props.value) props.onChange$(next);
  });

  const display = draft.value ?? formatRangeValue(props.value, props.step);
  const pct = Math.min(
    100,
    Math.max(0, ((props.value - props.min) / (props.max - props.min)) * 100),
  );

  return (
    <div class="range-field flex min-w-0 items-center gap-2.5">
      <div class="range-field-label flex w-[144px] shrink-0 flex-col justify-center">
        <div class="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
          <h4 class={cx(sectionLabel, "break-words")}>{props.label}</h4>
          {props.readout ? (
            <span class="font-mono text-[9px] leading-none text-[var(--text-tertiary)]">
              {props.readout}
            </span>
          ) : null}
        </div>
        {props.hint ? (
          <p class="m-0 mt-0.5 text-[8.5px] leading-tight break-words text-[var(--text-tertiary)]">
            {props.hint}
          </p>
        ) : null}
      </div>

      <div class="range-field-slider min-w-0 flex-1">
        <input
          type="range"
          class="range-slider block w-full"
          aria-label={`${props.label} slider`}
          min={props.min}
          max={props.max}
          step={sliderStep}
          value={props.value}
          style={`--range-progress:${pct}%`}
          onInput$={(event) => {
            const el = event.target as HTMLInputElement;
            draft.value = null;
            const next = snapRangeValue(Number(el.value), {
              min: props.min,
              max: props.max,
              step: sliderStep,
            });
            if (next !== props.value) props.onChange$(next);
          }}
        />
      </div>

      <label class="sr-only" for={inputId}>
        Exact {props.label}
      </label>
      <div class="range-field-value inline-flex min-h-7 h-auto max-w-full shrink-0 items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-1.5 py-0.5 focus-within:border-[var(--border-strong)]">
        <input
          id={inputId}
          type="number"
          inputMode="decimal"
          class="w-[5.5ch] min-w-[44px] max-w-[8ch] bg-transparent text-right text-[11.5px] font-semibold text-[var(--text-primary)] tabular-nums outline-none"
          aria-label={`Exact ${props.label}`}
          min={props.min}
          max={props.max}
          step={props.step}
          value={display}
          onInput$={(event) => {
            draft.value = (event.target as HTMLInputElement).value;
          }}
          onChange$={(event) => void commitRaw((event.target as HTMLInputElement).value)}
          onBlur$={(event) => void commitRaw((event.target as HTMLInputElement).value)}
          onKeyDown$={(event, el) => {
            if (event.key === "Enter") {
              void commitRaw((el as HTMLInputElement).value);
              (el as HTMLInputElement).blur();
            }
          }}
        />
        {props.unit ? (
          <span class="text-[9.5px] leading-none text-[var(--text-tertiary)]">{props.unit}</span>
        ) : null}
      </div>
    </div>
  );
});
