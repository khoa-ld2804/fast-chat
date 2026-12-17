import { component$, type JSXOutput } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx } from "./cx";
import { LabSection, Specimen } from "./LabShell";

type CursorStateId = "rest" | "hover" | "pressed" | "text" | "disabled";
type CursorShapeId = "folded" | "pebble";

/* ------------------------------------------------------------------ */
/* Cursor silhouettes — 32-unit grid, tokens only, SSR-safe            */
/* ------------------------------------------------------------------ */

// Folded V: tip top-left, right wing, concave notch, lower wing.
const FOLDED_OUTER =
  "M2.55 3.1 Q2.5 2.5 3 2.84 L25.38 17.97 Q27.2 19.2 25 19.17 L14.1 19.02 Q12.6 19 11.73 20.22 L5.88 28.41 Q4.6 30.2 4.43 28.01 Z";
const FOLDED_FACET = "M2.5 2.5 L27.2 19.2 L12.6 19.0 Z";
const FOLDED_CREASE = "M4.2 4.2 L12.3 18.8";
const FOLDED_INNER = "M25.4 19.3 L12.7 19.0 L5.6 28.6";

// Pebble: chunky rounded pointer with gloss + shade folds.
const PEBBLE_OUTER =
  "M3.9 4.62 Q3.4 3.2 4.81 3.71 L25.26 11.1 Q29.4 12.6 25.38 14.4 L20.72 16.49 Q17.8 17.8 16.49 20.72 L14.4 25.38 Q12.6 29.4 11.14 25.25 Z";
const PEBBLE_FACET = "M2 2 L30 12.6 L17.8 18 Z";
const PEBBLE_GLOSS = "M6.2 5.6 C13.4 8 20.8 10.7 26.6 13.5";
const PEBBLE_SHADE = "M25.4 17.4 C21.8 20 18.6 22.8 15.4 25.6";

// Pointing hand: index finger extended, folded knuckles and thumb planes.
const HAND =
  "M 11.2 2.2 C 9.4 2.2 8.2 3.5 8.2 5.3 L 8.2 15.5 L 6.1 13.6 C 4.6 12.3 2.9 12.4 2.3 13.6 C 1.8 14.7 2.2 15.6 3.2 16.6 L 9.2 23.2 C 10.8 25 11.6 26.3 12 28.2 L 12.3 29.4 C 12.6 30.4 13.5 30.6 15.2 30.6 L 19.6 30.6 C 22.2 30.6 23.6 29.5 24.4 27.3 L 26.8 20.4 C 27.5 18.3 26.5 16.6 24.7 16.2 C 24.2 16 23.7 16.1 23.4 16.3 C 23.4 15.2 22.7 14.2 21.5 13.9 C 20.6 13.7 19.7 13.9 19.1 14.5 C 18.8 13.4 17.9 12.6 16.7 12.5 C 15.9 12.4 15.2 12.6 14.7 13 L 14.7 5.2 C 14.7 3.5 13.2 2.2 11.2 2.2 Z";

const IBEAM =
  "M8.5 3.5 H23.5 C25.4 3.5 26.5 4.6 26.5 6.2 C26.5 7.8 25.4 8.9 23.5 8.9 H19.2 V23.1 H23.5 C25.4 23.1 26.5 24.2 26.5 25.8 C26.5 27.4 25.4 28.5 23.5 28.5 H8.5 C6.6 28.5 5.5 27.4 5.5 25.8 C5.5 24.2 6.6 23.1 8.5 23.1 H12.8 V8.9 H8.5 C6.6 8.9 5.5 7.8 5.5 6.2 C5.5 4.6 6.6 3.5 8.5 3.5 Z";

const INK_BODY = "var(--text-primary)";
const CUT = "var(--surface-0)";

