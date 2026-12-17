import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { focusRing } from "~/components/ui/cx";
import {
  Avatar,
  cx,
  type ChatSearchResultView,
  type ChatUser,
  type SearchScope,
} from "../../primitives";

export interface SearchResultsProps {
  scope: SearchScope;
  results: ChatSearchResultView[];
  terms: string[];
  trimmedQuery: string;
  activeIdx: number;
  users: Record<string, ChatUser>;
  onHover$: QRL<(index: number) => void>;
  onPick$: QRL<(result: ChatSearchResultView, index: number) => void>;
  onSuggestion$: QRL<(term: string) => void>;
}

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
            class="rounded-[var(--radius-sm)] bg-[var(--accent-soft)] px-0.5 text-[var(--text-primary)] underline decoration-[var(--accent-border)] underline-offset-[3px]"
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

export const SearchResults = component$<SearchResultsProps>((props) => {
  const { scope, results, terms, activeIdx, onHover$, onPick$, onSuggestion$ } = props;
  const count = results.length;

  return (
    <div
      class="min-h-0 flex-1 overflow-y-auto p-2 [scrollbar-width:thin] max-md:p-1.5"
      role="listbox"
      aria-label="Search results"
    >
      {scope === "files" ? (
        <div class="flex flex-col items-center justify-center px-8 py-12 text-center max-md:px-4 max-md:py-8">
          <span
            class="grid size-10 place-items-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-0)] text-[var(--accent-text)]"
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
            class="grid size-10 place-items-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-0)] text-[var(--accent-text)]"
            aria-hidden="true"
          >
            <Icon name="search" size={18} />
          </span>
          <p class="mt-4 font-display text-[21px] font-semibold leading-tight tracking-[-0.03em] text-[var(--text-primary)] max-md:text-[18px]">
            {props.trimmedQuery ? `Nothing found for “${props.trimmedQuery}”` : "Nothing matches yet"}
          </p>
          <p class="mt-1.5 max-w-[38ch] text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
            Try a channel name, a person, or a shorter phrase.
          </p>
          <div class="mt-4 flex flex-wrap items-center justify-center gap-1.5">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                onClick$={() => onSuggestion$(s)}
                class="h-7 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3 text-[11.5px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] max-md:h-10 max-md:px-3.5 max-md:text-[12px]"
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div class="space-y-px">
          {results.map((r, i) => {
            const author = props.users[r.authorId];
            const active = i === activeIdx;
            return (
              <div
                key={r.id}
                role="option"
                tabIndex={0}
                aria-selected={active}
                onMouseEnter$={() => onHover$(i)}
                onClick$={() => onPick$(r, i)}
                onKeyDown$={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onPick$(r, i);
                  }
                }}
                class={cx(
                  `relative flex w-full cursor-pointer items-start gap-3 rounded-[var(--radius-md)] px-3 py-3 text-left transition-colors duration-150 max-md:gap-2.5 max-md:px-2.5 max-md:py-3 ${focusRing}`,
                  active
                    ? "bg-[var(--surface-0)] ring-1 ring-[var(--border-subtle)]"
                    : "hover:bg-[var(--surface-0)]",
                )}
              >
                <Avatar name={author?.name ?? "Unknown"} tone={author?.tone} size={26} class="mt-0.5" />
                <div class="min-w-0 flex-1">
                  <div class="flex items-baseline gap-2">
                    <span class="truncate text-[12.5px] font-semibold leading-tight text-[var(--text-primary)]">
                      {author?.name ?? "Unknown member"}
                    </span>
                    <span class="shrink-0 text-[11px] font-medium text-[var(--text-secondary)]">
                      {r.roomLabel}
                    </span>
                    <span class="ml-auto shrink-0 font-mono text-[9.5px] tabular-nums leading-tight text-[var(--text-secondary)]">
                      {r.time}
                    </span>
                  </div>
                  <p class="mt-1.5 line-clamp-2 text-[13px] leading-[1.6] text-[var(--text-primary)]">
                    <Highlight text={r.text} terms={terms} />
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
  );
});
