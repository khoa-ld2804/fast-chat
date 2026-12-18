import { $, component$, useOnDocument, useSignal, useVisibleTask$ } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx, focusRing } from "~/components/ui/cx";
import {
  SettingsControls,
  type SettingsControlGroup,
} from "~/components/settings/SettingsControls";

export { SettingsControls };

/** Search metadata for the compact popover's control groups. */
const SEARCHABLE_CONTROL_GROUPS: readonly {
  id: SettingsControlGroup;
  haystack: string;
}[] = (
  [
    {
      id: "theme",
      label: "Theme",
      keywords: ["theme", "palette", "color", "dark", "light", "notebook", "discord", "slack", "linear", "mono"],
    },
    {
      id: "shape",
      label: "Shape",
      keywords: ["corners", "radius", "sharp", "soft", "round"],
    },
    {
      id: "typography",
      label: "Typography",
      keywords: [
        "typography",
        "font",
        "font size",
        "text size",
        "message size",
        "interface size",
        "text density",
        "density",
        "spacing",
        "slider",
      ],
    },
    {
      id: "layout",
      label: "Layout",
      keywords: ["layout", "bubbles", "stream", "teams", "team", "message"],
    },
    {
      id: "composer",
      label: "Composer",
      keywords: ["enter", "send", "editor", "shortcut"],
    },
    {
      id: "bubbles",
      label: "Bubbles",
      keywords: ["bubble", "solid", "outline", "transparent", "none", "own", "other", "mine"],
    },
    {
      id: "language",
      label: "Language",
      keywords: ["language", "english", "vietnamese"],
    },
    {
      id: "timestamps",
      label: "Timestamps",
      keywords: ["time", "timestamp", "clock"],
    },
    {
      id: "motion",
      label: "Motion",
      keywords: ["reduce motion", "animation", "transition"],
    },
  ] as const
).map((entry) => ({
  id: entry.id,
  haystack: [entry.label, entry.id, ...entry.keywords].join(" ").toLowerCase(),
}));

function filterControlGroups(query: string): SettingsControlGroup[] {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  return SEARCHABLE_CONTROL_GROUPS.filter((entry) =>
    tokens.every((token) => entry.haystack.includes(token)),
  ).map((entry) => entry.id);
}

/**
 * Legacy gear popover for the lab routes and template gallery (Phase 2 will
 * point those at the full Settings modal). The live workspace uses the
 * two-pane SettingsDialog instead.
 */
export const SettingsMenu = component$(() => {
  const open = useSignal(false);
  const query = useSignal("");
  const rootRef = useSignal<HTMLDivElement>();
  const triggerRef = useSignal<HTMLButtonElement>();
  const panelRef = useSignal<HTMLDivElement>();
  const searchRef = useSignal<HTMLInputElement>();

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

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    if (!track(() => open.value)) {
      query.value = "";
      return;
    }
    (searchRef.value ?? panelRef.value)?.focus();
  });

  const trimmedQuery = query.value.trim();
  const searching = trimmedQuery.length > 0;
  const filteredGroups = searching ? filterControlGroups(query.value) : undefined;
  const noMatches = searching && filteredGroups?.length === 0;

  return (
    <div ref={rootRef} class="relative inline-block select-none">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open.value}
        aria-label="Settings: theme and preferences"
        title="Settings"
        onClick$={() => {
          open.value = !open.value;
        }}
        class={cx(
          "group inline-flex size-8 items-center justify-center rounded-full border transition-colors duration-150",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
          open.value
            ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
            : "border-[var(--border-subtle)] bg-[var(--surface-1)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
        )}
      >
        <Icon
          name="settings"
          size={15}
          class="transition-transform duration-300 ease-out group-hover:rotate-45"
        />
      </button>

      {open.value && (
        <div
          ref={panelRef}
          role="dialog"
          aria-label="Settings"
          tabIndex={-1}
          class="ui-pop-in absolute top-[calc(100%+8px)] right-0 z-50 max-h-[calc(100vh-84px)] w-[324px] max-w-[calc(100vw-24px)] overflow-y-auto rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface-1)] p-3.5 shadow-[var(--shadow-2)] focus:outline-none"
        >
          <div class="mb-3 flex items-baseline justify-between gap-2">
            <div>
              <span class="block font-mono text-[8.5px] font-semibold uppercase tracking-[0.16em] text-[var(--accent-text)]">
                Preferences · General
              </span>
              <span class="mt-1 block font-display text-[18px] font-bold leading-none tracking-[-0.03em] text-[var(--text-primary)]">
                Appearance &amp; behavior
              </span>
            </div>
            <button
              type="button"
              aria-label="Close settings"
              onClick$={() => {
                open.value = false;
                triggerRef.value?.focus();
              }}
              class="inline-flex size-6 items-center justify-center rounded-full text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            >
              <Icon name="x" size={13} />
            </button>
          </div>

          <div class="relative mb-3">
            <Icon
              name="search"
              size={13}
              class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)]"
            />
            <input
              ref={searchRef}
              type="text"
              inputMode="search"
              value={query.value}
              placeholder="Search settings"
              aria-label="Search settings"
              autoComplete="off"
              onInput$={(_, el) => {
                query.value = el.value;
              }}
              class={cx(
                "h-8 w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-0)] pl-8 pr-7 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] transition-colors duration-150 hover:border-[var(--border-strong)] focus:border-[var(--accent-border)]",
                focusRing,
              )}
            />
            {query.value ? (
              <button
                type="button"
                aria-label="Clear search"
                title="Clear search"
                onClick$={() => {
                  query.value = "";
                  searchRef.value?.focus();
                }}
                class="absolute right-1.5 top-1/2 inline-flex size-5 -translate-y-1/2 items-center justify-center rounded-full text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
              >
                <Icon name="x" size={11} />
              </button>
            ) : null}
          </div>

          {noMatches ? (
            <div class="flex flex-col items-start gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3 py-4 text-[12px] leading-relaxed text-[var(--text-tertiary)]">
              <span>No settings match “{trimmedQuery}”.</span>
              <button
                type="button"
                onClick$={() => {
                  query.value = "";
                  searchRef.value?.focus();
                }}
                class="font-medium text-[var(--accent-text)] underline decoration-[var(--accent-border)] underline-offset-2 hover:decoration-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
              >
                Clear search
              </button>
            </div>
          ) : (
            <SettingsControls compact groups={filteredGroups} />
          )}
        </div>
      )}
    </div>
  );
});

export default SettingsMenu;