/** Folded V (or Pebble at rest) — ink/ivory body, accent facet. */
function arrowGlyph(uid: string, shape: CursorShapeId, disabled: boolean) {
  const outer = shape === "pebble" ? PEBBLE_OUTER : FOLDED_OUTER;
  const facet = shape === "pebble" ? PEBBLE_FACET : FOLDED_FACET;
  const groove = shape === "pebble";
  return (
    <>
      <defs>
        <linearGradient id={`${uid}-b`} x1="0.1" y1="0" x2="0.9" y2="1">
          <stop
            offset="0"
            stop-color={disabled ? "var(--text-tertiary)" : INK_BODY}
          />
          <stop
            offset="1"
            stop-color={
              disabled
                ? "color-mix(in srgb, var(--text-tertiary) 58%, var(--surface-0))"
                : "color-mix(in srgb, var(--text-primary) 82%, var(--accent))"
            }
          />
        </linearGradient>
        <linearGradient id={`${uid}-f`} x1="0" y1="0" x2="1" y2="1">
          <stop
            offset="0"
            stop-color={
              disabled ? "var(--text-tertiary)" : "var(--accent-text)"
            }
          />
          <stop
            offset="1"
            stop-color={
              disabled
                ? "color-mix(in srgb, var(--text-tertiary) 45%, var(--surface-0))"
                : "var(--accent)"
            }
          />
        </linearGradient>
        <clipPath id={`${uid}-c`}>
          <path d={outer} />
        </clipPath>
      </defs>
      <path d={outer} fill={`url(#${uid}-b)`} />
      <path d={facet} fill={`url(#${uid}-f)`} clip-path={`url(#${uid}-c)`} />
      {groove ? (
        <g clip-path={`url(#${uid}-c)`} opacity={disabled ? 0.35 : 0.5}>
          <path
            d={PEBBLE_GLOSS}
            fill="none"
            stroke={CUT}
            stroke-width="1.3"
            stroke-linecap="round"
          />
          <path
            d={PEBBLE_SHADE}
            fill="none"
            stroke={CUT}
            stroke-width="1.5"
            stroke-linecap="round"
          />
        </g>
      ) : (
        <>
          <path
            d={FOLDED_CREASE}
            fill="none"
            stroke={CUT}
            stroke-width="1.1"
            stroke-linecap="round"
            opacity={disabled ? 0.35 : 0.5}
          />
          <path
            d={FOLDED_INNER}
            fill="none"
            stroke={CUT}
            stroke-width="1.5"
            stroke-linecap="round"
            stroke-linejoin="round"
            opacity={disabled ? 0.35 : 0.55}
          />
        </>
      )}
      <path
        d={outer}
        fill="none"
        stroke={CUT}
        stroke-width="2.5"
        stroke-linejoin="round"
      />
      {disabled ? (
        <>
          <path
            d="M 4.2 28.4 L 27.8 4.2"
            fill="none"
            stroke={CUT}
            stroke-width="6.2"
            stroke-linecap="round"
          />
          <path
            d="M 4.2 28.4 L 27.8 4.2"
            fill="none"
            stroke="var(--text-tertiary)"
            stroke-width="3.2"
            stroke-linecap="round"
          />
          <path
            d="M 4.2 28.4 L 27.8 4.2"
            fill="none"
            stroke="color-mix(in srgb, var(--text-tertiary) 55%, var(--text-primary))"
            stroke-width="1.1"
            stroke-linecap="round"
          />
        </>
      ) : null}
    </>
  );
}

