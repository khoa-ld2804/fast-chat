/** Specimen: contexts that keep native cursor chrome. */

import { component$ } from "@qwik.dev/core";
import { Specimen } from "../LabShell";

export const CursorNativeSelectionSpecimen = component$(() => (
  <Specimen
    label="cursor.native_selection"
    caption="Contexts that keep native chrome: inert copy stays an I-beam on purpose, while range sliders and colour wells stay native so platform controls never lie."
  >
    <div class="grid gap-2 sm:grid-cols-3">
      <div class="flex min-w-0 flex-col gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3.5 py-3">
        <span class="text-[11px] font-semibold text-[var(--text-secondary)]">
          Copy text
        </span>
        <p class="text-[12px] leading-relaxed text-[var(--text-primary)]">
          Selectable labels and paragraphs keep the native text I-beam so copy
          and drag-select behave as expected.
        </p>
      </div>
      <div class="flex min-w-0 flex-col gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3.5 py-3">
        <span class="text-[11px] font-semibold text-[var(--text-secondary)]">
          Resize / drag
        </span>
        <p class="text-[12px] leading-relaxed text-[var(--text-primary)]">
          Splitter handles and window edges keep the native resize gutter;
          custom glyphs never hide resize affordances.
        </p>
      </div>
      <div class="flex min-w-0 flex-col gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3.5 py-3">
        <span class="text-[11px] font-semibold text-[var(--text-secondary)]">
          When motion is off
        </span>
        <p class="text-[12px] leading-relaxed text-[var(--text-primary)]">
          Flick growth respects reduced motion: the 5 frames collapse to rest,
          hover and pressed still swap shape instantly.
        </p>
      </div>
    </div>
  </Specimen>
));
