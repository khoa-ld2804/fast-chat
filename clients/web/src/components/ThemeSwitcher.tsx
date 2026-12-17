import {
  $,
  component$,
  useOnDocument,
  useSignal,
  useVisibleTask$,
} from "@qwik.dev/core";
import { Link } from "@qwik.dev/router";
import { Icon } from "~/components/Icon";
import { cx } from "~/components/ui/cx";
import {
  PALETTES,
  useThemeController,
  type EffectiveTheme,
  type PaletteSwatches,
} from "~/lib/theme";

const MODES: readonly {
  id: EffectiveTheme;
  label: string;
  icon: "sun" | "moon";
}[] = [
  { id: "light", label: "Light", icon: "sun" },
  { id: "dark", label: "Dark", icon: "moon" },
];

const SWATCH_KEYS: readonly (keyof PaletteSwatches)[] = [
  "background",
  "surface",
  "accent",
  "text",
];

/** Compact appearance trigger with a visible palette + mode popover. */
export default component$(() => {
  const { palette, effectiveMode, setMode, setPalette } = useThemeController();
  const open = useSignal(false);
  const rootRef = useSignal<HTMLDivElement>();
  const triggerRef = useSignal<HTMLButtonElement>();
  const panelRef = useSignal<HTMLDivElement>();

  const activePalette =
    PALETTES.find((item) => item.id === palette.value) ?? PALETTES[0]!;

  useOnDocument(
    "keydown",
    $((event) => {
      if (open.value && event.key === "Escape") {
        open.value = false;
        triggerRef.value?.focus();
      }
    }),
  );

  useOnDocument(
    "pointerdown",
    $((event) => {
      const root = rootRef.value;
      if (open.value && root && !root.contains(event.target as Node)) {
        open.value = false;
      }
    }),
  );

  // Move focus into the popover once it is in the DOM so Escape/Tab start inside.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    if (!track(() => open.value)) return;
    panelRef.value?.focus();
  });

  return (
    <div ref={rootRef} class="relative inline-block select-none">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open.value}
        aria-label={`Theme: ${activePalette.label} palette, ${effectiveMode.value} mode`}
        onClick$={() => {
          open.value = !open.value;
        }}
        class={cx(
          "group inline-flex h-7 items-center gap-1.5 rounded-full border px-2 pr-2.5 text-[11.5px] font-semibold transition-all duration-150",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
          open.value
            ? "border-[var(--accent)] bg-[var(--surface-2)] text-[var(--text-primary)] shadow-[var(--shadow-1)]"
            : "border-[var(--border-strong)] bg-[var(--surface-1)] text-[var(--text-primary)] shadow-[var(--shadow-1)] hover:border-[var(--accent-border)] hover:bg-[var(--surface-2)]",
        )}
      >
        <span
          aria-hidden="true"
          class="flex h-3.5 w-6 shrink-0 overflow-hidden rounded-[3px] ring-1 ring-[var(--border-subtle)]"
        >
          {SWATCH_KEYS.map((key) => (
            <span
              key={key}
              class="flex-1"
              style={{ backgroundColor: activePalette.swatches[key] }}
            />
          ))}
        </span>
        <span class="max-w-[8.5rem] truncate">{activePalette.label}</span>
        <span
          class="h-4 w-px shrink-0 bg-[var(--border-subtle)]"
          aria-hidden="true"
        />
        <Icon
          name={effectiveMode.value === "dark" ? "moon" : "sun"}
          size={13}
          class="shrink-0 text-[var(--text-secondary)]"
        />
        <Icon
          name="chevron-down"
          size={13}
          class={cx(
            "shrink-0 text-[var(--text-tertiary)] transition-transform duration-150",
            open.value && "rotate-180",
          )}
        />
      </button>

      {open.value && (
        <div
          ref={panelRef}
          role="dialog"
          aria-label="Appearance"
          tabIndex={-1}
          class="absolute top-[calc(100%+8px)] right-0 z-50 max-h-[calc(100vh-88px)] w-[300px] max-w-[calc(100vw-24px)] overflow-y-auto rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-3 shadow-[var(--shadow-2)] outline-none"
        >
          <div class="flex items-center justify-between gap-3">
            <span class="text-[11px] font-semibold tracking-[0.08em] text-[var(--text-secondary)] uppercase">
              Mode
            </span>
            <div
              role="group"
              aria-label="Color mode"
              class="inline-flex items-center gap-0.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-0.5"
            >
              {MODES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={effectiveMode.value === item.id}
                  onClick$={() => setMode(item.id)}
                  class={cx(
                    "inline-flex h-7 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 text-[12px] font-medium transition-colors duration-150",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
                    effectiveMode.value === item.id
                      ? "bg-[var(--accent-soft)] text-[var(--accent-text)] shadow-[var(--shadow-1)]"
                      : "text-[var(--text-tertiary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
                  )}
                >
                  <Icon name={item.icon} size={13} />
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div class="mt-3 border-t border-[var(--border-subtle)] pt-3">
            <span class="text-[11px] font-semibold tracking-[0.08em] text-[var(--text-secondary)] uppercase">
              Palette
            </span>

            <div
              role="group"
              aria-label="Palette"
              class="mt-2 flex flex-col gap-1"
            >
              {PALETTES.map((item) => {
                const active = palette.value === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={active}
                    onClick$={() => {
                      setPalette(item.id);
                      open.value = false;
                      triggerRef.value?.focus();
                    }}
                    class={cx(
                      "flex w-full items-center gap-3 rounded-[var(--radius-md)] border px-2.5 py-2 text-left transition-colors duration-150",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
                      active
                        ? "border-[var(--accent-border)] bg-[var(--accent-soft)]"
                        : "border-transparent hover:bg-[var(--surface-2)]",
                    )}
                  >
                    <span
                      aria-hidden="true"
                      class="flex h-8 w-12 shrink-0 overflow-hidden rounded-[var(--radius-sm)] ring-1 ring-[var(--border-subtle)]"
                    >
                      {SWATCH_KEYS.map((key) => (
                        <span
                          key={key}
                          class="flex-1"
                          style={{ backgroundColor: item.swatches[key] }}
                        />
                      ))}
                    </span>

                    <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span
                        class={cx(
                          "truncate text-[12.5px] leading-tight font-medium",
                          active
                            ? "text-[var(--accent-text)]"
                            : "text-[var(--text-primary)]",
                        )}
                      >
                        {item.label}
                      </span>
                      <span class="truncate text-[11.5px] leading-snug text-[var(--text-secondary)]">
                        {item.blurb}
                      </span>
                    </span>

                    <span
                      aria-hidden="true"
                      class={cx(
                        "grid size-5 shrink-0 place-items-center rounded-full",
                        active
                          ? "bg-[var(--accent)] text-[var(--text-on-accent)]"
                          : "text-transparent",
                      )}
                    >
                      {active ? <Icon name="check" size={12} /> : null}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div class="mt-3 border-t border-[var(--border-subtle)] pt-2.5">
            <Link
              href="/cursors/"
              class="flex items-center justify-between gap-2 rounded-[var(--radius-md)] px-2.5 py-2 text-[12px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            >
              <span>Customize cursor</span>
              <span aria-hidden="true" class="font-mono text-[11px] text-[var(--text-tertiary)]">
                studio →
              </span>
            </Link>
          </div>
        </div>
      )}
    </div>
  );
});
