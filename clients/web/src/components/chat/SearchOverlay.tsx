import {
  $,
  component$,
  useComputed$,
  useSignal,
  useTask$,
  useVisibleTask$,
  type QRL,
} from "@qwik.dev/core";
import { FADE_MS, prefersReducedMotion } from "~/components/settings/reduced-motion";
import { Icon } from "~/components/Icon";
import { GradientMark } from "~/components/ui/GradientMark";
import { focusRing } from "~/components/ui/cx";
import {
  filterByScope,
  isGlobalSearchScope,
  scopeCounts,
  SEARCH_SCOPES,
  searchLegacyResults,
  searchScopeLabel,
  tokenizeQuery,
  type GlobalSearchScope,
  type SearchResult,
} from "~/core/search";
import {
  Kbd,
  cx,
  type ChatSearchResultView,
  type ChatUser,
  type SearchScope,
} from "./primitives";
import { SearchResults } from "./workspace/search/SearchResults";
import { emitScopeChange, type ScopeChangeHandler } from "./workspace/search/scope";

export interface SearchOverlayProps {
  query: string;
  /** Legacy chat scope ("all" | "messages" | "files") or a global scope. */
  scope: SearchScope | GlobalSearchScope;
  /** Legacy preview message results; searched safely when `globalResults` is absent. */
  results?: ChatSearchResultView[];
  /** Pre-ranked unscoped results from the global search controller. */
  globalResults?: SearchResult[];
  users?: Record<string, ChatUser>;
  autoFocus?: boolean;
  /** Persisted recent queries supplied by the host/controller. */
  recentSearches?: string[];
  onQueryChange$: QRL<(query: string) => void>;
  onScopeChange$?: ScopeChangeHandler;
  onSelectResult$?: QRL<(result: SearchResult) => void>;
  onRecentPick$?: QRL<(query: string) => void>;
  onClearRecent$?: QRL<() => void>;
  onClose$?: QRL<() => void>;
}

