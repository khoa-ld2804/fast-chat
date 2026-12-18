/* Recent search persistence (localStorage-backed, SSR-safe).
 * Pure helpers accept an injected Storage so they can be tested under Node. */

export const RECENT_SEARCHES_KEY = "chat.search.recent.v1";
export const RECENT_SEARCHES_VERSION = 1;
export const RECENT_SEARCHES_LIMIT = 8;
export const RECENT_QUERY_MAX_LENGTH = 120;

interface RecentEnvelope {
  version: number;
  items: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Trims inner whitespace runs and caps the persisted query length. */
export function normalizeRecentQuery(query: string): string {
  return query.replace(/\s+/g, " ").trim().slice(0, RECENT_QUERY_MAX_LENGTH).trim();
}

/** Deduplicates case-insensitively and trims to the limit (newest first). */
export function normalizeRecentList(items: readonly string[], limit = RECENT_SEARCHES_LIMIT): string[] {
  const seen: Record<string, true> = {};
  const out: string[] = [];
  for (const raw of items) {
    if (typeof raw !== "string") continue;
    const value = normalizeRecentQuery(raw);
    if (!value) continue;
    const key = value.toLowerCase();
    if (seen[key]) continue;
    seen[key] = true;
    out.push(value);
    if (out.length >= limit) break;
  }
  return out;
}

export function restoreRecentSearches(raw: string | null): string[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (Array.isArray(parsed)) return normalizeRecentList(parsed);
  if (!isRecord(parsed) || parsed.version !== RECENT_SEARCHES_VERSION || !Array.isArray(parsed.items)) {
    return [];
  }
  return normalizeRecentList(parsed.items.filter((item): item is string => typeof item === "string"));
}

export function loadRecentSearches(storage: Storage | null): string[] {
  if (!storage) return [];
  try {
    return restoreRecentSearches(storage.getItem(RECENT_SEARCHES_KEY));
  } catch {
    return [];
  }
}

export function saveRecentSearches(items: readonly string[], storage: Storage | null): string[] {
  const normalized = normalizeRecentList(items);
  if (!storage) return normalized;
  try {
    const envelope: RecentEnvelope = {
      version: RECENT_SEARCHES_VERSION,
      items: normalized,
    };
    storage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(envelope));
  } catch {
    /* private mode / quota failures keep the in-memory list usable */
  }
  return normalized;
}

/** Adds a query to the front (or promotes an existing match) and persists it. */
export function addRecentSearch(
  items: readonly string[],
  query: string,
  storage: Storage | null,
  limit = RECENT_SEARCHES_LIMIT,
): string[] {
  const value = normalizeRecentQuery(query);
  if (!value) return normalizeRecentList(items, limit);
  const key = value.toLowerCase();
  const next = [value, ...items.filter((item) => normalizeRecentQuery(item).toLowerCase() !== key)];
  return saveRecentSearches(normalizeRecentList(next, limit), storage);
}

export function removeRecentSearch(
  items: readonly string[],
  query: string,
  storage: Storage | null,
): string[] {
  const key = normalizeRecentQuery(query).toLowerCase();
  const next = items.filter((item) => normalizeRecentQuery(item).toLowerCase() !== key);
  return saveRecentSearches(next, storage);
}

export function clearRecentSearches(storage: Storage | null): void {
  if (!storage) return;
  try {
    storage.removeItem(RECENT_SEARCHES_KEY);
  } catch {
    /* ignore blocked storage */
  }
}
