import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { focusRing } from "~/components/ui/cx";
import {
  searchScopeLabel,
  type GlobalSearchScope,
  type SearchKind,
  type SearchResult,
} from "~/core/search";
import {
  Avatar,
  cx,
  type ChatUser,
  type IconName,
} from "../../primitives";
import { HighlightText } from "./HighlightText";
import { emitScopeChange, type ScopeChangeHandler } from "./scope";

export interface SearchResultsProps {
  scope: GlobalSearchScope;
  results: readonly SearchResult[];
  terms: readonly string[];
  trimmedQuery: string;
  activeIdx: number;
  users: Record<string, ChatUser>;
  recentSearches?: readonly string[];
  onHover$: QRL<(index: number) => void>;
  onPick$: QRL<(result: SearchResult, index: number) => void>;
  onSuggestion$: QRL<(query: string) => void>;
  onRecentPick$?: QRL<(query: string) => void>;
  onClearRecent$?: QRL<() => void>;
  onScopeSelect$?: ScopeChangeHandler;
}

const SUGGESTIONS_BY_SCOPE: Partial<Record<GlobalSearchScope, readonly string[]>> = {
  files: ["contrast audit", "motion study", "launch brief"],
  people: ["Maya Chen", "Jonas Berg", "Priya Nair"],
  rooms: ["design", "engineering", "releases"],
  messages: ["design tokens", "surface", "release"],
  all: ["design tokens", "surface", "release"],
};

function suggestionsFor(scope: GlobalSearchScope): readonly string[] {
  return SUGGESTIONS_BY_SCOPE[scope] ?? SUGGESTIONS_BY_SCOPE.all ?? [];
}

function fileIcon(result: SearchResult): IconName {
  if (result.fileKind === "image") return "image";
  if (result.fileKind === "voice") return "mic";
  return "paperclip";
}

function roomIcon(result: SearchResult): IconName {
  switch (result.roomKind) {
    case "voice":
      return "volume-2";
    case "dm":
      return "at-sign";
    case "forum":
      return "message-square";
    case "document":
      return "file-text";
    default:
      return "hash";
  }
}

function tileIcon(kind: SearchKind, result: SearchResult): IconName {
  switch (kind) {
    case "file":
      return fileIcon(result);
    case "document":
      return "file-text";
    case "forum-post":
      return "message-square";
    case "room":
      return roomIcon(result);
    default:
      return "search";
  }
}

function hasAvatar(kind: SearchKind): boolean {
  return kind === "message" || kind === "forum-comment" || kind === "person";
}

interface SearchRowProps {
  result: SearchResult;
  index: number;
  active: boolean;
  terms: readonly string[];
  users: Record<string, ChatUser>;
  onHover$: QRL<(index: number) => void>;
  onPick$: QRL<(result: SearchResult, index: number) => void>;
}