/** Pointing hand — accent fill, ink facet + lifted shadow; pressed deepens + compresses. */
function handGlyph(uid: string, pressed: boolean) {
  const shift = pressed ? 1.2 : 0;
  const shadowShift = pressed ? "translate(0.5 0.9)" : "translate(1.5 2.4)";
  return (
    <>
      <defs>
        <linearGradient id={`${uid}-b`} x1="0.15" y1="0" x2="0.85" y2="1">
          <stop
            offset="0"
            stop-color={pressed ? "var(--accent-hover)" : "var(--accent)"}
          />
          <stop
            offset="0.55"
            stop-color={
              pressed
                ? "color-mix(in srgb, var(--accent-hover) 84%, var(--surface-0))"
                : "color-mix(in srgb, var(--accent) 86%, var(--surface-0))"
            }
          />
          <stop offset="1" stop-color="var(--accent-hover)" />
        </linearGradient>
        <linearGradient id={`${uid}-f`} x1="0" y1="0" x2="1" y2="1">
          <stop
            offset="0"
            stop-color="var(--text-primary)"
            stop-opacity="0.92"
          />
          <stop
            offset="1"
            stop-color="var(--text-primary)"
            stop-opacity="0.52"
          />
        </linearGradient>
        <clipPath id={`${uid}-c`}>
          <path d={HAND} />
        </clipPath>
      </defs>
      <g
        transform={shadowShift}
        opacity={pressed ? 0.3 : 0.38}
        style={{ filter: "blur(1.1px)" }}
      >
        <path d={HAND} fill="var(--accent)" />
      </g>
      <g transform={`translate(0 ${shift})`}>
        <path d={HAND} fill={`url(#${uid}-b)`} />
        <g clip-path={`url(#${uid}-c)`}>
          <path
            d="M 12.7 3.4 C 13.8 4.2 14.7 5 14.7 6.2 L 14.7 13.2 L 12.5 13.4 L 12.5 4.2 Z"
            fill={`url(#${uid}-f)`}
          />
          <path
            d="M 16.9 13.2 C 18.4 12.4 19.9 12.8 21.4 14.3 L 23.4 16.4 L 22.2 17.8 L 17.4 15.2 Z"
            fill="var(--text-primary)"
            opacity="0.38"
          />
          <path
            d="M 21.4 16.2 C 23 16 24.6 16.7 25.3 18.1 L 26.4 20.4 L 24.6 21.4 L 21.2 18.4 Z"
            fill="var(--text-primary)"
            opacity="0.3"
          />
          <path
            d="M 3.1 16.7 L 9.4 23.4 C 10.9 25.1 11.7 26.4 12.2 28.3 L 12.6 29.8 L 10.4 30.2 L 8.4 24.4 L 2.6 17.6 Z"
            fill="var(--text-primary)"
            opacity="0.26"
          />
          <path
            d="M 12.4 5.6 L 12.4 29.2"
            fill="none"
            stroke={CUT}
            stroke-width="1.1"
            opacity="0.35"
          />
        </g>
        <path
          d={HAND}
          fill="none"
          stroke={CUT}
          stroke-width="2.5"
          stroke-linejoin="round"
        />
      </g>
    </>
  );
}

