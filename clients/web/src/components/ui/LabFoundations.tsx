import { component$ } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx } from "./cx";
import { LabSection, Specimen } from "./LabShell";

const SURFACES = [
  { token: "surface-0", role: "Canvas", swatch: "bg-[var(--surface-0)]" },
  { token: "surface-1", role: "Sheet", swatch: "bg-[var(--surface-1)]" },
  { token: "surface-2", role: "Raised", swatch: "bg-[var(--surface-2)]" },
  { token: "surface-3", role: "Hover", swatch: "bg-[var(--surface-3)]" },
  { token: "surface-inset", role: "Well", swatch: "bg-[var(--surface-inset)]" },
];

const ACCENTS = [
  { token: "accent", role: "Fill", tile: "bg-[var(--accent)] text-[var(--text-on-accent)]", sample: "Aa" },
  {
    token: "accent-hover",
    role: "Hover",
    tile: "bg-[var(--accent-hover)] text-[var(--text-on-accent)]",
    sample: "Aa",
  },
  { token: "accent-2", role: "Highlight", tile: "bg-[var(--accent-2)] text-[var(--surface-0)]", sample: "Aa" },
  { token: "accent-soft", role: "Soft fill", tile: "bg-[var(--accent-soft)] text-[var(--accent-text)]", sample: "Aa" },
  {
    token: "accent-border",
    role: "Outline",
    tile: "border-2 border-[var(--accent-border)] bg-[var(--surface-1)]",
    sample: "",
  },
];

const STATUSES = [
  {
    label: "Success",
    token: "success, success-soft",
    soft: "bg-[var(--success-soft)] text-[var(--success)]",
    dot: "bg-[var(--success)]",
  },
  {
    label: "Warning",
    token: "warning, warning-soft",
    soft: "bg-[var(--warning-soft)] text-[var(--warning)]",
    dot: "bg-[var(--warning)]",
  },
  {
    label: "Danger",
    token: "danger, danger-soft",
    soft: "bg-[var(--danger-soft)] text-[var(--danger)]",
    dot: "bg-[var(--danger)]",
  },
];

const SHAPES = [
  { token: "radius-sm", role: "Inputs, menus, keys", tile: "rounded-[var(--radius-sm)]" },
  { token: "radius-md", role: "Panels, toasts", tile: "rounded-[var(--radius-md)]" },
  { token: "radius-lg", role: "Nested cards", tile: "rounded-[var(--radius-lg)]" },
  { token: "radius-2xl", role: "Bubbles, features", tile: "rounded-[var(--radius-2xl)]" },
  { token: "full", role: "Pills, avatars", tile: "rounded-full" },
  { token: "shadow-1", role: "Resting", tile: "rounded-[var(--radius-md)] shadow-[var(--shadow-1)]" },
  { token: "shadow-2", role: "Overlays", tile: "rounded-[var(--radius-md)] shadow-[var(--shadow-2)]" },
];

const ICONS = [
  "hash",
  "volume-2",
  "mic",
  "mic-off",
  "headphones",
  "settings",
  "search",
  "plus",
  "send",
  "paperclip",
  "smile",
  "message-square",
  "bell",
  "pin",
  "users",
  "chevron-down",
  "chevron-right",
  "more-horizontal",
  "x",
  "check",
  "check-check",
  "edit",
  "trash-2",
  "reply",
  "file-text",
  "image",
  "download",
  "play",
  "pause",
  "phone",
  "video",
  "monitor",
  "lock",
  "globe",
  "at-sign",
  "sparkles",
  "panel-right",
  "list-filter",
  "command",
  "log-out",
  "copy",
  "alert-circle",
  "arrow-down",
  "menu",
  "sliders",
  "user-plus",
] as const;