export const SearchOverlay = component$<SearchOverlayProps>((props) => {
  const { autoFocus, onQueryChange$ } = props;
  const users = props.users ?? {};
  const queryValue = useComputed$(() => props.query);
  const currentScope = useComputed$<GlobalSearchScope>(() =>
    isGlobalSearchScope(props.scope) ? props.scope : "all",
  );

  const inputRef = useSignal<HTMLInputElement>();
  const panelRef = useSignal<HTMLDivElement>();
  const selected = useSignal(0);
  const firstFocus = useSignal(true);
  const closing = useSignal(false);
  const closeTimer = useSignal<number | null>(null);

  const close = $(() => {
    if (closing.value) return;
    if (prefersReducedMotion()) {
      props.onClose$?.();
      return;
    }
    closing.value = true;
    closeTimer.value = window.setTimeout(() => {
      closeTimer.value = null;
      props.onClose$?.();
    }, FADE_MS);
  });

  // Capture Escape before the workspace's global shortcut handler so the
  // overlay can play its fade-out before the host removes it.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    if (autoFocus) {
      inputRef.value?.focus();
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (!autoFocus && !panelRef.value?.contains(document.activeElement)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      close();
    };
    window.addEventListener("keydown", onKeyDown, true);
    cleanup(() => {
      window.removeEventListener("keydown", onKeyDown, true);
      if (closeTimer.value !== null) {
        window.clearTimeout(closeTimer.value);
        closeTimer.value = null;
      }
    });
  });

  const terms = useComputed$(() => tokenizeQuery(queryValue.value));
  const trimmedQuery = useComputed$(() => queryValue.value.trim());

  /** Unscoped, ranked results (global controller or legacy message array). */
  const allMatched = useComputed$(() => {
    const global = props.globalResults;
    if (global !== undefined) return global;
    if (queryValue.value.trim().length === 0) return [];
    return searchLegacyResults(props.results ?? [], queryValue.value, props.users ?? {});
  });

  const counts = useComputed$(() => scopeCounts(allMatched.value));
  const filtered = useComputed$(() => filterByScope(allMatched.value, currentScope.value));
  const count = useComputed$(() => filtered.value.length);
  const activeIdx = useComputed$(() =>
    Math.min(selected.value, Math.max(0, count.value - 1)),
  );

  // Keep selection reset whenever the query or scope changes.
  useTask$(({ track }) => {
    track(() => props.query);
    track(() => currentScope.value);
    selected.value = 0;
  });

  const pick = $((result: SearchResult, index: number) => {
    selected.value = index;
    props.onSelectResult$?.(result);
  });

  const hover = $((index: number) => {
    selected.value = index;
  });

  const selectScope = $((next: GlobalSearchScope) => {
    emitScopeChange(props.onScopeChange$, next);
    selected.value = 0;
    inputRef.value?.focus();
  });

  const pickSuggestion = $((term: string) => {
    selectScope("all");
    onQueryChange$(term);
  });

  const pickRecent = $((term: string) => {
    if (props.onRecentPick$) props.onRecentPick$(term);
    else pickSuggestion(term);
    selected.value = 0;
    inputRef.value?.focus();
  });

  return (
    <div
      role="presentation"
      data-search-overlay
      class={cx(
        "ui-overlay absolute inset-0 z-50 flex items-start justify-center bg-[var(--overlay,color-mix(in_srgb,var(--surface-0)_72%,transparent))] px-6 pt-[9vh] max-md:px-3 max-md:pb-[max(0.75rem,env(safe-area-inset-bottom))] max-md:pt-[max(0.75rem,env(safe-area-inset-top))]",
        closing.value && "ui-fade-out",
      )}
      onClick$={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Search the workspace"
        data-search-panel
        onKeyDown$={(e) => {
          if (e.key === "Tab") {
            // eslint-disable-next-line qwik/no-async-prevent-default
            e.preventDefault();
            const idx = SEARCH_SCOPES.findIndex((option) => option.id === currentScope.value);
            const next = SEARCH_SCOPES[(idx + 1) % SEARCH_SCOPES.length]!;
            selectScope(next.id);
            return;
          }
          if ((e.metaKey || e.ctrlKey) && /^[1-5]$/.test(e.key)) {
            // eslint-disable-next-line qwik/no-async-prevent-default
            e.preventDefault();
            const next = SEARCH_SCOPES[Number(e.key) - 1];
            if (next) selectScope(next.id);
          }
        }}
        class="flex max-h-[min(640px,82%)] w-full max-w-[612px] flex-col overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface-1)] shadow-[var(--shadow-2)] max-md:max-h-full max-md:max-w-none"
      >
        {/* Query */}
        <div class="shrink-0 border-b border-[var(--border-subtle)] px-5 pb-3.5 pt-4 max-md:px-4 max-md:pb-3 max-md:pt-3">
          <div class="flex items-center justify-between gap-3">
            <span class="inline-flex items-center gap-2 text-[11px] font-medium text-[var(--text-secondary)]">
              <GradientMark rule />
              Search the workspace
            </span>
            <span class="flex items-center gap-2">
              <Kbd class="max-md:hidden">Esc</Kbd>
              <button
                type="button"
                title="Close search"
                aria-label="Close search"
                onClick$={() => close()}
                class={`inline-flex size-7 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-2)] text-[var(--text-secondary)] transition-colors duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--surface-3)] hover:text-[var(--text-primary)] max-md:size-10 ${focusRing}`}
              >
                <Icon name="x" size={15} />
              </button>
            </span>
          </div>
          <div class="mt-2 flex items-center gap-3 max-md:gap-2">
            <Icon name="search" size={17} class="shrink-0 text-[var(--accent-text)]" />
            <input
              ref={inputRef}
              type="text"
              value={queryValue.value}
              placeholder="Search messages, files, people, rooms…"
              aria-label="Search the workspace"
              role="combobox"
              aria-expanded={trimmedQuery.value.length > 0 && count.value > 0}
              aria-controls={trimmedQuery.value.length > 0 && count.value > 0 ? "search-results" : undefined}
              aria-activedescendant={
                trimmedQuery.value.length > 0 && count.value > 0 ? `search-option-${activeIdx.value}` : undefined
              }
              aria-autocomplete="list"
              autoComplete="off"
              spellcheck={false}
              autoFocus={autoFocus}
              onFocus$={(_, el) => {
                if (firstFocus.value) {
                  firstFocus.value = false;
                  el.select();
                }
              }}
              onInput$={(_, el) => onQueryChange$(el.value)}
              onKeyDown$={(e) => {
                const list = filtered.value;
                const len = list.length;
                if (e.key === "ArrowDown") {
                  // eslint-disable-next-line qwik/no-async-prevent-default
                  e.preventDefault();
                  if (len > 0) selected.value = (activeIdx.value + 1) % len;
                } else if (e.key === "ArrowUp") {
                  // eslint-disable-next-line qwik/no-async-prevent-default
                  e.preventDefault();
                  if (len > 0) selected.value = (activeIdx.value - 1 + len) % len;
                } else if (e.key === "Enter") {
                  // eslint-disable-next-line qwik/no-async-prevent-default
                  e.preventDefault();
                  const item = list[activeIdx.value];
                  if (item) pick(item, activeIdx.value);
                }
              }}
              class="min-w-0 flex-1 bg-transparent font-display text-[24px] font-semibold leading-none tracking-[-0.035em] text-[var(--text-primary)] placeholder:font-sans placeholder:text-[16px] placeholder:font-normal placeholder:tracking-normal placeholder:text-[var(--text-tertiary)] focus:outline-none max-md:text-[17px]"
            />
            {queryValue.value.length > 0 && (
              <button
                type="button"
                title="Clear search"
                aria-label="Clear search"
                onClick$={() => {
                  onQueryChange$("");
                  selected.value = 0;
                  inputRef.value?.focus();
                }}
                class={`inline-flex size-6 shrink-0 items-center justify-center rounded-full text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] max-md:size-10 ${focusRing}`}
              >
                <Icon name="x" size={13} />
              </button>
            )}
          </div>
        </div>

        {/* Scopes */}
        <div class="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--surface-1)] px-5 max-md:px-4">
          <div
            class="flex items-center gap-5 max-md:min-w-0 max-md:flex-1 max-md:gap-4 max-md:overflow-x-auto max-md:[scrollbar-width:none]"
            role="tablist"
            aria-label="Search scope"
          >
            {SEARCH_SCOPES.map((scopeOption, index) => {
              const active = currentScope.value === scopeOption.id;
              return (
                <button
                  key={scopeOption.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-keyshortcuts={`${index + 1}`}
                  title={`${scopeOption.hint} (Tab or Ctrl/⌘ ${index + 1})`}
                  data-search-scope={scopeOption.id}
                  onClick$={() => selectScope(scopeOption.id)}
                  class={cx(
                    "-mb-px inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 text-[12px] font-medium transition-colors duration-150 max-md:text-[11.5px]",
                    focusRing,
                    active
                      ? "border-[var(--accent)] font-semibold text-[var(--text-primary)]"
                      : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                  )}
                >
                  {scopeOption.label}
                  {trimmedQuery.value.length > 0 ? (
                    <span
                      data-search-scope-count={scopeOption.id}
                      class={cx(
                        "font-mono text-[9.5px] font-medium tabular-nums",
                        active ? "text-[var(--accent-text)]" : "text-[var(--text-tertiary)]",
                      )}
                    >
                      {counts.value[scopeOption.id]}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
          {trimmedQuery.value.length > 0 ? (
            <span
              data-search-count
              class="inline-flex h-5 shrink-0 items-center rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 text-[10.5px] font-medium tabular-nums text-[var(--accent-text)] max-sm:hidden"
            >
              {count.value} {count.value === 1 ? "result" : "results"}
            </span>
          ) : null}
        </div>

        {/* Results */}
        <SearchResults
          scope={currentScope.value}
          results={filtered.value}
          terms={terms.value}
          trimmedQuery={trimmedQuery.value}
          activeIdx={activeIdx.value}
          users={users}
          recentSearches={props.recentSearches}
          onHover$={hover}
          onPick$={pick}
          onSuggestion$={pickSuggestion}
          onRecentPick$={pickRecent}
          onClearRecent$={props.onClearRecent$}
          onScopeSelect$={selectScope}
        />

        {/* Footer */}
        <div class="flex shrink-0 items-center justify-between gap-3 border-t border-[var(--border-subtle)] bg-[var(--surface-0)] px-5 py-2.5 max-md:px-4 max-md:py-2">
          <div class="flex items-center gap-3 text-[11px] text-[var(--text-secondary)] max-md:gap-2.5">
            <span class="flex items-center gap-1.5">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd>
              <span class="max-sm:hidden">Move</span>
            </span>
            <span class="flex items-center gap-1.5">
              <Kbd>Tab</Kbd>
              <span class="max-sm:hidden">Scope</span>
            </span>
            <span class="flex items-center gap-1.5">
              <Kbd>↵</Kbd>
              Open
            </span>
            <span class="hidden items-center gap-1.5 sm:flex">
              <Kbd>Esc</Kbd>
              Close
            </span>
          </div>
          <span
            data-search-scope-pill
            class="inline-flex h-5 shrink-0 items-center rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 text-[10.5px] font-medium text-[var(--accent-text)]"
          >
            {searchScopeLabel(currentScope.value)}
          </span>
        </div>
      </div>
    </div>
  );
});
