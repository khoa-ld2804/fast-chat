import {
  $,
  component$,
  useComputed$,
  useSignal,
  useVisibleTask$,
  type QRL,
} from "@qwik.dev/core";
import { FADE_MS, prefersReducedMotion } from "~/components/settings/reduced-motion";
import { Icon } from "~/components/Icon";
import { GradientMark } from "~/components/ui/GradientMark";
import { focusRing } from "~/components/ui/cx";
import {
  Kbd,
  cx,
  type ChatSearchResultView,
  type ChatUser,
  type SearchScope,
} from "./primitives";
import { SearchResults } from "./workspace/search/SearchResults";

export interface SearchOverlayProps {
  query: string;
  scope: SearchScope;
  results: ChatSearchResultView[];
  users: Record<string, ChatUser>;
  autoFocus?: boolean;
  onQueryChange$: QRL<(query: string) => void>;
  onScopeChange$: QRL<(scope: SearchScope) => void>;
  onSelectResult$: QRL<(result: ChatSearchResultView) => void>;
  onClose$: QRL<() => void>;
}

const SCOPES: Array<{ id: SearchScope; label: string }> = [
  { id: "all", label: "Everything" },
  { id: "messages", label: "Messages" },
  { id: "files", label: "Files" },
];

export const SearchOverlay = component$<SearchOverlayProps>((props) => {
  const {
    query,
    scope,
    results: allResults,
    users,
    autoFocus,
    onQueryChange$,
    onScopeChange$,
    onSelectResult$,
    onClose$,
  } = props;
  const inputRef = useSignal<HTMLInputElement>();
  const panelRef = useSignal<HTMLDivElement>();
  const selected = useSignal(0);
  const firstFocus = useSignal(true);
  const closing = useSignal(false);
  const closeTimer = useSignal<number | null>(null);

  const close = $(() => {
    if (closing.value) return;
    if (prefersReducedMotion()) {
      onClose$();
      return;
    }
    closing.value = true;
    closeTimer.value = window.setTimeout(() => {
      closeTimer.value = null;
      onClose$();
    }, FADE_MS);
  });

  // Capture Escape before the workspace's global shortcut handler so the
  // overlay can play its fade-out before the host removes it.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    if (props.autoFocus) {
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

  const terms = useComputed$(() =>
    query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean),
  );

  const matched = useComputed$(() => {
    const q = terms.value;
    if (q.length === 0) return allResults;
    const haystack = (r: ChatSearchResultView) =>
      [r.text, r.roomLabel, users[r.authorId]?.name ?? "", users[r.authorId]?.handle ?? ""]
        .join(" ")
        .toLowerCase();
    const strict = allResults.filter((r) => q.every((term) => haystack(r).includes(term)));
    if (strict.length > 0) return strict;
    const partial = allResults.filter((r) => q.some((term) => haystack(r).includes(term)));
    return partial.length > 0 ? partial : allResults;
  });

  const filtered = useComputed$(() => (scope === "files" ? [] : matched.value));

  const pick = $((result: ChatSearchResultView, index: number) => {
    selected.value = index;
    onSelectResult$(result);
  });

  const hover = $((index: number) => {
    selected.value = index;
  });

  const pickSuggestion = $((term: string) => {
    onScopeChange$("all");
    onQueryChange$(term);
    selected.value = 0;
    inputRef.value?.focus();
  });

  const count = filtered.value.length;
  const activeIdx = Math.min(selected.value, Math.max(0, count - 1));
  const trimmedQuery = query.trim();

  return (
    <div
      role="presentation"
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
        aria-label="Search messages"
        onKeyDown$={(e) => {
          if (e.key === "Tab") {
            e.preventDefault();
            const idx = SCOPES.findIndex((s) => s.id === props.scope);
            const next = SCOPES[(idx + 1) % SCOPES.length]!;
            onScopeChange$(next.id);
            selected.value = 0;
            return;
          }
          if ((e.metaKey || e.ctrlKey) && /^[1-3]$/.test(e.key)) {
            e.preventDefault();
            const next = SCOPES[Number(e.key) - 1];
            if (next) {
              onScopeChange$(next.id);
              selected.value = 0;
            }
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
                onClick$={() => onClose$()}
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
              value={query}
              placeholder="Search messages, people, files…"
              aria-label="Search messages"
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
                const max = Math.max(0, list.length - 1);
                const cur = Math.min(selected.value, max);
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  selected.value = Math.min(cur + 1, max);
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  selected.value = Math.max(0, cur - 1);
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  const item = list[cur];
                  if (item) onSelectResult$(item);
                }
              }}
              class="min-w-0 flex-1 bg-transparent font-display text-[24px] font-semibold leading-none tracking-[-0.035em] text-[var(--text-primary)] placeholder:font-sans placeholder:text-[16px] placeholder:font-normal placeholder:tracking-normal placeholder:text-[var(--text-tertiary)] focus:outline-none max-md:text-[17px]"
            />
            {query.length > 0 && (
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
          <div class="flex items-center gap-5 max-md:min-w-0 max-md:flex-1 max-md:gap-4 max-md:overflow-x-auto max-md:[scrollbar-width:none]" role="tablist" aria-label="Search scope">
            {SCOPES.map((s) => {
              const active = scope === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-keyshortcuts={`${SCOPES.indexOf(s) + 1}`}
                  title={`${s.label} (Tab or Ctrl/⌘ ${SCOPES.indexOf(s) + 1})`}
                  data-search-scope={s.id}
                  onClick$={() => {
                    onScopeChange$(s.id);
                    selected.value = 0;
                  }}
                  class={cx(
                    "-mb-px inline-flex h-10 shrink-0 items-center whitespace-nowrap border-b-2 text-[12px] font-medium transition-colors duration-150 max-md:text-[11.5px]",
                    focusRing,
                    active
                      ? "border-[var(--accent)] font-semibold text-[var(--text-primary)]"
                      : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                  )}
                >
                  {s.label}
                </button>
              );
            })}
          </div>
          <span class="inline-flex h-5 shrink-0 items-center rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 text-[10.5px] font-medium tabular-nums text-[var(--accent-text)] max-md:px-1.5">
            {count} {count === 1 ? "result" : "results"}
          </span>
        </div>

        {/* Results */}
        <SearchResults
          scope={scope}
          results={filtered.value}
          terms={terms.value}
          trimmedQuery={trimmedQuery}
          activeIdx={activeIdx}
          users={users}
          onHover$={hover}
          onPick$={pick}
          onSuggestion$={pickSuggestion}
        />

        {/* Footer */}
        <div class="flex shrink-0 items-center justify-between gap-3 border-t border-[var(--border-subtle)] bg-[var(--surface-0)] px-5 py-2.5 max-md:px-4 max-md:py-2">
          <div class="flex items-center gap-3 text-[11px] text-[var(--text-secondary)] max-md:gap-2.5">
            <span class="flex items-center gap-1.5">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd>
              Move
            </span>
            <span class="flex items-center gap-1.5">
              <Kbd>Tab</Kbd>
              Scope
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
          <span class="inline-flex h-5 shrink-0 items-center rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 text-[10.5px] font-medium text-[var(--accent-text)]">
            {SCOPES.find((s) => s.id === scope)?.label ?? "Everything"}
          </span>
        </div>
      </div>
    </div>
  );
});
