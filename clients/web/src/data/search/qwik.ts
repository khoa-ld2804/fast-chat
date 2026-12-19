/* Qwik controller for global search: corpus hydration from browser storage
 * (read-only), scoped ranking via pure core, and recent-search persistence. */

import {
  $,
  isBrowser,
  useComputed$,
  useSignal,
  useTask$,
  useVisibleTask$,
  type ComputedSignal,
  type QRL,
  type Signal,
} from "@qwik.dev/core";
import type { MessageSearchHit } from "../../core/api/types.ts";
import type { ChatUser } from "../../core/chat/types.ts";
import { getMockApi } from "../api/qwik.ts";
import {
  filterByScope,
  isGlobalSearchScope,
  scopeCounts,
  searchIndex,
  tokenizeQuery,
} from "../../core/search/index.ts";
import type {
  GlobalSearchScope,
  ScopeCounts,
  SearchResult,
} from "../../core/search/types.ts";
import {
  buildSearchCorpusFromStorage,
  SEARCH_DOCUMENT_STORAGE_PREFIX,
  SEARCH_FORUM_STORAGE_PREFIX,
  SEARCH_MOCK_STORAGE_KEY,
  SEARCH_REMOTE_STORAGE_KEY,
  type SearchCorpus,
} from "./corpus.ts";
import {
  RECENT_SEARCHES_KEY,
  RECENT_SEARCHES_LIMIT,
  addRecentSearch,
  clearRecentSearches,
  loadRecentSearches,
  normalizeRecentQuery,
  removeRecentSearch,
} from "./recent.ts";
import { mergeMessageHitResults } from "./hit-results.ts";

export interface UseGlobalSearchOptions {
  initialQuery?: string;
  initialScope?: GlobalSearchScope;
  recentLimit?: number;
  /** Optional workspace filter for backend message keyword search. */
  workspaceId?: string;
}

export interface GlobalSearchController {
  query: Signal<string>;
  scope: Signal<GlobalSearchScope>;
  corpus: Signal<SearchCorpus>;
  users: ComputedSignal<Record<string, ChatUser>>;
  terms: ComputedSignal<string[]>;
  /** Ranked results filtered to the current scope. */
  results: ComputedSignal<SearchResult[]>;
  /** Ranked results across every scope (source for scope counts). */
  allResults: ComputedSignal<SearchResult[]>;
  counts: ComputedSignal<ScopeCounts>;
  recentSearches: Signal<string[]>;
  setQuery$: QRL<(query: string) => void>;
  setScope$: QRL<(scope: GlobalSearchScope) => void>;
  /** Persists a committed query (defaults to the current query). */
  recordRecent$: QRL<(query?: string) => void>;
  pickRecent$: QRL<(query: string) => void>;
  removeRecent$: QRL<(query: string) => void>;
  clearRecent$: QRL<() => void>;
  refresh$: QRL<() => void>;
}

