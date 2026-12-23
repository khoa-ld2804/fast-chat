/** Specimen: shape-by-state matrix table for cursor silhouettes. */

import { component$ } from "@qwik.dev/core";
import { Specimen } from "../LabShell";
import { CursorGlyph } from "./cursorGlyph";
import { SHAPES, STATES } from "./cursorSpecData";

export const CursorMatrixSpecimen = component$(() => (
  <Specimen
    label="cursor.matrix"
    caption="Shapes × states: folded V and Pebble at rest, then the event shapes shared across pointer styles. Hand, I-beam and slashed V keep one silhouette so they read instantly at 28px."
  >
    <div class="overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-1)]">
      <table class="w-full table-fixed border-collapse text-left">
        <thead>
          <tr class="bg-[var(--surface-1)]">
            <th
              scope="col"
              class="w-[68px] px-2 py-2.5 align-bottom text-[11px] leading-tight font-semibold text-[var(--text-secondary)] sm:w-[132px] sm:px-4 sm:text-[9.5px]"
            >
              Shape
            </th>
            {STATES.map((state) => (
              <th
                key={state.id}
                scope="col"
                class="px-0.5 py-2.5 text-center align-bottom sm:px-2"
              >
                <span class="block text-[9.5px] leading-none font-semibold text-[var(--text-primary)] sm:text-[10.5px]">
                  {state.label}
                </span>
                <span class="mt-1 hidden font-mono text-[8.5px] leading-none text-[var(--text-tertiary)] sm:block">
                  {state.hint}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {SHAPES.map((shape) => (
            <tr key={shape.id} class="border-t border-[var(--border-subtle)]">
              <th scope="row" class="px-2 py-3 align-middle sm:px-4">
                <span class="block font-display text-[11.5px] leading-[1.05] font-bold tracking-[-0.01em] text-[var(--text-primary)] sm:text-[13px] sm:leading-none sm:tracking-[-0.02em]">
                  {shape.label}
                </span>
                <span class="mt-1 hidden font-mono text-[9px] leading-tight text-[var(--text-tertiary)] sm:block">
                  {shape.meta}
                </span>
              </th>
              {STATES.map((state) => (
                <td key={state.id} class="px-0.5 py-2 align-middle sm:px-1.5">
                  <span class="grid h-11 place-items-center rounded-[var(--radius-md)] bg-[var(--surface-2)] sm:h-14">
                    <CursorGlyph
                      state={state.id}
                      shape={shape.id}
                      uid={`matrix-${shape.id}-${state.id}`}
                      class="size-7 sm:size-8"
                    />
                  </span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </Specimen>
));
