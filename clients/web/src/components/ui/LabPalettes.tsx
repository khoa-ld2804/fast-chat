import { component$, isBrowser, useSignal, useVisibleTask$ } from "@qwik.dev/core";
import { PALETTES, type EffectiveTheme, type PaletteId } from "~/data/appearance/qwik";
import { LabPalettesView } from "./LabPalettesView";

/**
 * Palette reference wrapper: tracks the active root palette/mode and hands
 * them to the presentational view. Switching lives in the settings gear.
 */
export const LabPalettes = component$(() => {
  const palette = useSignal<PaletteId>("discord");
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
    <LabPalettesView
      palettes={PALETTES}
      palette={palette.value}
      effectiveMode={effectiveMode.value}
    />
  );
});