function browserStorage(): Storage | null {
  if (!isBrowser) return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Reactive global-search controller. SSR renders the deterministic seed
 * corpus; the visible task then hydrates/refreshes from localStorage in the
 * browser only, so no storage access happens during render.
 */
export function useGlobalSearch(options: UseGlobalSearchOptions = {}): GlobalSearchController {
  const recentLimit = options.recentLimit ?? RECENT_SEARCHES_LIMIT;
  const query = useSignal(options.initialQuery ?? "");
  const scope = useSignal<GlobalSearchScope>(
    isGlobalSearchScope(options.initialScope) ? options.initialScope : "all",
  );
  const corpus = useSignal<SearchCorpus>(buildSearchCorpusFromStorage(null));
  const recentSearches = useSignal<string[]>([]);
  const apiHits = useSignal<MessageSearchHit[]>([]);
  /** Trimmed query whose backend search response is currently in apiHits. */
  const apiQuery = useSignal("");
  const searchRevision = useSignal(0);

  const users = useComputed$(() => corpus.value.users);
  const terms = useComputed$(() => tokenizeQuery(query.value));
  const allResults = useComputed$(() => {
    const rawQuery = query.value;
    const trimmed = rawQuery.trim();
    const local = searchIndex(corpus.value.index, rawQuery);
    if (!trimmed) return [];
    if (apiQuery.value !== trimmed) return local;
    return mergeMessageHitResults(apiHits.value, users.value, terms.value, local);
  });
  const results = useComputed$(() => filterByScope(allResults.value, scope.value));
  const counts = useComputed$(() => scopeCounts(allResults.value));

  const refresh$ = $(() => {
    if (!isBrowser) return;
    const storage = browserStorage();
    corpus.value = buildSearchCorpusFromStorage(storage, Date.now());
    recentSearches.value = loadRecentSearches(storage);
  });

  // Keyword message search over the active backend (real SearchService or the
  // mock transport). Local forum/doc/person/room results stay in the merge.
  useTask$(({ track, cleanup }) => {
    if (!isBrowser) return;
    const nextQuery = track(() => query.value).trim();
    const workspaceId = track(() => options.workspaceId ?? "").trim();
    track(() => searchRevision.value);
    let cancelled = false;
    cleanup(() => {
      cancelled = true;
    });
    if (!nextQuery) {
      apiQuery.value = "";
      apiHits.value = [];
      return;
    }
    if (apiQuery.value !== nextQuery) apiQuery.value = "";
    const api = getMockApi();
    void api.search
      .searchMessages({
        query: nextQuery,
        ...(workspaceId ? { workspaceId } : {}),
        limit: 50,
      })
      .then((res) => {
        if (cancelled) return;
        apiHits.value = res.hits;
        apiQuery.value = nextQuery;
      })
      .catch(() => {
        if (cancelled) return;
        apiHits.value = [];
        apiQuery.value = "";
      });
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    if (!isBrowser) return;
    const storage = browserStorage();
    const refresh = () => {
      corpus.value = buildSearchCorpusFromStorage(storage, Date.now());
      recentSearches.value = loadRecentSearches(storage);
    };
    const invalidate = () => {
      refresh();
      searchRevision.value += 1;
    };
    refresh();
    const onStorage = (event: StorageEvent) => {
      const key = event.key;
      if (
        key === null ||
        key === SEARCH_MOCK_STORAGE_KEY ||
        key === SEARCH_REMOTE_STORAGE_KEY ||
        key === RECENT_SEARCHES_KEY ||
        key.startsWith(SEARCH_FORUM_STORAGE_PREFIX) ||
        key.startsWith(SEARCH_DOCUMENT_STORAGE_PREFIX)
      ) {
        invalidate();
      }
    };
    const onInvalidate = () => invalidate();
    const onFocus = () => invalidate();
    window.addEventListener("storage", onStorage);
    window.addEventListener("chat:search-invalidate", onInvalidate);
    window.addEventListener("focus", onFocus);
    cleanup(() => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("chat:search-invalidate", onInvalidate);
      window.removeEventListener("focus", onFocus);
    });
  });

  const setQuery$ = $((next: string) => {
    query.value = next;
  });

  const setScope$ = $((next: GlobalSearchScope) => {
    if (isGlobalSearchScope(next)) scope.value = next;
  });

  const recordRecent$ = $((value?: string) => {
    const term = normalizeRecentQuery(value ?? query.value);
    if (!term) return;
    recentSearches.value = addRecentSearch(
      recentSearches.value,
      term,
      browserStorage(),
      recentLimit,
    );
  });

  const pickRecent$ = $((term: string) => {
    const value = normalizeRecentQuery(term);
    if (!value) return;
    query.value = value;
    scope.value = "all";
    recentSearches.value = addRecentSearch(
      recentSearches.value,
      value,
      browserStorage(),
      recentLimit,
    );
  });

  const removeRecent$ = $((term: string) => {
    recentSearches.value = removeRecentSearch(recentSearches.value, term, browserStorage());
  });

  const clearRecent$ = $(() => {
    recentSearches.value = [];
    clearRecentSearches(browserStorage());
  });

  return {
    query,
    scope,
    corpus,
    users,
    terms,
    results,
    allResults,
    counts,
    recentSearches,
    setQuery$,
    setScope$,
    recordRecent$,
    pickRecent$,
    removeRecent$,
    clearRecent$,
    refresh$,
  };
}
