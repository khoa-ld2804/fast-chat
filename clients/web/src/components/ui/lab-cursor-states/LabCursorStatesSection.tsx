/** Owns the LabCursorStates section composition: chapter shell, specimens, and footer note. */

import { component$ } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { LabSection } from "../LabShell";
import { CursorMatrixSpecimen } from "./CursorMatrixSpecimen";
import { CursorNativeSelectionSpecimen } from "./CursorNativeSelectionSpecimen";
import { CursorStateMapSpecimen } from "./CursorStateMapSpecimen";
import { CursorStatesStageSpecimen } from "./CursorStatesStageSpecimen";

/** 08. Event-based cursor states: design preview, not the live engine. */
export const LabCursorStates = component$(() => (
  <LabSection
    id="cursor-states"
    index="08"
    title="Cursor states"
    intro="Native cursors collapse every interaction into one arrow. Each event earns its own silhouette: folded V at rest, a lifted pointing hand on clickables, a deeper press, an accent I-beam in text, and a slashed V when disabled."
  >
    <CursorStatesStageSpecimen />
    <CursorMatrixSpecimen />
    <CursorStateMapSpecimen />
    <CursorNativeSelectionSpecimen />

    <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-3 py-3 sm:px-6 md:px-8">
      <p class="inline-flex items-start gap-1.5 font-mono text-[10.5px] leading-relaxed text-[var(--text-tertiary)]">
        <Icon name="info" size={12} class="mt-0.5 shrink-0" />
        Design preview; live cursor generator/runtime update follows
      </p>
      <p class="font-mono text-[10.5px] leading-relaxed text-[var(--text-secondary)]">
        Hotspot fixed per size, ≥3:1 non-text vs surface-0, flick motion only
      </p>
    </div>
  </LabSection>
));