const SearchRow = component$<SearchRowProps>((props) => {
  const { result, index, active, users, terms } = props;
  const author = result.authorId ? users[result.authorId] : undefined;
  return (
    <div
      id={`search-option-${index}`}
      role="option"
      aria-selected={active}
      data-search-kind={result.kind}
      data-search-id={result.id}
      onMouseEnter$={() => props.onHover$(index)}
      onClick$={() => props.onPick$(result, index)}
      class={cx(
        `relative flex w-full cursor-pointer items-start gap-3 rounded-[var(--radius-md)] px-3 py-2.5 text-left transition-colors duration-150 max-md:gap-2.5 max-md:px-2.5 max-md:py-3 ${focusRing}`,
        active
          ? "bg-[var(--surface-0)] ring-1 ring-[var(--border-subtle)]"
          : "hover:bg-[var(--surface-0)]",
      )}
    >
      {hasAvatar(result.kind) ? (
        <Avatar
          name={author?.name ?? result.authorName ?? result.title}
          tone={author?.tone}
          size={28}
          presence={result.kind === "person" ? (author?.presence ?? "offline") : undefined}
          class="mt-0.5"
        />
      ) : (
        <span
          class="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-0)] text-[var(--text-secondary)]"
          aria-hidden="true"
        >
          <Icon name={tileIcon(result.kind, result)} size={13} />
        </span>
      )}
      <div class="min-w-0 flex-1">
        <div class="flex items-baseline gap-2">
          <span class="min-w-0 truncate text-[12.5px] font-semibold leading-tight text-[var(--text-primary)]">
            <HighlightText text={result.title} terms={terms} />
          </span>
          {result.meta ? (
            <span class="min-w-0 shrink truncate text-[11px] font-medium leading-tight text-[var(--text-secondary)]">
              {result.meta}
            </span>
          ) : null}
          {result.time ? (
            <span class="ml-auto shrink-0 font-mono text-[9.5px] leading-tight tabular-nums text-[var(--text-secondary)]">
              {result.time}
            </span>
          ) : null}
        </div>
        {result.snippet ? (
          <p class="mt-1 line-clamp-2 text-[13px] leading-[1.6] text-[var(--text-primary)]">
            <HighlightText text={result.snippet} terms={terms} />
          </p>
        ) : null}
        {result.tags && result.tags.length > 0 && result.kind === "forum-post" ? (
          <div class="mt-1.5 flex flex-wrap gap-1">
            {result.tags.slice(0, 4).map((tag) => (
              <span
                key={tag}
                class="rounded-full border border-[var(--border-subtle)] bg-[var(--surface-0)] px-2 py-0.5 text-[10px] font-medium leading-tight text-[var(--text-secondary)]"
              >
                {tag}
              </span>
            ))}
          </div>
        ) : null}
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
});

interface SuggestionChipsProps {
  scope: GlobalSearchScope;
  onSuggestion$: QRL<(query: string) => void>;
}

const SuggestionChips = component$<SuggestionChipsProps>((props) => (
  <div class="mt-4 flex flex-wrap items-center justify-center gap-1.5">
    {suggestionsFor(props.scope).map((suggestion) => (
      <button
        key={suggestion}
        type="button"
        onClick$={() => props.onSuggestion$(suggestion)}
        class="h-7 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3 text-[11.5px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] max-md:h-10 max-md:px-3.5 max-md:text-[12px]"
      >
        {suggestion}
      </button>
    ))}
  </div>
));

/** Shared empty-state markup for no-query onboarding and no-match results. */
export const SearchEmpty = component$<{
  title: string;
  description: string;
  scope: GlobalSearchScope;
  resetScope?: boolean;
  onSuggestion$: QRL<(query: string) => void>;
  onScopeSelect$?: ScopeChangeHandler;
}>((props) => (
  <div class="flex flex-col items-center justify-center px-8 py-10 text-center max-md:px-4 max-md:py-8">
    <span
      class="grid size-10 place-items-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-0)] text-[var(--accent-text)]"
      aria-hidden="true"
    >
      <Icon name="search" size={18} />
    </span>
    <p class="mt-4 font-display text-[21px] font-semibold leading-tight tracking-[-0.03em] text-[var(--text-primary)] max-md:text-[18px]">
      {props.title}
    </p>
    <p class="mt-1.5 max-w-[38ch] text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
      {props.description}
    </p>
    {props.resetScope && props.onScopeSelect$ ? (
      <button
        type="button"
        onClick$={() => emitScopeChange(props.onScopeSelect$, "all")}
        class="mt-3.5 inline-flex h-8 items-center rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3.5 text-[11.5px] font-medium text-[var(--accent-text)] transition-colors duration-150 hover:bg-[var(--surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] max-md:h-10"
      >
        Search everything
      </button>
    ) : null}
    <SuggestionChips scope={props.scope} onSuggestion$={props.onSuggestion$} />
  </div>
));

export const SearchResults = component$<SearchResultsProps>((props) => {
  const { scope, results, terms, trimmedQuery, activeIdx, recentSearches } = props;
  const hasQuery = trimmedQuery.length > 0;
  const recent = recentSearches ?? [];

  if (!hasQuery) {
    if (recent.length === 0) {
      return (
        <div
          class="min-h-0 flex-1 overflow-y-auto p-2 [scrollbar-width:thin] max-md:p-1.5"
          aria-label="Search suggestions"
        >
          <SearchEmpty
            title="Search the workspace"
            description="Find messages, files, people and rooms across every channel, forum and document."
            scope={scope}
            onSuggestion$={props.onSuggestion$}
            onScopeSelect$={props.onScopeSelect$}
          />
        </div>
      );
    }
    return (
      <div
        class="min-h-0 flex-1 overflow-y-auto p-2 [scrollbar-width:thin] max-md:p-1.5"
        aria-label="Recent searches"
      >
        <div class="flex items-center justify-between gap-3 px-3 pb-1.5 pt-1">
          <span class="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--text-tertiary)]">
            Recent searches
          </span>
          {props.onClearRecent$ ? (
            <button
              type="button"
              onClick$={() => props.onClearRecent$?.()}
              class="rounded-full px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--surface-0)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              Clear
            </button>
          ) : null}
        </div>
        <div class="space-y-px">
          {recent.map((term) => (
            <button
              key={term}
              type="button"
              data-recent-search={term}
              onClick$={() => {
                if (props.onRecentPick$) props.onRecentPick$(term);
                else props.onSuggestion$(term);
              }}
              class={cx(
                "flex w-full items-center gap-2.5 rounded-[var(--radius-md)] px-3 py-2.5 text-left text-[12.5px] text-[var(--text-primary)] transition-colors duration-150 hover:bg-[var(--surface-0)] max-md:py-3",
                focusRing,
              )}
            >
              <Icon name="search" size={13} class="shrink-0 text-[var(--text-tertiary)]" />
              <span class="min-w-0 flex-1 truncate">{term}</span>
              <Icon name="chevron-right" size={13} class="shrink-0 text-[var(--text-tertiary)]" />
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (results.length === 0) {
    const scopeLabel = searchScopeLabel(scope).toLowerCase();
    return (
      <div class="min-h-0 flex-1 overflow-y-auto [scrollbar-width:thin]">
        <SearchEmpty
          title={`Nothing found for “${trimmedQuery}”`}
          description={
            scope === "all"
              ? "Try a room name, a person, a file name, or a shorter phrase."
              : `No ${scopeLabel} match. Try a room name, a person, or search everything.`
          }
          scope={scope}
          resetScope={scope !== "all"}
          onSuggestion$={props.onSuggestion$}
          onScopeSelect$={props.onScopeSelect$}
        />
      </div>
    );
  }

  return (
    <div
      id="search-results"
      role="listbox"
      aria-label="Search results"
      class="min-h-0 flex-1 overflow-y-auto p-2 [scrollbar-width:thin] max-md:p-1.5"
    >
      <div class="space-y-px">
        {results.map((result, index) => (
          <SearchRow
            key={result.id}
            result={result}
            index={index}
            active={index === activeIdx}
            terms={terms}
            users={props.users}
            onHover$={props.onHover$}
            onPick$={props.onPick$}
          />
        ))}
      </div>
    </div>
  );
});
