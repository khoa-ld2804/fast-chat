import { $, component$, useSignal, useVisibleTask$ } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import {
  CURSOR_SHAPES,
  CURSOR_SIZES,
  DEFAULT_CURSOR_SETTINGS,
  contrastRatio,
  cursorSizePixels,
  cursorSvgMarkup,
  isHexColor,
  loadCursorSettings,
  previewCursorColors,
  resolveCursorColors,
  resolveCursorThemeColors,
  saveCursorSettings,
  type CursorColorMode,
  type CursorColors,
  type CursorContrast,
  type CursorSettings,
  type CursorShapeId,
  type CursorState,
} from "~/lib/cursor";
import { Switch } from "./Switch";
import { cx, focusRing } from "./cx";

interface CursorGlyphProps {
  shape: CursorShapeId;
  state: CursorState;
  colors: CursorColors;
  uid: string;
  class?: string;
}

/** Inline SVG preview built from the same markup used to rasterize live cursors. */
const CursorGlyph = component$<CursorGlyphProps>((props) => (
  <span
    aria-hidden="true"
    class={cx(
      "pointer-events-none inline-block shrink-0 [&>span]:block [&>span]:size-full [&_svg]:block [&_svg]:size-full",
      props.class,
    )}
    dangerouslySetInnerHTML={cursorSvgMarkup(props.shape, props.state, props.colors, props.uid)}
  />
));

const STATE_CARDS: readonly {
  state: CursorState;
  label: string;
  hint: string;
  description: string;
}[] = [
  {
    state: "arrow",
    label: "Rest",
    hint: "default",
    description: "Roams the room. Folded planes lean on body and accent.",
  },
  {
    state: "hover",
    label: "Hover",
    hint: "pointer",
    description: "Lands on anything clickable — accent takes the lead.",
  },
  {
    state: "pressed",
    label: "Pressed",
    hint: "active",
    description: "Mouse down: deeper body, short shadow, pressed in.",
  },
  {
    state: "text",
    label: "Text",
    hint: "I-beam",
    description: "Fields and selectable copy, with an accent core.",
  },
];

const COLOR_MODES: readonly { value: CursorColorMode; label: string }[] = [
  { value: "theme", label: "Follow theme" },
  { value: "custom", label: "Custom" },
];

function formatRatio(ratio: number): string {
  return `${ratio.toFixed(2)}:1`;
}

