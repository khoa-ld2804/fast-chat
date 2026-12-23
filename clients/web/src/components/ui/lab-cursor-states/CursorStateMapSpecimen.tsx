/** Specimen: event-to-cursor-state mapping as mobile cards and desktop table. */

import { component$ } from "@qwik.dev/core";
import { cx } from "../cx";
import { Specimen } from "../LabShell";
import { CursorGlyph } from "./cursorGlyph";
import {
  FLICK_SIZES,
  FLICK_SIZES_MOBILE,
  STATE_MAP,
} from "./cursorSpecData";

export const CursorStateMapSpecimen = component$(() => (
  <Specimen
    label="cursor.state_map"
    caption="Event to state mapping for the runtime rewrite. Same hotspot per size; hover, pressed, text and disabled hold their rest size, while only a fast flick plays the existing five growth frames."
  >
    <div class="flex min-w-0 flex-col gap-2">
      <div class="flex flex-wrap items-center gap-x-4 gap-y-1 px-0.5 font-mono text-[9.5px] text-[var(--text-tertiary)]">
        <span class="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            class="size-1.5 rounded-full bg-[var(--accent)]"
          />
          hover
        </span>
        <span class="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            class="size-1.5 rounded-full bg-[var(--accent-hover)]"
          />
          pressed
        </span>
        <span class="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            class="size-1.5 rounded-full bg-[var(--accent-text)]"
          />
          text
        </span>
        <span class="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            class="size-1.5 rounded-full bg-[var(--text-tertiary)]"
          />
          disabled
        </span>
        <span class="ml-auto hidden font-semibold text-[var(--text-secondary)] sm:inline">
          design preview
        </span>
      </div>

      <ul
        aria-label="Cursor event to state mapping"
        class="flex flex-col gap-2 xl:hidden"
      >
        {STATE_MAP.map((row, index) => (
          <li
            key={`${row.context}-${row.state}`}
            class="flex min-w-0 flex-col gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-3"
          >
            <div class="flex min-w-0 items-center gap-2.5">
              <span
                class={cx(
                  "grid h-10 shrink-0 place-items-center rounded-[var(--radius-md)] bg-[var(--surface-2)] px-1.5",
                  row.motion ? "min-w-[112px]" : "min-w-10",
                )}
              >
                {row.motion ? (
                  <span class="flex items-center gap-1">
                    {FLICK_SIZES_MOBILE.map((size, frame) => (
                      <CursorGlyph
                        key={frame}
                        state="rest"
                        shape="folded"
                        uid={`flick-m-${frame}`}
                        class={size}
                      />
                    ))}
                  </span>
                ) : (
                  <CursorGlyph
                    state={row.state}
                    shape="folded"
                    uid={`map-m-${index}`}
                    class="size-7"
                  />
                )}
              </span>
              <span class="flex min-w-0 flex-1 flex-col gap-1">
                <span class="text-[12px] leading-none font-semibold text-[var(--text-primary)]">
                  {row.label}
                </span>
                <code class="font-mono text-[10px] leading-snug font-medium break-words whitespace-normal text-[var(--text-secondary)]">
                  {row.context}
                </code>
              </span>
            </div>
            <p class="text-[11px] leading-snug text-[var(--text-secondary)]">
              {row.detail}
            </p>
          </li>
        ))}
      </ul>

      <div class="hidden overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-subtle)] xl:block">
        <table class="w-full table-fixed border-collapse text-left">
          <colgroup>
            <col class="w-[40%]" />
            <col class="w-[25%]" />
            <col class="w-[35%]" />
          </colgroup>
          <thead>
            <tr class="bg-[var(--surface-2)]">
              <th
                scope="col"
                class="px-3 py-2 text-[11px] font-semibold text-[var(--text-secondary)]"
              >
                Surface / selector
              </th>
              <th
                scope="col"
                class="px-3 py-2 text-[11px] font-semibold text-[var(--text-secondary)]"
              >
                Pointer
              </th>
              <th
                scope="col"
                class="px-3 py-2 text-[11px] font-semibold text-[var(--text-secondary)]"
              >
                Treatment
              </th>
            </tr>
          </thead>
          <tbody>
            {STATE_MAP.map((row, index) => (
              <tr
                key={`${row.context}-${row.state}`}
                class="border-t border-[var(--border-subtle)] align-middle"
              >
                <th scope="row" class="px-3 py-2.5 text-left">
                  <code class="font-mono text-[10.5px] leading-relaxed font-medium break-words whitespace-normal text-[var(--text-primary)]">
                    {row.context}
                  </code>
                </th>
                <td class="px-3 py-2.5">
                  <span class="flex items-center gap-2">
                    {row.motion ? (
                      <span class="flex shrink-0 items-center gap-0.5">
                        {FLICK_SIZES.map((size, frame) => (
                          <CursorGlyph
                            key={frame}
                            state="rest"
                            shape="folded"
                            uid={`flick-${frame}`}
                            class={size}
                          />
                        ))}
                      </span>
                    ) : (
                      <CursorGlyph
                        state={row.state}
                        shape="folded"
                        uid={`map-${index}`}
                        class="size-7"
                      />
                    )}
                    <span class="min-w-0 text-[11.5px] leading-tight font-semibold text-[var(--text-primary)]">
                      {row.label}
                    </span>
                  </span>
                </td>
                <td class="px-3 py-2.5 text-[11px] leading-snug text-[var(--text-secondary)]">
                  {row.detail}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  </Specimen>
));
