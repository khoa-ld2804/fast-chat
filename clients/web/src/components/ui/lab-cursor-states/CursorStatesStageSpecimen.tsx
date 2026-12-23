/** Specimen: five cursor state cards on a stage with token legend. */

import { component$ } from "@qwik.dev/core";
import { cx } from "../cx";
import { Specimen } from "../LabShell";
import { CursorGlyph } from "./cursorGlyph";
import { STATES } from "./cursorSpecData";

export const CursorStatesStageSpecimen = component$(() => (
  <Specimen
    label="cursor.states"
    caption="Five event-driven silhouettes on a surface-2 stage. Cut outlines use surface-0 so shapes separate from bubbles and cards; every fill is a theme token."
  >
    <div class="flex min-w-0 flex-col gap-3">
      <div class="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
        {STATES.map((state, i) => (
          <figure
            key={state.id}
            class={cx(
              "flex min-w-0 flex-col overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-1)]",
              i === 4 && "max-sm:col-span-2",
            )}
          >
            <div class="relative grid h-[104px] place-items-center bg-[var(--surface-2)] sm:h-[112px]">
              <span
                aria-hidden="true"
                class="absolute top-2 left-2.5 text-[10px] leading-none font-medium text-[var(--text-tertiary)]"
              >
                {state.hint}
              </span>
              <span
                aria-hidden="true"
                class="pointer-events-none absolute inset-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] opacity-60"
              />
              <CursorGlyph
                state={state.id}
                shape="folded"
                uid={`state-${state.id}`}
                class="relative size-12 sm:size-14"
              />
            </div>
            <figcaption class="flex flex-col gap-1 border-t border-[var(--border-subtle)] px-3 py-2.5">
              <span class="flex items-center justify-between gap-2">
                <span class="text-[12px] leading-none font-semibold text-[var(--text-primary)]">
                  {state.label}
                </span>
                <span
                  aria-hidden="true"
                  class="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: state.swatch }}
                />
              </span>
              <span class="text-[10.5px] leading-snug text-[var(--text-secondary)]">
                {state.blurb}
              </span>
            </figcaption>
          </figure>
        ))}
      </div>

      <div class="flex flex-wrap items-center gap-x-4 gap-y-1.5 font-mono text-[9.5px] text-[var(--text-tertiary)]">
        <span class="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            class="size-2.5 rounded-full bg-[var(--text-primary)]"
          />
          var(--text-primary) ink/ivory
        </span>
        <span class="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            class="size-2.5 rounded-full bg-[var(--accent)]"
          />
          var(--accent) fill
        </span>
        <span class="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            class="size-2.5 rounded-full bg-[var(--accent-text)]"
          />
          var(--accent-text) facet
        </span>
        <span class="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            class="size-2.5 rounded-full border border-[var(--border-strong)] bg-[var(--surface-0)]"
          />
          var(--surface-0) cut outline
        </span>
      </div>
    </div>
  </Specimen>
));
