import {
  $,
  component$,
  isBrowser,
  useVisibleTask$,
  type QRL,
} from "@qwik.dev/core";
import { useGlobalSearch } from "~/data/search";
import { normalizeRecentQuery } from "~/data/search/recent";
import {
  isGlobalSearchScope,
  type GlobalSearchScope,
  type SearchResult,
} from "~/core/search";
import type { ChatUser, SearchScope } from "./primitives";
import { SearchOverlay } from "./SearchOverlay";
import { emitScopeChange, type ScopeChangeHandler } from "./workspace/search/scope";

export interface GlobalSearchProps {
  /** Whether the overlay is mounted/visible (defaults to true). */
  open?: boolean;
  /** Initial/restored query (for example from the workspace store). */
  initialQuery?: string;
  /** Initial scope; legacy chat scopes map onto global scopes. */
  initialScope?: SearchScope | GlobalSearchScope;
  autoFocus?: boolean;
  /** Optional workspace filter for backend message search. */
  workspaceId?: string;
  /** Optional host user map merged over the indexed users for avatars. */
  users?: Record<string, ChatUser>;
  onQueryChange$?: QRL<(query: string) => void>;
  onScopeChange$?: ScopeChangeHandler;
  onSelectResult$?: QRL<(result: SearchResult) => void>;
  onClose$?: QRL<() => void>;
}

/**
 * Thin self-contained global search container: hydrates the searchable corpus
 * and recent searches from storage via `useGlobalSearch`, then renders the
 * presentational `SearchOverlay`. Workspace integration only needs to mount
 * this and wire navigation/selection callbacks.
 */
export const GlobalSearch = component$<GlobalSearchProps>((props) => {
  const {
    query,
    scope,
    users,
    allResults,
    recentSearches,
    refresh$,
    recordRecent$,
    pickRecent$,
    clearRecent$,
  } = useGlobalSearch({
    initialQuery: props.initialQuery ?? "",
    initialScope: isGlobalSearchScope(props.initialScope) ? props.initialScope : "all",
    workspaceId: props.workspaceId,
  });

  const open = props.open !== false;

  // Hydrate/refresh on open and sync host-provided initial state (browser only).
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    if (!isBrowser) return;
    const isOpen = track(() => props.open !== false);
    if (!isOpen) return;
    const nextQuery = track(() => props.initialQuery);
    const nextScope = track(() => props.initialScope);
    if (nextQuery !== undefined) query.value = nextQuery;
    if (isGlobalSearchScope(nextScope)) scope.value = nextScope;
    void refresh$();
  });

  const handleQuery$ = $((next: string) => {
    query.value = next;
    props.onQueryChange$?.(next);
  });

  const handleScope$ = $((next: GlobalSearchScope) => {
    if (!isGlobalSearchScope(next)) return;
    scope.value = next;
    emitScopeChange(props.onScopeChange$, next);
  });

  const handleSelect$ = $((result: SearchResult) => {
    const term = query.value.trim();
    if (term) void recordRecent$(term);
    props.onSelectResult$?.(result);
  });

  const handleRecentPick$ = $((term: string) => {
    void pickRecent$(term);
    const value = normalizeRecentQuery(term);
    if (!value) return;
    props.onQueryChange$?.(value);
    emitScopeChange(props.onScopeChange$, "all");
  });

  const handleClearRecent$ = $(() => {
    recentSearches.value = [];
    void clearRecent$();
  });

  if (!open) return null;

  const displayUsers = props.users ? { ...users.value, ...props.users } : users.value;

  return (
    <SearchOverlay
      query={query.value}
      scope={scope.value}
      globalResults={allResults.value}
      users={displayUsers}
      autoFocus={props.autoFocus ?? true}
      recentSearches={recentSearches.value}
      onQueryChange$={handleQuery$}
      onScopeChange$={handleScope$}
      onSelectResult$={handleSelect$}
      onRecentPick$={handleRecentPick$}
      onClearRecent$={handleClearRecent$}
      onClose$={props.onClose$}
    />
  );
});
