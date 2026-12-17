import {
  $,
  component$,
  useComputed$,
  useOnDocument,
  useSignal,
  useVisibleTask$,
  type QRL,
} from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { GradientMark } from "~/components/ui/GradientMark";
import { cx, focusRing } from "~/components/ui/cx";
import { searchDocs } from "~/lib/docs";
import { useThemeController } from "~/lib/theme";
import { DocsSearchPanel, kbdClass } from "./DocsSearchPanel";

export interface DocsTopbarProps {
  onOpenDrawer$: QRL<() => void>;
}

export const DocsTopbar = component$<DocsTopbarProps>((props) => {
  const headerRef = useSignal<HTMLElement>();
  const desktopInputRef = useSignal<HTMLInputElement>();
  const mobileInputRef = useSignal<HTMLInputElement>();
  const query = useSignal("");
  const searchOpen = useSignal(false);
  const { effectiveMode, setMode } = useThemeController();

  const results = useComputed$(() => searchDocs(query.value));

  const focusSearchInput = $(() => {
    const isDesktop = window.matchMedia("(min-width: 768px)").matches;
    const input = isDesktop ? desktopInputRef.value : mobileInputRef.value;
    input?.focus();
    input?.select();
  });

  const openSearch = $(() => {
    searchOpen.value = true;
  });

  const closeSearch = $(() => {
    searchOpen.value = false;
  });

  useVisibleTask$(({ track }) => {
    track(() => searchOpen.value);
    if (!searchOpen.value) return;
    const frame = requestAnimationFrame(() => {
      const isDesktop = window.matchMedia("(min-width: 768px)").matches;
      const input = isDesktop ? desktopInputRef.value : mobileInputRef.value;
      input?.focus();
      input?.select();
    });
    return () => cancelAnimationFrame(frame);
  });

  useOnDocument(
    "keydown",
    $((event) => {
      const key = event.key.toLowerCase();
      if ((event.metaKey || event.ctrlKey) && key === "k") {
        event.preventDefault();
        if (searchOpen.value) void focusSearchInput();
        else searchOpen.value = true;
        return;
      }
      if (event.key === "Escape" && searchOpen.value) {
        searchOpen.value = false;
        desktopInputRef.value?.blur();
        mobileInputRef.value?.blur();
      }
    }),
  );

  useOnDocument(
    "pointerdown",
    $((event) => {
      if (!searchOpen.value) return;
      const root = headerRef.value;
      const target = event.target;
      if (root && target instanceof Node && !root.contains(target)) {
        searchOpen.value = false;
      }
    }),
  );

  const onSearchInput = $((event: Event) => {
    query.value = (event.target as HTMLInputElement).value;
    searchOpen.value = true;
  });

  const toggleButtonBase =
    "inline-flex h-7 items-center justify-center gap-1 rounded-full px-2 text-[11px] leading-none font-medium max-sm:size-8 max-sm:px-0";
  const activeToggle = "bg-[var(--surface-0)] text-[var(--text-primary)] shadow-[var(--shadow-1)]";
  const idleToggle = "text-[var(--text-tertiary)] hover:text-[var(--text-primary)]";

  return (
    <header
      ref={headerRef}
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
                ref={desktopInputRef}
                type="search"
                value={query.value}
                placeholder="Search docs"
                aria-label="Search docs"
                autoComplete="off"
                spellcheck={false}
                onInput$={onSearchInput}
                onFocus$={() => {
                  searchOpen.value = true;
                }}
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
              aria-pressed={effectiveMode.value === "light"}
              title="Light theme"
              onClick$={() => setMode("light")}
              class={cx(
                toggleButtonBase,
                effectiveMode.value === "light" ? activeToggle : idleToggle,
                focusRing,
              )}
            >
              <Icon name="sun" size={13} />
              <span class="hidden sm:inline">Light</span>
            </button>
            <button
              type="button"
              aria-label="Dark theme"
              aria-pressed={effectiveMode.value === "dark"}
              title="Dark theme"
              onClick$={() => setMode("dark")}
              class={cx(
                toggleButtonBase,
                effectiveMode.value === "dark" ? activeToggle : idleToggle,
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
          onClick$={openSearch}
          class={cx(
            "flex h-9 w-full items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-1)] px-3 text-left text-[12.5px] text-[var(--text-tertiary)]",
            focusRing,
          )}
        >
          <Icon name="search" size={14} class="shrink-0" />
          <span class="min-w-0 flex-1 truncate">Search docs</span>
        </button>
      </div>

      {searchOpen.value ? (
        <div
          role="dialog"
          aria-label="Search docs"
          class="absolute top-full right-3 left-3 z-50 mt-2 overflow-hidden rounded-[var(--radius-2xl)] border border-[var(--border-strong)] bg-[var(--surface-1)] shadow-[var(--shadow-2)] md:left-auto md:w-[440px]"
        >
          <div class="flex items-center gap-2 border-b border-[var(--border-subtle)] px-3 py-2 md:hidden">
            <Icon name="search" size={14} class="shrink-0 text-[var(--text-tertiary)]" />
            <input
              ref={mobileInputRef}
              type="search"
              value={query.value}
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
              onClick$={closeSearch}
              class={cx(
                "inline-flex size-8 shrink-0 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
                focusRing,
              )}
            >
              <Icon name="x" size={15} />
            </button>
          </div>

          <DocsSearchPanel query={query.value} results={results.value} onSelect$={closeSearch} />
        </div>
      ) : null}
    </header>
  );
});
