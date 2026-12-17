import { component$, isBrowser, useSignal, useVisibleTask$ } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { PALETTES, useThemeController, type EffectiveTheme } from "~/lib/theme";
import { cx } from "./cx";

/**
 * Read-only palette reference: four themes and their token mood. Switching
 * palette, mode, corners and density lives in the settings gear.
 */
export const LabPalettes = component$(() => {
  const { palette } = useThemeController();
  const effectiveMode = useSignal<EffectiveTheme>("dark");

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    if (!isBrowser) return;
    const root = document.documentElement;
    const sync = () => {
      const id = root.dataset.palette;
      const next = PALETTES.find((option) => option.id === id)?.id;
      if (next && next !== palette.value) palette.value = next;
      effectiveMode.value = root.classList.contains("dark") ? "dark" : "light";
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ["data-palette", "class"] });
    cleanup(() => observer.disconnect());
  });

  return (
    <section
      aria-labelledby="palettes-title"
      class="border-b border-[var(--border-strong)] pt-6 pb-8 sm:pt-8 sm:pb-10"
    >
      <div class="flex flex-col gap-4 md:flex-row md:items-end md:justify-between md:gap-12">
        <div class="min-w-0">
          <p class="flex items-center gap-2 text-[11.5px] leading-none font-semibold text-[var(--text-secondary)]">
            <span aria-hidden="true" class="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
            Palettes, {PALETTES.length} themes
          </p>
          <h2
            id="palettes-title"
            class="mt-3 font-display text-[clamp(2.1rem,3.8vw,3.4rem)] leading-[0.9] font-extrabold tracking-[-0.05em] text-[var(--text-primary)] max-md:text-[clamp(1.85rem,8.4vw,2.1rem)]"
          >
            The same room, four moods.
          </h2>
        </div>
        <p class="max-w-[400px] text-[13px] leading-relaxed text-[var(--text-secondary)]">
          Every palette re-maps the same semantic tokens. Switch palette, light or dark, corners
          and density from the settings gear above.
        </p>
      </div>

      <ul class="mt-5 grid grid-cols-2 gap-2.5 sm:mt-7 sm:gap-4 xl:grid-cols-4">
        {PALETTES.map((option) => {
          const active = palette.value === option.id;
          const swatches = option.swatches[effectiveMode.value];
          return (
            <li key={option.id} class="min-w-0">
              <div
                aria-current={active ? "true" : undefined}
                class={cx(
                  "flex h-full w-full flex-col overflow-hidden rounded-[var(--radius-2xl)] border bg-[var(--surface-1)]",
                  active
                    ? "border-[var(--accent)]"
                    : "border-[var(--border-subtle)]",
                )}
              >
                <span
                  aria-hidden="true"
                  class="block p-2 pb-0 sm:p-2.5 sm:pb-0"
                  style={{ backgroundColor: swatches.background }}
                >
                  <span
                    class="relative flex h-[92px] flex-col justify-between overflow-hidden p-2.5 sm:h-[108px] sm:p-3"
                    style={{ backgroundColor: swatches.surface }}
                  >
                    <span class="flex items-start justify-between gap-2">
                      <span
                        class="font-display text-[34px] leading-[0.78] font-extrabold tracking-[-0.06em] sm:text-[44px]"
                        style={{ color: swatches.text }}
                      >
                        Aa
                      </span>
                      <span
                        class="mt-0.5 block size-5 rounded-full sm:size-6"
                        style={{ backgroundColor: swatches.accent }}
                      />
                    </span>
                    <span class="block">
                      <span
                        class="block h-1.5 w-2/5 rounded-full"
                        style={{ backgroundColor: swatches.accent }}
                      />
                      <span class="mt-2 flex items-center gap-1.5">
                        <span
                          class="block h-1 w-8 rounded-full"
                          style={{ backgroundColor: swatches.accent }}
                        />
                        <span
                          class="block h-1 flex-1 rounded-full opacity-30"
                          style={{ backgroundColor: swatches.text }}
                        />
                        <span
                          class="block h-1 w-4 rounded-full opacity-50"
                          style={{ backgroundColor: swatches.text }}
                        />
                      </span>
                    </span>
                  </span>
                </span>

                <span
                  class={cx(
                    "flex flex-1 flex-col px-3 pt-2.5 pb-3 sm:px-3.5 sm:pt-3 sm:pb-3.5",
                    active
                      ? "bg-[var(--accent)] text-[var(--text-on-accent)]"
                      : "bg-[var(--surface-1)] text-[var(--text-primary)]",
                  )}
                >
                  <span class="flex items-center justify-between gap-2">
                    <span class="font-display text-[16px] leading-none font-extrabold tracking-[-0.03em] sm:text-[18px]">
                      {option.label}
                    </span>
                    {active && (
                      <span class="inline-flex items-center gap-1 text-[10px] leading-none font-semibold">
                        <Icon name="check" size={12} />
                        Active
                      </span>
                    )}
                  </span>
                  <span
                    class={cx(
                      "mt-1 text-[10.5px] leading-snug sm:mt-1.5 sm:text-[11.5px]",
                      active ? "text-[var(--text-on-accent)]" : "text-[var(--text-secondary)]",
                    )}
                  >
                    {option.blurb}
                  </span>
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
});
