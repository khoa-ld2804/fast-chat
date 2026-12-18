import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx, focusRing } from "~/components/ui/cx";
import {
  PALETTES,
  type EffectiveTheme,
  type PaletteId,
  type PaletteSwatchSet,
  type ThemeMode,
} from "~/core/appearance/theme";
import { segButton, segGroupClass, segState, sectionLabel } from "./shared";

const MODES: readonly {
  id: ThemeMode;
  label: string;
  icon: "sun" | "moon" | "monitor";
}[] = [
  { id: "light", label: "Light", icon: "sun" },
  { id: "dark", label: "Dark", icon: "moon" },
  { id: "system", label: "System", icon: "monitor" },
];

const SWATCH_KEYS: readonly (keyof PaletteSwatchSet)[] = [
  "background",
  "surface",
  "accent",
  "text",
];

/** Palette swatches + light/dark/system mode, applied instantly via the theme controller. */
export interface ThemeSectionProps {
  mode: ThemeMode;
  palette: PaletteId;
  effectiveMode: EffectiveTheme;
  onMode$: QRL<(mode: ThemeMode) => void>;
  onPalette$: QRL<(palette: PaletteId) => void>;
}

export const ThemeSection = component$<ThemeSectionProps>((props) => {
  return (
    <div class="flex flex-col gap-4">
      <div>
        <h4 class={sectionLabel}>Color theme</h4>
        <div role="group" aria-label="Color theme" class="mt-2 grid grid-cols-2 gap-1.5">
          {PALETTES.map((option) => {
            const active = props.palette === option.id;
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={active}
                title={option.blurb}
                onClick$={() => props.onPalette$(option.id)}
                class={cx(
                  "group flex w-full items-center gap-2 rounded-[var(--radius-md)] border px-2 py-1.5 text-left transition-colors duration-150",
                  option.id === "notebook" && "col-span-2",
                  focusRing,
                  active
                    ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                    : "border-[var(--border-subtle)] bg-[var(--surface-0)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-2)]",
                )}
              >
                <span
                  aria-hidden="true"
                  class="flex h-6 w-7 shrink-0 overflow-hidden rounded-[4px] ring-1 ring-[var(--border-subtle)]"
                >
                  {SWATCH_KEYS.map((key) => (
                    <span
                      key={key}
                      class="flex-1"
                      style={{
                        backgroundColor: option.swatches[props.effectiveMode][key],
                      }}
                    />
                  ))}
                </span>
                <span class="min-w-0 flex-1 truncate text-[12px] font-semibold text-[var(--text-primary)]">
                  {option.label}
                </span>
                {active && (
                  <Icon
                    name="check"
                    size={11}
                    strokeWidth={2.5}
                    class="shrink-0 text-[var(--accent-text)]"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <h4 class={sectionLabel}>Color mode</h4>
        <div role="group" aria-label="Color mode" class={segGroupClass}>
          {MODES.map((item) => {
            const active = props.mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick$={() => props.onMode$(item.id)}
                class={cx(segButton, segState(active))}
              >
                <Icon name={item.icon} size={12} />
                {item.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
});