/** Text I-beam — bold accent body with an ink core facet. */
function ibeamGlyph(uid: string) {
  return (
    <>
      <defs>
        <linearGradient id={`${uid}-b`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="var(--accent-text)" />
          <stop offset="0.5" stop-color="var(--accent)" />
          <stop offset="1" stop-color="var(--accent-hover)" />
        </linearGradient>
        <linearGradient id={`${uid}-f`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="var(--text-primary)" />
          <stop
            offset="1"
            stop-color="color-mix(in srgb, var(--text-primary) 72%, var(--accent))"
          />
        </linearGradient>
        <clipPath id={`${uid}-c`}>
          <path d={IBEAM} />
        </clipPath>
      </defs>
      <ellipse
        cx="17"
        cy="28.6"
        rx="8.4"
        ry="2.4"
        fill="var(--accent)"
        opacity="0.22"
      />
      <path d={IBEAM} fill={`url(#${uid}-b)`} />
      <g clip-path={`url(#${uid}-c)`}>
        <path
          d="M12.4 9.4 H19.6 V15.8 L16 19.2 L12.4 15.8 Z"
          fill={`url(#${uid}-f)`}
        />
      </g>
      <path
        d="M9.3 5.2 H22.8"
        fill="none"
        stroke={CUT}
        stroke-width="1"
        stroke-linecap="round"
        opacity="0.4"
      />
      <path
        d={IBEAM}
        fill="none"
        stroke={CUT}
        stroke-width="2.5"
        stroke-linejoin="round"
      />
    </>
  );
}

const GLYPHS: Record<
  CursorStateId,
  (uid: string, shape: CursorShapeId) => JSXOutput
> = {
  rest: (uid, shape) => arrowGlyph(uid, shape, false),
  hover: (uid) => handGlyph(uid, false),
  pressed: (uid) => handGlyph(uid, true),
  text: (uid) => ibeamGlyph(uid),
  disabled: (uid) => arrowGlyph(uid, "folded", true),
};

const CursorGlyph = component$<{
  state: CursorStateId;
  shape?: CursorShapeId;
  uid: string;
  class?: string;
}>((props) => (
  <span aria-hidden="true" class={cx("inline-block shrink-0", props.class)}>
    <svg viewBox="0 0 32 32" fill="none" class="block size-full">
      {GLYPHS[props.state](`lab-cur-${props.uid}`, props.shape ?? "folded")}
    </svg>
  </span>
));

/* ------------------------------------------------------------------ */
/* Spec data                                                           */
/* ------------------------------------------------------------------ */

const STATES: Array<{
  id: CursorStateId;
  label: string;
  hint: string;
  blurb: string;
  swatch: string;
}> = [
  {
    id: "rest",
    label: "Rest",
    hint: "default",
    blurb: "Folded V — ink/ivory body, accent facet and cut outline.",
    swatch: "var(--text-primary)",
  },
  {
    id: "hover",
    label: "Hover",
    hint: "pointer",
    blurb: "Pointing hand — accent fill, ink facet, lifted shadow.",
    swatch: "var(--accent)",
  },
  {
    id: "pressed",
    label: "Pressed",
    hint: "active",
    blurb: "Same hand — deeper accent body, compressed shadow.",
    swatch: "var(--accent-hover)",
  },
  {
    id: "text",
    label: "Text",
    hint: "text",
    blurb: "Bold I-beam — accent body with an ink core facet.",
    swatch: "var(--accent-text)",
  },
  {
    id: "disabled",
    label: "Disabled",
    hint: "not-allowed",
    blurb: "Muted folded V crossed by a slash — no native icon.",
    swatch: "var(--text-tertiary)",
  },
];

const SHAPES: Array<{ id: CursorShapeId; label: string; meta: string }> = [
  { id: "folded", label: "Folded V", meta: "default silhouette" },
  { id: "pebble", label: "Pebble", meta: "alternative rest shape" },
];

const STATE_MAP: Array<{
  context: string;
  state: CursorStateId;
  label: string;
  detail: string;
  motion?: boolean;
}> = [
  {
    context: "body",
    state: "rest",
    label: "Rest",
    detail: "Folded V · ink/ivory body + accent facet",
  },
  {
    context: "a · button · [role=button] · [role=tab] · [role=switch]",
    state: "hover",
    label: "Hover · hand",
    detail: "Pointing hand · accent fill + ink facet + lifted shadow",
  },
  {
    context: "input · textarea · [contenteditable]",
    state: "text",
    label: "Text · I-beam",
    detail: "Bold I-beam · accent body + ink core facet",
  },
  {
    context: ":active",
    state: "pressed",
    label: "Pressed · hand",
    detail: "Same hand · deeper accent + compressed shadow",
  },
  {
    context: "disabled · [aria-disabled=true]",
    state: "disabled",
    label: "Disabled",
    detail: "Muted folded V + slash — replaces native not-allowed",
  },
  {
    context: "scrollbar thumb · draggable grip",
    state: "hover",
    label: "Hover · hand",
    detail: "Points like a button; grab/grabbing stays optional",
  },
  {
    context: "fast flick",
    state: "rest",
    label: "Motion · 5 frames",
    detail: "Existing growth frames — rest → 1.28× → rest",
    motion: true,
  },
];

const FLICK_SIZES = [
  "size-4",
  "size-[18px]",
  "size-5",
  "size-[22px]",
  "size-6",
];
const FLICK_SIZES_MOBILE = [
  "size-3.5",
  "size-4",
  "size-[18px]",
  "size-5",
  "size-[22px]",
];

/* ------------------------------------------------------------------ */
/* Section                                                             */
/* ------------------------------------------------------------------ */

/** 08 — Event-based cursor states: design preview, not the live engine. */
export const LabCursorStates = component$(() => (
  <LabSection
    id="cursor-states"
    index="08"
    title="Cursor states"
    intro="Native cursors collapse every interaction into one arrow. Each event earns its own silhouette: folded V at rest, a lifted pointing hand on clickables, a deeper press, an accent I-beam in text, and a slashed V when disabled."
  >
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
                "flex min-w-0 flex-col overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)]",
                i === 4 && "max-sm:col-span-2",
              )}
            >
              <div class="relative grid h-[104px] place-items-center bg-[var(--surface-2)] sm:h-[112px]">
                <span
                  aria-hidden="true"
                  class="absolute top-2 left-2.5 font-mono text-[8.5px] leading-none tracking-[0.06em] text-[var(--text-tertiary)] uppercase"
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

    <Specimen
      label="cursor.matrix"
      caption="Shapes × states: folded V and Pebble at rest, then the event shapes shared across pointer styles. Hand, I-beam and slashed V keep one silhouette so they read instantly at 28px."
    >
      <div class="overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)]">
        <table class="w-full table-fixed border-collapse text-left">
          <thead>
            <tr class="bg-[var(--surface-1)]">
              <th
                scope="col"
                class="w-[68px] px-2 py-2.5 align-bottom font-mono text-[9px] leading-tight font-semibold tracking-[0.08em] text-[var(--text-tertiary)] uppercase sm:w-[132px] sm:px-4 sm:text-[9.5px]"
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

    <Specimen
      label="cursor.state_map"
      caption="Event → state mapping for the runtime rewrite. Same hotspot per size; hover, pressed, text and disabled hold their rest size, while only a fast flick plays the existing five growth frames."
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
              class="flex min-w-0 flex-col gap-2 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-3"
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

        <div class="hidden overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-subtle)] xl:block">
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
                  class="px-3 py-2 font-mono text-[9.5px] font-semibold tracking-[0.08em] text-[var(--text-tertiary)] uppercase"
                >
                  Surface / selector
                </th>
                <th
                  scope="col"
                  class="px-3 py-2 font-mono text-[9.5px] font-semibold tracking-[0.08em] text-[var(--text-tertiary)] uppercase"
                >
                  Pointer
                </th>
                <th
                  scope="col"
                  class="px-3 py-2 font-mono text-[9.5px] font-semibold tracking-[0.08em] text-[var(--text-tertiary)] uppercase"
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

    <Specimen
      label="cursor.native_selection"
      caption="Contexts that keep native chrome: inert copy stays an I-beam on purpose, while range sliders and colour wells stay native so platform controls never lie."
    >
      <div class="grid gap-2 sm:grid-cols-3">
        <div class="flex min-w-0 flex-col gap-1.5 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3.5 py-3">
          <span class="font-mono text-[9.5px] font-semibold tracking-[0.08em] text-[var(--text-tertiary)] uppercase">
            Copy text
          </span>
          <p class="text-[12px] leading-relaxed text-[var(--text-primary)]">
            Selectable labels and paragraphs keep the native text I-beam so copy
            and drag-select behave as expected.
          </p>
        </div>
        <div class="flex min-w-0 flex-col gap-1.5 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3.5 py-3">
          <span class="font-mono text-[9.5px] font-semibold tracking-[0.08em] text-[var(--text-tertiary)] uppercase">
            Resize / drag
          </span>
          <p class="text-[12px] leading-relaxed text-[var(--text-primary)]">
            Splitter handles and window edges keep the native resize gutter;
            custom glyphs never hide resize affordances.
          </p>
        </div>
        <div class="flex min-w-0 flex-col gap-1.5 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3.5 py-3">
          <span class="font-mono text-[9.5px] font-semibold tracking-[0.08em] text-[var(--text-tertiary)] uppercase">
            When motion is off
          </span>
          <p class="text-[12px] leading-relaxed text-[var(--text-primary)]">
            Flick growth respects reduced motion: the 5 frames collapse to rest,
            hover and pressed still swap shape instantly.
          </p>
        </div>
      </div>
    </Specimen>

    <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-3 py-3 sm:px-6 md:px-8">
      <p class="inline-flex items-start gap-1.5 font-mono text-[10.5px] leading-relaxed text-[var(--text-tertiary)]">
        <Icon name="info" size={12} class="mt-0.5 shrink-0" />
        Design preview; live cursor generator/runtime update follows
      </p>
      <p class="font-mono text-[10.5px] leading-relaxed text-[var(--text-secondary)]">
        Hotspot fixed per size · ≥3:1 non-text vs surface-0 · flick motion only
      </p>
    </div>
  </LabSection>
));