/** 01 — Color, type, radius, elevation and iconography. */
export const LabFoundations = component$(() => (
  <LabSection
    id="foundations"
    index="01"
    title="Foundations"
    intro="Semantic variables are the only color source. They resolve per palette and flip with dark mode, so every component below inherits the theme without a single hard-coded value."
  >
    <Specimen
      label="surface.*"
      caption="Five steps from canvas to hover. Sheets sit on surface-0; recessed wells use the inset tone."
    >
      <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
        {SURFACES.map((surface) => (
          <div key={surface.token}>
            <div
              class={cx(
                "flex h-16 items-end rounded-[var(--radius-md)] border border-[var(--border-subtle)] p-2",
                surface.swatch,
              )}
            >
              <span class="font-mono text-[10.5px] text-[var(--text-tertiary)]">{surface.role}</span>
            </div>
            <p class="mt-1.5 font-mono text-[11px] text-[var(--text-secondary)]">{surface.token}</p>
          </div>
        ))}
      </div>
    </Specimen>

    <Specimen
      label="accent & status"
      caption="Accent carries selection, focus and own messages; accent-2 is a secondary highlight. Status colors stay paired with a soft fill."
    >
      <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
        {ACCENTS.map((accent) => (
          <div key={accent.token}>
            <div
              class={cx(
                "flex h-14 items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-subtle)]",
                accent.tile,
              )}
            >
              {accent.sample ? (
                <span class="font-display text-[20px] leading-none font-extrabold tracking-[-0.035em]">{accent.sample}</span>
              ) : (
                <span class="rounded-[var(--radius-sm)] bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent-text)]">
                  Selected
                </span>
              )}
            </div>
            <p class="mt-1.5 font-mono text-[11px] text-[var(--text-secondary)]">{accent.token}</p>
            <p class="text-[11px] text-[var(--text-tertiary)]">{accent.role}</p>
          </div>
        ))}
      </div>
      <div class="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {STATUSES.map((status) => (
          <div
            key={status.label}
            class="flex items-center gap-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-2.5"
          >
            <span class={cx("grid h-8 w-8 shrink-0 place-items-center rounded-[var(--radius-sm)]", status.soft)}>
              <span aria-hidden="true" class={cx("h-2 w-2 rounded-full", status.dot)} />
            </span>
            <div class="min-w-0">
              <p class="text-[12.5px] leading-tight font-medium text-[var(--text-primary)]">
                {status.label}
              </p>
              <p class="mt-0.5 truncate font-mono text-[10.5px] text-[var(--text-tertiary)]">
                {status.token}
              </p>
            </div>
          </div>
        ))}
        <div class="flex items-center gap-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-2.5">
          <span class="grid h-8 w-8 shrink-0 place-items-center rounded-[var(--radius-sm)] border-2 border-[var(--focus-ring)] bg-[var(--surface-inset)]">
            <Icon name="command" size={14} class="text-[var(--text-secondary)]" />
          </span>
          <div class="min-w-0">
            <p class="text-[12.5px] leading-tight font-medium text-[var(--text-primary)]">Focus</p>
            <p class="mt-0.5 truncate font-mono text-[10.5px] text-[var(--text-tertiary)]">focus-ring</p>
          </div>
        </div>
      </div>
    </Specimen>

    <Specimen
      label="type"
      caption="Three families on one scale: Bricolage Grotesque drives display headlines at heavy weights, Geist keeps the interface plain, Geist Mono marks labels and data. Notebook swaps in Caveat for display and Patrick Hand for the interface."
    >
      <div class="flex flex-col">
        <div class="grid gap-x-6 gap-y-3 border-b border-[var(--border-subtle)] pb-7 md:grid-cols-[150px_minmax(0,1fr)]">
          <div class="flex flex-col gap-1 md:pt-1.5">
            <span class="font-mono text-[10.5px] font-medium text-[var(--text-primary)]">
              Bricolage Grotesque
            </span>
            <span class="font-mono text-[10.5px] text-[var(--text-tertiary)]">display, 800</span>
          </div>
          <p class="font-display text-[34px] leading-[0.92] font-extrabold tracking-[-0.05em] text-[var(--text-primary)] sm:text-[44px]">
            Calm software feels fast.
          </p>
        </div>

        <div class="grid gap-x-6 gap-y-2 border-b border-[var(--border-subtle)] py-6 md:grid-cols-[150px_minmax(0,1fr)]">
          <div class="flex flex-col gap-1 md:pt-0.5">
            <span class="font-mono text-[10.5px] font-medium text-[var(--text-primary)]">Geist</span>
            <span class="font-mono text-[10.5px] text-[var(--text-tertiary)]">
              interface, 13.5
            </span>
          </div>
          <p class="max-w-[520px] text-[13.5px] leading-relaxed text-[var(--text-primary)]">
            Messages, labels and controls stay between 13 and 14px, with relaxed leading for
            anything longer than a line. Secondary copy explains;{" "}
            <span class="font-semibold text-[var(--text-secondary)]">
              emphasis carries weight, not italics.
            </span>
          </p>
        </div>

        <div class="grid gap-x-6 gap-y-2 pt-6 md:grid-cols-[150px_minmax(0,1fr)]">
          <div class="flex flex-col gap-1">
            <span class="font-mono text-[10.5px] font-medium text-[var(--text-primary)]">
              Geist Mono
            </span>
            <span class="font-mono text-[10.5px] text-[var(--text-tertiary)]">data, 12.5</span>
          </div>
          <p class="font-mono text-[12.5px] leading-relaxed break-words text-[var(--text-primary)]">
            ⌘ K, room_seq 1042, client_message_id, 2.4 MB
          </p>
        </div>
      </div>

      <div class="mt-6 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-[var(--border-subtle)] pt-3.5 font-mono text-[10.5px] text-[var(--text-tertiary)]">
        <span class="font-medium text-[var(--text-secondary)]">scale</span>
        <span>40–112 hero</span>
        <span aria-hidden="true" class="opacity-40">/</span>
        <span>28–38 section</span>
        <span aria-hidden="true" class="opacity-40">/</span>
        <span>13.5 body</span>
        <span aria-hidden="true" class="opacity-40">/</span>
        <span>12 caption</span>
        <span aria-hidden="true" class="opacity-40">/</span>
        <span>10.5 label</span>
      </div>
    </Specimen>

    <Specimen
      label="radius & elevation"
      caption="Radii are deliberately mixed: square chrome at 3/5px (inputs, menus, panels, toasts), 7px for nested cards, and generous 18px on feature surfaces, bubbles and the composer. Pills and circles are for action buttons, chips, avatars, switches and status dots. Sharp 1/2/3/5/12, Soft 3/5/7/10/18, Round 7/11/16/22/26. Two shadows: resting and overlay."
    >
      <div class="rounded-[var(--radius-md)] bg-[var(--surface-inset)] p-4">
        <div class="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {SHAPES.map((shape) => (
            <div key={shape.token}>
              <div
                class={cx(
                  "flex h-14 items-center justify-center border border-[var(--border-subtle)] bg-[var(--surface-1)] font-mono text-[10.5px] text-[var(--text-tertiary)]",
                  shape.tile,
                )}
              >
                {shape.role}
              </div>
              <p class="mt-2 font-mono text-[11px] text-[var(--text-secondary)]">{shape.token}</p>
            </div>
          ))}
        </div>
      </div>
    </Specimen>

    <Specimen
      label="icon.set"
      caption="One inline SVG set on a 24px grid. Glyphs read at 14–18px and inherit currentColor."
    >
      <div class="flex flex-wrap gap-1.5">
        {ICONS.map((name) => (
          <span
            key={name}
            title={name}
            class="grid h-8 w-8 place-items-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--text-secondary)] transition-colors duration-150 hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <Icon name={name} size={16} />
          </span>
        ))}
      </div>
      <p class="mt-3 font-mono text-[11px] text-[var(--text-tertiary)]">
        {ICONS.length} glyphs. Names match the Icon component.
      </p>
    </Specimen>
  </LabSection>
));
