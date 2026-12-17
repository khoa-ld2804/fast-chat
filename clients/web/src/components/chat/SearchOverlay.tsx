import { $, component$, useComputed$, useOnDocument, useSignal, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import {
  Avatar,
  Kbd,
  cx,
  type ChatSearchResultView,
  type ChatUser,
  type SearchScope,
} from "./primitives";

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

const SUGGESTIONS = ["design tokens", "surface", "release"];

function Highlight({ text, terms }: { text: string; terms: string[] }) {
  if (terms.length === 0) return <>{text}</>;
  const stems = terms.flatMap((t) => (t.length > 3 && t.endsWith("s") ? [t, t.slice(0, -1)] : [t]));
  const escaped = stems.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const parts = text.split(new RegExp(`(${escaped})`, "gi"));
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <mark
            key={i}
            class="rounded-[3px] bg-[var(--accent-soft)] px-0.5 text-[var(--text-primary)] underline decoration-[var(--accent-border)] underline-offset-[3px]"
          >
            {part}
          </mark>
        ) : (
          part
        ),
      )}
    </>
  );
}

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

  useOnDocument(
    "keydown",
    $((e) => {
      if (e.key !== "Escape") return;
      if (!autoFocus && !panelRef.value?.contains(document.activeElement)) return;
      onClose$();
    }),
  );

  const count = filtered.value.length;
  const activeIdx = Math.min(selected.value, Math.max(0, count - 1));
  const trimmedQuery = query.trim();

  return (
    <div
      role="presentation"
      class="ui-overlay absolute inset-0 z-50 flex items-start justify-center bg-[var(--overlay,color-mix(in_srgb,var(--surface-0)_72%,transparent))] px-6 pt-[9vh] backdrop-blur-[3px] max-md:px-3 max-md:pb-[max(0.75rem,env(safe-area-inset-bottom))] max-md:pt-[max(0.75rem,env(safe-area-inset-top))]"
      onClick$={(e) => {
        if (e.target === e.currentTarget) onClose$();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Search messages"
        class="flex max-h-[min(640px,82%)] w-full max-w-[612px] flex-col overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border-strong)] bg-[var(--surface-1)] shadow-[var(--shadow-2)] max-md:max-h-full max-md:max-w-none max-md:rounded-[var(--radius-lg)]"
      >
        {/* Query */}
        <div
          class="shrink-0 border-b border-[var(--border-subtle)] px-5 pb-3.5 pt-4 max-md:px-4 max-md:pb-3 max-md:pt-3"
          style={{
            backgroundImage:
              "linear-gradient(140deg, color-mix(in oklab, var(--accent-soft) 62%, var(--surface-1)) 0%, var(--surface-1) 78%)",
          }}
        >
          <div class="flex items-center justify-between gap-3">
            <span class="font-mono text-[9px] font-semibold uppercase tracking-[0.2em] text-[var(--accent-text)]">
              Search the workspace
            </span>
            <span class="flex items-center gap-2">
              <Kbd class="max-md:hidden">Esc</Kbd>
              <button
                type="button"
                title="Close search"
                aria-label="Close search"
                onClick$={() => onClose$()}
                class="inline-flex size-7 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-2)] text-[var(--text-secondary)] transition-colors duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--surface-3)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] max-md:size-10"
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
                class="inline-flex size-6 shrink-0 items-center justify-center rounded-[5px] text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] max-md:size-10"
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
                  onClick$={() => {
                    onScopeChange$(s.id);
                    selected.value = 0;
                  }}
                  class={cx(
                    "-mb-px h-10 shrink-0 whitespace-nowrap border-b-2 font-mono text-[9.5px] uppercase tracking-[0.14em] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)] max-md:text-[9px]",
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
          <span class="inline-flex shrink-0 items-center rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-1 font-mono text-[9.5px] font-semibold uppercase tracking-[0.12em] tabular-nums text-[var(--accent-text)] max-md:px-2 max-md:text-[8.5px]">
            {String(count).padStart(2, "0")} {count === 1 ? "result" : "results"}
          </span>
        </div>

        {/* Results */}
        <div class="min-h-0 flex-1 overflow-y-auto p-2 [scrollbar-width:thin] max-md:p-1.5" role="listbox" aria-label="Search results">
          {scope === "files" ? (
            <div class="flex flex-col items-center justify-center px-8 py-12 text-center max-md:px-4 max-md:py-8">
              <span
                class="grid size-10 place-items-center rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
                aria-hidden="true"
              >
                <Icon name="file-text" size={18} />
              </span>
              <p class="mt-4 font-display text-[21px] font-semibold leading-tight tracking-[-0.03em] text-[var(--text-primary)] max-md:text-[18px]">
                File search is not part of this preview
              </p>
              <p class="mt-1.5 max-w-[36ch] text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                Switch back to Everything or Messages to search the conversation.
              </p>
            </div>
          ) : count === 0 ? (
            <div class="flex flex-col items-center justify-center px-8 py-10 text-center max-md:px-4 max-md:py-8">
              <span
                class="grid size-10 place-items-center rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
                aria-hidden="true"
              >
                <Icon name="search" size={18} />
              </span>
              <p class="mt-4 font-display text-[21px] font-semibold leading-tight tracking-[-0.03em] text-[var(--text-primary)] max-md:text-[18px]">
                {trimmedQuery ? `Nothing found for “${trimmedQuery}”` : "Nothing matches yet"}
              </p>
              <p class="mt-1.5 max-w-[38ch] text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                Try a channel name, a person, or a shorter phrase.
              </p>
              <div class="mt-4 flex flex-wrap items-center justify-center gap-1.5">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick$={() => {
                      onScopeChange$("all");
                      onQueryChange$(s);
                      selected.value = 0;
                      inputRef.value?.focus();
                    }}
                    class="h-7 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-0)] px-2.5 font-mono text-[10px] text-[var(--text-secondary)] transition-colors duration-150 hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] max-md:h-10 max-md:px-3.5 max-md:text-[11px]"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div class="space-y-px">
              {filtered.value.map((r, i) => {
                const author = users[r.authorId];
                const active = i === activeIdx;
                return (
                  <div
                    key={r.id}
                    role="option"
                    tabIndex={0}
                    aria-selected={active}
                    onMouseEnter$={() => (selected.value = i)}
                    onClick$={() => {
                      selected.value = i;
                      onSelectResult$(r);
                    }}
                    onKeyDown$={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        selected.value = i;
                        onSelectResult$(r);
                      }
                    }}
                    class={cx(
                      "relative flex w-full cursor-pointer items-start gap-3 rounded-[var(--radius-md)] px-3 py-3 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] max-md:gap-2.5 max-md:px-2.5 max-md:py-3",
                      active
                        ? "bg-[var(--surface-0)] shadow-[var(--shadow-1)] ring-1 ring-[var(--border-subtle)]"
                        : "hover:bg-[var(--surface-0)]",
                    )}
                  >
                    {active && (
                      <span
                        class="absolute left-0 top-1/2 h-6 w-[3px] -translate-y-1/2 rounded-r-full bg-[var(--accent)]"
                        aria-hidden="true"
                      />
                    )}
                    <Avatar name={author?.name ?? "Unknown"} tone={author?.tone} size={26} class="mt-0.5" />
                    <div class="min-w-0 flex-1">
                      <div class="flex items-baseline gap-2">
                        <span class="truncate text-[12.5px] font-semibold leading-tight text-[var(--text-primary)]">
                          {author?.name ?? "Unknown member"}
                        </span>
                        <span class="shrink-0 text-[var(--text-tertiary)]">·</span>
                        <span class="shrink-0 font-mono text-[9.5px] font-medium uppercase tracking-[0.1em] text-[var(--text-secondary)]">
                          {r.roomLabel}
                        </span>
                        <span class="ml-auto shrink-0 font-mono text-[9.5px] tabular-nums leading-tight text-[var(--text-secondary)]">
                          {r.time}
                        </span>
                      </div>
                      <p class="mt-1.5 line-clamp-2 text-[13px] leading-[1.6] text-[var(--text-primary)]">
                        <Highlight text={r.text} terms={terms.value} />
                      </p>
                    </div>
                    <Icon
                      name="chevron-right"
                      size={13}
                      class={cx(
                        "mt-1 shrink-0 text-[var(--text-tertiary)] transition-opacity duration-150",
                        active ? "opacity-100" : "opacity-0",
                      )}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div class="flex shrink-0 items-center justify-between gap-3 border-t border-[var(--border-subtle)] bg-[var(--surface-0)] px-5 py-2.5 max-md:px-4 max-md:py-2">
          <div class="flex items-center gap-4 font-mono text-[9px] uppercase tracking-[0.12em] text-[var(--text-secondary)] max-md:gap-3">
            <span class="flex items-center gap-1.5">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd>
              Move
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
          <span class="truncate font-mono text-[9px] font-semibold uppercase tracking-[0.12em] text-[var(--accent-text)]">
            {SCOPES.find((s) => s.id === scope)?.label ?? "Everything"}
          </span>
        </div>
      </div>
    </div>
  );
});