export const CursorStudio = component$(() => {
  const settings = useSignal<CursorSettings>({ ...DEFAULT_CURSOR_SETTINGS });
  const resolved = useSignal<{ colors: CursorColors; contrast: CursorContrast } | null>(null);

  // Hydrate the saved cursor preferences once on the client.
  useVisibleTask$(() => {
    if (typeof window === "undefined") return;
    settings.value = loadCursorSettings();
  });

  // Resolve the active palette's concrete colors for the picker, contrast readout
  // and custom-color seeds; keep in step when the settings menu changes mode/palette.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    const current = track(() => settings.value);
    const root = document.documentElement;
    const sync = () => {
      const theme = resolveCursorThemeColors();
      const colors = resolveCursorColors(current, theme);
      resolved.value = {
        colors,
        contrast: {
          body: contrastRatio(colors.body, colors.outline),
          accent: contrastRatio(colors.accent, colors.outline),
        },
      };
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, {
      attributes: true,
      attributeFilter: ["class", "data-palette"],
    });
    cleanup(() => observer.disconnect());
  });

  const update = $((patch: Partial<CursorSettings>) => {
    const next: CursorSettings = { ...settings.value, ...patch };
    settings.value = next;
    saveCursorSettings(next);
  });

  const setColorMode = $((mode: CursorColorMode) => {
    let next: CursorSettings;
    if (mode === "custom") {
      const palette = resolved.value?.colors ?? resolveCursorThemeColors();
      next = {
        ...settings.value,
        colorMode: "custom",
        body: isHexColor(settings.value.body) ? settings.value.body : palette.body,
        accent: isHexColor(settings.value.accent) ? settings.value.accent : palette.accent,
      };
    } else {
      next = { ...settings.value, colorMode: "theme" };
    }
    settings.value = next;
    saveCursorSettings(next);
  });

  const reset = $(() => {
    const next: CursorSettings = { ...DEFAULT_CURSOR_SETTINGS };
    settings.value = next;
    saveCursorSettings(next);
  });

  const current = settings.value;
  const previewColors = previewCursorColors(current);
  const activeShape = CURSOR_SHAPES.find((item) => item.id === current.shape) ?? CURSOR_SHAPES[0];
  const activeSize = CURSOR_SIZES.find((item) => item.id === current.size) ?? CURSOR_SIZES[0];
  const sizes = cursorSizePixels(current.size);
  const customBody = isHexColor(current.body)
    ? current.body
    : (resolved.value?.colors.body ?? "#000000");
  const customAccent = isHexColor(current.accent)
    ? current.accent
    : (resolved.value?.colors.accent ?? "#000000");
  const contrast = resolved.value?.contrast;
  const lowContrast =
    current.colorMode === "custom" &&
    !!contrast &&
    (contrast.body < 3 || contrast.accent < 3);

  return (
    <div class="grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:gap-10 xl:grid-cols-[minmax(0,1fr)_360px]">
      <div class="flex min-w-0 flex-col gap-4">
        <section
          aria-label="Live cursor preview"
          class="overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--surface-1)] shadow-[var(--shadow-1)]"
        >
          <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-[var(--accent-border)] bg-[var(--accent-soft)] px-4 py-3 sm:px-6 sm:py-3.5">
            <div class="flex items-center gap-2.5">
              <span aria-hidden="true" class="relative flex size-2">
                <span class="absolute inline-flex size-full rounded-full bg-[var(--accent)] opacity-40" />
                <span class="relative inline-flex size-2 rounded-full bg-[var(--accent)]" />
              </span>
              <span class="font-mono text-[10.5px] font-semibold tracking-[0.12em] text-[var(--accent-text)] uppercase">
                Live stage
              </span>
            </div>
            <span class="font-mono text-[10.5px] text-[var(--text-secondary)]">
              {activeShape.label} · {activeSize.label} · {current.colorMode === "custom" ? "Custom color" : "Follows theme"}
            </span>
          </div>

          <div class="relative flex min-h-[232px] flex-col items-center justify-center gap-5 overflow-hidden px-4 py-7 sm:min-h-[308px] sm:gap-6 sm:px-6 sm:py-9">
            <span
              aria-hidden="true"
              class="pointer-events-none absolute inset-0"
              style={{
                background:
                  "radial-gradient(ellipse at 50% 42%, var(--accent-soft), transparent 70%)",
              }}
            />
            <span
              aria-hidden="true"
              class="pointer-events-none absolute inset-0 opacity-25"
              style={{
                backgroundImage:
                  "radial-gradient(var(--border-strong) 0.8px, transparent 0.8px)",
                backgroundSize: "18px 18px",
              }}
            />

            <div class="relative rounded-full bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] p-[3px] shadow-[var(--shadow-2)]">
              <div class="grid place-items-center rounded-full bg-[var(--surface-0)] p-6 sm:p-8">
                <CursorGlyph
                  shape={current.shape}
                  state="arrow"
                  colors={previewColors}
                  uid="stage"
                  class="size-[96px] sm:size-[128px]"
                />
              </div>
            </div>

            <div class="relative max-w-[430px] text-center">
              <p class="font-display text-[19px] leading-[1.06] font-extrabold tracking-[-0.03em] text-[var(--text-primary)] sm:text-[22px]">
                This is your pointer now — sweep quickly to watch it grow.
              </p>
              <p class="mt-2 font-mono text-[10.5px] text-[var(--text-secondary)]">
                Saved locally · follows light &amp; dark
              </p>
            </div>
          </div>

          <div class="flex flex-col gap-2.5 border-t border-[var(--border-subtle)] bg-[var(--surface-1)] px-4 py-3.5 sm:flex-row sm:items-center sm:px-6 sm:py-4">
            <span class="shrink-0 font-mono text-[10.5px] font-semibold text-[var(--accent-text)]">
              Try it
            </span>
            <button
              type="button"
              class={cx(
                "inline-flex h-10 w-fit shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--accent)] px-3 text-[12px] font-medium text-[var(--text-on-accent)] shadow-[var(--shadow-1)] transition-colors duration-150 hover:bg-[var(--accent-hover)] sm:h-8",
                focusRing,
              )}
            >
              Button
            </button>
            <button
              type="button"
              class={cx(
                "inline-flex h-10 w-fit shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3 text-[12px] font-medium text-[var(--text-primary)] transition-colors duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--surface-2)] sm:h-8",
                focusRing,
              )}
            >
              Link
            </button>
            <input
              type="text"
              placeholder="Hover to see the I-beam…"
              aria-label="Try the text cursor"
              class={cx(
                "h-10 min-w-0 flex-1 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] sm:h-8",
              )}
            />
          </div>
        </section>

        <section aria-label="Cursor states" class="grid gap-3 sm:grid-cols-2 sm:gap-4">
          {STATE_CARDS.map((card) => (
            <article
              key={card.state}
              class="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-4 shadow-[var(--shadow-1)]"
            >
              <div class="flex items-center justify-between gap-2">
                <h2 class="font-display text-[20px] leading-none font-extrabold tracking-[-0.04em] text-[var(--text-primary)]">
                  {card.label}
                </h2>
                <span class="rounded-full border border-[var(--border-subtle)] bg-[var(--surface-0)] px-2 py-0.5 font-mono text-[9.5px] leading-none font-medium text-[var(--text-secondary)]">
                  {card.hint}
                </span>
              </div>
              <div class="mt-3.5 flex h-[104px] items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-inset)]">
                <CursorGlyph
                  shape={current.shape}
                  state={card.state}
                  colors={previewColors}
                  uid={`state-${card.state}`}
                  class="size-[72px]"
                />
              </div>
              <p class="mt-3 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                {card.description}
              </p>
            </article>
          ))}
        </section>

        <p class="border-l-2 border-[var(--accent-2)] pl-4 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
          An arrowhead without its tail: two wings, one fold. No bundled cursor images change
          shape between rest and click — only the light and weight do.
        </p>
      </div>

      <aside class="flex min-w-0 flex-col gap-4 lg:sticky lg:top-6">
        <section
          aria-labelledby="cursor-design-title"
          class="rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-4 shadow-[var(--shadow-1)] sm:p-5"
        >
          <div class="flex items-start justify-between gap-3">
            <div>
              <p class="font-mono text-[10.5px] font-semibold tracking-[0.12em] text-[var(--accent-text)] uppercase">
                Customize
              </p>
              <h2
                id="cursor-design-title"
                class="mt-2 font-display text-[24px] leading-none font-extrabold tracking-[-0.04em] text-[var(--text-primary)]"
              >
                Your pointer
              </h2>
            </div>
            <button
              type="button"
              onClick$={reset}
              class={cx(
                "inline-flex items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-0)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:border-[var(--accent-border)] hover:text-[var(--accent-text)] max-sm:min-h-10 max-sm:px-3.5",
                focusRing,
              )}
            >
              Reset
            </button>
          </div>

          <div class="mt-5">
            <div class="flex items-baseline justify-between gap-2">
              <span class="font-mono text-[10px] font-semibold tracking-[0.1em] text-[var(--text-secondary)] uppercase">
                Design
              </span>
              <span class="font-mono text-[10px] text-[var(--text-tertiary)]">
                {CURSOR_SHAPES.length} shapes
              </span>
            </div>

            <div role="group" aria-label="Cursor design" class="mt-2.5 grid grid-cols-2 gap-2">
              {CURSOR_SHAPES.map((shape, index) => {
                const active = current.shape === shape.id;
                const wide = index === CURSOR_SHAPES.length - 1 && CURSOR_SHAPES.length % 2 === 1;
                return (
                  <button
                    key={shape.id}
                    type="button"
                    aria-pressed={active}
                    onClick$={() => update({ shape: shape.id })}
                    class={cx(
                      "group rounded-[var(--radius-md)] border p-2.5 text-left transition-colors duration-150",
                      focusRing,
                      wide ? "col-span-2 flex items-center gap-3" : "flex flex-col gap-2",
                      active
                        ? "border-[var(--accent-border)] bg-[var(--accent-soft)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-0)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-2)]",
                    )}
                  >
                    <span
                      class={cx(
                        "flex shrink-0 items-center justify-center",
                        wide ? "size-10" : "size-11",
                      )}
                    >
                      <CursorGlyph
                        shape={shape.id}
                        state="arrow"
                        colors={previewColors}
                        uid={`shape-${shape.id}`}
                        class={wide ? "size-10" : "size-11"}
                      />
                    </span>
                    <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span
                        class={cx(
                          "font-display text-[13.5px] leading-tight font-extrabold tracking-[-0.02em]",
                          active ? "text-[var(--accent-text)]" : "text-[var(--text-primary)]",
                        )}
                      >
                        {shape.label}
                      </span>
                      <span class="text-[10.5px] leading-snug text-[var(--text-tertiary)]">
                        {shape.blurb}
                      </span>
                    </span>
                    {wide && active ? (
                      <span
                        aria-hidden="true"
                        class="grid size-4 shrink-0 place-items-center rounded-full bg-[var(--accent)] text-[var(--text-on-accent)]"
                      >
                        <Icon name="check" size={10} strokeWidth={2.5} />
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          <div class="mt-4 border-t border-[var(--border-subtle)] pt-4">
            <div class="flex items-baseline justify-between gap-2">
              <span class="font-mono text-[10px] font-semibold tracking-[0.1em] text-[var(--text-secondary)] uppercase">
                Size
              </span>
              <span class="font-mono text-[10px] text-[var(--text-tertiary)]">
                {sizes.rest}px rest · {sizes.md}–{sizes.lg}px fast
              </span>
            </div>
            <div
              role="group"
              aria-label="Cursor size"
              class="mt-2.5 inline-flex w-full items-center gap-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-2)] p-0.5"
            >
              {CURSOR_SIZES.map((size) => {
                const active = current.size === size.id;
                return (
                  <button
                    key={size.id}
                    type="button"
                    aria-pressed={active}
                    onClick$={() => update({ size: size.id })}
                    class={cx(
                      "inline-flex h-10 flex-1 items-center justify-center rounded-full text-[12px] font-medium whitespace-nowrap transition-colors duration-150 sm:h-7",
                      focusRing,
                      active
                        ? "bg-[var(--accent)] text-[var(--text-on-accent)] shadow-[var(--shadow-1)]"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                    )}
                  >
                    {size.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div class="mt-4 flex items-center justify-between gap-4 border-t border-[var(--border-subtle)] pt-4">
            <div>
              <p class="text-[12px] leading-tight font-medium text-[var(--text-primary)]">
                Motion
              </p>
              <p class="mt-1 text-[11px] leading-snug text-[var(--text-tertiary)]">
                Grow on fast sweeps, settle back.
              </p>
            </div>
            <Switch
              checked={current.motion}
              onChange$={(checked) => update({ motion: checked })}
              aria-label="Grow on fast sweeps"
              size="sm"
            />
          </div>
        </section>

        <section
          aria-labelledby="cursor-color-title"
          class="rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-4 shadow-[var(--shadow-1)] sm:p-5"
        >
          <div class="flex items-baseline justify-between gap-2">
            <h2
              id="cursor-color-title"
              class="font-display text-[20px] leading-none font-extrabold tracking-[-0.035em] text-[var(--text-primary)]"
            >
              Color
            </h2>
            <span class="font-mono text-[10px] text-[var(--text-tertiary)]">Body &amp; accent</span>
          </div>

          <div
            role="group"
            aria-label="Cursor color mode"
            class="mt-3.5 inline-flex w-full items-center gap-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-2)] p-0.5"
          >
            {COLOR_MODES.map((mode) => {
              const active = current.colorMode === mode.value;
              return (
                <button
                  key={mode.value}
                  type="button"
                  aria-pressed={active}
                  onClick$={() => setColorMode(mode.value)}
                  class={cx(
                    "inline-flex h-10 flex-1 items-center justify-center rounded-full text-[12px] font-medium whitespace-nowrap transition-colors duration-150 sm:h-7",
                    focusRing,
                    active
                      ? "bg-[var(--accent)] text-[var(--text-on-accent)] shadow-[var(--shadow-1)]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                  )}
                >
                  {mode.label}
                </button>
              );
            })}
          </div>

          {current.colorMode === "theme" ? (
            <p class="mt-3 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
              Body takes the palette&apos;s text color, accent takes its highlight. Switch palette
              or light/dark above and the pointer follows.
            </p>
          ) : (
            <div class="mt-3 grid gap-2">
              {(
                [
                  {
                    key: "body" as const,
                    label: "Body",
                    detail: "rest · hover facet · text",
                    value: customBody,
                    swatch: resolved.value?.colors.body ?? customBody,
                  },
                  {
                    key: "accent" as const,
                    label: "Accent",
                    detail: "hover · pressed · facet",
                    value: customAccent,
                    swatch: resolved.value?.colors.accent ?? customAccent,
                  },
                ]
              ).map((field) => (
                <div
                  key={field.key}
                  class="flex items-center gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3 py-2"
                >
                  <label
                    class="relative block size-8 shrink-0 cursor-pointer overflow-hidden rounded-[var(--radius-sm)] border border-[var(--border-subtle)] shadow-[var(--shadow-1)]"
                    style={{ backgroundColor: field.swatch }}
                    title={`Pick ${field.label.toLowerCase()} color`}
                  >
                    <input
                      type="color"
                      value={field.value}
                      aria-label={`${field.label} color`}
                      onInput$={(event) => {
                        const value = (event.target as HTMLInputElement).value;
                        if (isHexColor(value)) update({ [field.key]: value });
                      }}
                      class="absolute inset-0 size-full cursor-pointer opacity-0"
                    />
                  </label>
                  <span class="flex min-w-0 flex-1 flex-col">
                    <span class="text-[12px] leading-tight font-medium text-[var(--text-primary)]">
                      {field.label}
                    </span>
                    <span class="truncate text-[10.5px] leading-snug text-[var(--text-tertiary)]">
                      {field.detail}
                    </span>
                  </span>
                  <span class="font-mono text-[10.5px] text-[var(--text-secondary)] uppercase">
                    {field.value}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div class="mt-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-[var(--border-subtle)] pt-3 font-mono text-[10px] text-[var(--text-tertiary)]">
            {contrast ? (
              <span>
                body {formatRatio(contrast.body)} · accent {formatRatio(contrast.accent)} vs
                surface
              </span>
            ) : (
              <span>&nbsp;</span>
            )}
            {lowContrast ? (
              <span class="text-[var(--warning)]">Low contrast — pick a clearer tone</span>
            ) : (
              <span class="text-[var(--text-secondary)]">AA ≥ 3:1</span>
            )}
          </div>

        </section>

        <p class="px-1 text-[11px] leading-relaxed text-[var(--text-tertiary)]">
          Saved on this device only. Changes apply instantly across the workspace, design lab
          and templates.
        </p>
      </aside>
    </div>
  );
});
