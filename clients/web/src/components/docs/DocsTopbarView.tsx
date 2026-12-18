import { $, component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { GradientMark } from "~/components/ui/GradientMark";
import { cx, focusRing } from "~/components/ui/cx";
import type { EffectiveTheme, ThemeMode } from "~/core/appearance/theme";
import { DocsSearchPanel, kbdClass, type DocsSearchPanelProps } from "./DocsSearchPanel";

export interface DocsTopbarViewProps {
  onOpenDrawer$: QRL<() => void>;
  effectiveMode: EffectiveTheme;
  onSetMode$: QRL<(mode: ThemeMode) => void>;
  query: string;
  results: DocsSearchPanelProps["results"];
  searchOpen: boolean;
  onQueryChange$: QRL<(value: string) => void>;
  onFocusSearch$: QRL<() => void>;
  onOpenSearch$: QRL<() => void>;
  onCloseSearch$: QRL<() => void>;
}

const toggleButtonBase =
  "inline-flex h-7 items-center justify-center gap-1 rounded-full px-2 text-[11px] leading-none font-medium max-sm:size-8 max-sm:px-0";
const activeToggle = "bg-[var(--surface-0)] text-[var(--text-primary)] shadow-[var(--shadow-1)]";
const idleToggle = "text-[var(--text-tertiary)] hover:text-[var(--text-primary)]";

/** Presentational docs topbar: theme toggle, search UI and drawer trigger. */
export const DocsTopbarView = component$<DocsTopbarViewProps>((props) => {
  const onSearchInput = $((event: Event) => {
    void props.onQueryChange$((event.target as HTMLInputElement).value);
  });

  return (
    <header
      id="docs-topbar"
      class="sticky top-0 z-40 border-b border-[var(--border-subtle)] bg-[var(--surface-0)]"
    >
      <div class="flex h-14 w-full items-center gap-2 px-3 sm:h-16 sm:gap-3 sm:px-5 lg:px-6">
        <button
          type="button"
          aria-label="Open docs navigation"
          onClick$={() => props.onOpenDrawer$()}
          class={cx(
            "inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-1)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] lg:hidden",
            focusRing,
          )}
        >
          <Icon name="menu" size={16} />
        </button>

        <a
          href="/docs/"
          aria-label="Chat docs home"
          class={cx("flex min-w-0 items-center gap-2.5 rounded-full py-1 pr-1 pl-1.5", focusRing)}
        >
          <GradientMark />
          <span class="font-display text-[20px] leading-none font-extrabold tracking-[-0.05em] text-[var(--text-primary)] sm:text-[23px]">
            Chat docs
          </span>
        </a>

        <span class="hidden h-4 w-px bg-[var(--border-strong)] lg:block" aria-hidden="true" />

        <div class="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
          <div class="relative hidden md:block">
            <label class="flex h-9 w-[196px] items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-1)] pr-2 pl-3 transition-colors duration-150 focus-within:border-[var(--accent-border)] lg:w-[250px]">
              <Icon name="search" size={14} class="shrink-0 text-[var(--text-tertiary)]" />
              <input
                data-docs-search-input="desktop"
                type="search"
                value={props.query}
                placeholder="Search docs"
                aria-label="Search docs"
                autoComplete="off"
                spellcheck={false}
                onInput$={onSearchInput}
                onFocus$={() => props.onFocusSearch$()}
                class="docs-search-input min-w-0 flex-1 bg-transparent text-[12.5px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)]"
              />
              <kbd class={cx(kbdClass, "hidden shrink-0 lg:inline-flex")}>⌘K</kbd>
            </label>
          </div>

          <div
            role="group"
            aria-label="Color mode"
            class="inline-flex h-9 shrink-0 items-center gap-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-1)] p-1"
          >
            <button
              type="button"
              aria-label="Light theme"
              aria-pressed={props.effectiveMode === "light"}
              title="Light theme"
              onClick$={() => props.onSetMode$("light")}
              class={cx(
                toggleButtonBase,
                props.effectiveMode === "light" ? activeToggle : idleToggle,
                focusRing,
              )}
            >
              <Icon name="sun" size={13} />
              <span class="hidden sm:inline">Light</span>
            </button>
            <button
              type="button"
              aria-label="Dark theme"
              aria-pressed={props.effectiveMode === "dark"}
              title="Dark theme"
              onClick$={() => props.onSetMode$("dark")}
              class={cx(
                toggleButtonBase,
                props.effectiveMode === "dark" ? activeToggle : idleToggle,
                focusRing,
              )}
            >
              <Icon name="moon" size={13} />
              <span class="hidden sm:inline">Dark</span>
            </button>
          </div>

          <a
            href="/"
            class={cx(
              "hidden items-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-1)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] hover:border-[var(--accent-border)] hover:text-[var(--accent-text)] lg:inline-flex",
              focusRing,
            )}
          >
            Preview
          </a>
        </div>
      </div>

      <div class="border-t border-[var(--border-subtle)] px-3 py-2 md:hidden">
        <button
          type="button"
          aria-label="Search docs"
          onClick$={() => props.onOpenSearch$()}
          class={cx(
            "flex h-9 w-full items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-1)] px-3 text-left text-[12.5px] text-[var(--text-tertiary)]",
            focusRing,
          )}
        >
          <Icon name="search" size={14} class="shrink-0" />
          <span class="min-w-0 flex-1 truncate">Search docs</span>
        </button>
      </div>

      {props.searchOpen ? (
        <div
          role="dialog"
          aria-label="Search docs"
          class="absolute top-full right-3 left-3 z-50 mt-2 overflow-hidden rounded-[var(--radius-2xl)] border border-[var(--border-strong)] bg-[var(--surface-1)] shadow-[var(--shadow-2)] md:left-auto md:w-[440px]"
        >
          <div class="flex items-center gap-2 border-b border-[var(--border-subtle)] px-3 py-2 md:hidden">
            <Icon name="search" size={14} class="shrink-0 text-[var(--text-tertiary)]" />
            <input
              data-docs-search-input="mobile"
              type="search"
              value={props.query}
              placeholder="Search docs"
              aria-label="Search docs"
              autoComplete="off"
              spellcheck={false}
              onInput$={onSearchInput}
              class="docs-search-input min-w-0 flex-1 bg-transparent text-[13px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)]"
            />
            <button
              type="button"
              aria-label="Close search"
              onClick$={() => props.onCloseSearch$()}
              class={cx(
                "inline-flex size-8 shrink-0 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
                focusRing,
              )}
            >
              <Icon name="x" size={15} />
            </button>
          </div>

          <DocsSearchPanel query={props.query} results={props.results} onSelect$={props.onCloseSearch$} />
        </div>
      ) : null}
    </header>
  );
});
