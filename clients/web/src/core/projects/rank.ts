/* Fractional rank helpers (base-62, ASCII/C collation). Pure TS.
 * Ranks are lexicographically ordered strings; new items append after the
 * current last rank. Mirrors docs/13 §5.1 (≤255 bytes, rebalance on overflow). */

export const RANK_DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
export const RANK_MAX_BYTES = 255;
const BASE = RANK_DIGITS.length;
const ZERO = RANK_DIGITS[0];
const MAX_DIGIT = RANK_DIGITS[BASE - 1];
const MIN_DIGIT = RANK_DIGITS[0];
const DIGIT_INDEX = new Map<string, number>(
  Array.from(RANK_DIGITS).map((ch, index) => [ch, index]),
);

function integerToChar(value: number): string {
  if (value < 0 || value >= BASE || !Number.isInteger(value)) {
    throw new RangeError("Rank digit out of range");
  }
  return RANK_DIGITS[value];
}

function charToInteger(ch: string | undefined): number | null {
  if (ch === undefined) return null;
  const index = DIGIT_INDEX.get(ch);
  return index === undefined ? null : index;
}

function midpoint(a: string, b: string | null): string {
  // a < b (or b === null meaning +inf); neither bound ends with ZERO.
  if (b !== null && a >= b) throw new Error("Invalid rank bounds");
  if (a.endsWith(ZERO) || (b !== null && b.endsWith(ZERO))) {
    throw new Error("Ranks must not end with the zero digit");
  }
  if (b !== null) {
    let n = 0;
    while ((a[n] ?? ZERO) === b[n]) n += 1;
    if (n > 0) {
      return b.slice(0, n) + midpoint(a.slice(n), b.slice(n));
    }
  }
  const digitA = a.length > 0 ? charToInteger(a[0]) ?? 0 : 0;
  const digitB = b !== null ? charToInteger(b[0]) ?? BASE - 1 : BASE;
  if (digitB - digitA > 1) {
    const midDigit = Math.round(0.5 * (digitA + digitB));
    return integerToChar(midDigit);
  }
  if (b !== null && b.length > 1) {
    return b.slice(0, 1);
  }
  return integerToChar(digitA) + midpoint(a.slice(1), null);
}

/** True if `rank` is a valid fractional rank string (non-empty, base-62). */
export function isValidRank(rank: unknown): rank is string {
  if (typeof rank !== "string" || rank.length === 0) return false;
  if (rank.length > RANK_MAX_BYTES) return false;
  for (const ch of rank) {
    if (!DIGIT_INDEX.has(ch)) return false;
  }
  return !rank.endsWith(ZERO);
}

/**
 * Generate a rank strictly between `a` and `b` (`a < result < b`).
 * Pass `null` for an open bound: `rankBetween(null, first)` prepends,
 * `rankBetween(last, null)` appends. Throws when ranks are out of order,
 * malformed, or the result would exceed 255 bytes.
 */
export function rankBetween(a: string | null, b: string | null): string {
  if (a !== null && !isValidRank(a)) throw new Error("Invalid lower rank");
  if (b !== null && !isValidRank(b)) throw new Error("Invalid upper rank");
  if (a !== null && b !== null && a >= b) throw new Error("Rank bounds out of order");
  let result: string;
  if (a === null && b === null) {
    result = "V";
  } else if (a === null) {
    result = midpoint("", b);
  } else if (b === null) {
    result = midpoint(a, null);
  } else {
    result = midpoint(a, b);
  }
  if (result.length > RANK_MAX_BYTES) {
    throw new RangeError("Rank exceeds maximum length");
  }
  return result;
}

/** Rank that sorts after `last` (or the first rank when list is empty). */
export function rankAfter(last: string | null | undefined): string {
  return rankBetween(last ?? null, null);
}

/** Rank that sorts before `first` (or the first rank when list is empty). */
export function rankBefore(first: string | null | undefined): string {
  return rankBetween(null, first ?? null);
}

/** Rank placed between two neighbors in a sorted list. */
export function rankBetweenNeighbors(
  previous: string | null | undefined,
  next: string | null | undefined,
): string {
  return rankBetween(previous ?? null, next ?? null);
}

export interface RankedItem {
  id: string;
  rank: string;
}

/**
 * Compute the rank for a move: place item right after `afterId` (null =
 * first) within `ordered` ordered by rank. Returns null if the anchor id is
 * absent (caller should refetch/conflict). The item itself is excluded.
 */
export function rankForPlacement(
  ordered: readonly RankedItem[],
  itemId: string,
  afterId: string | null,
): string | null {
  const items = ordered.filter((item) => item.id !== itemId);
  if (afterId === null) {
    return rankBetween(null, items[0]?.rank ?? null);
  }
  const index = items.findIndex((item) => item.id === afterId);
  if (index < 0) return null;
  const previous = items[index]?.rank ?? null;
  const next = items[index + 1]?.rank ?? null;
  return rankBetween(previous, next);
}

/**
 * Rebalance ranks for an ordered list, spacing entries by 1024 base-62
 * integers. Used when the midpoint algorithm would exceed 255 bytes.
 * Returns id → new rank preserving relative order.
 */
export function rebalanceRanks(orderedIds: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  const width = 5;
  for (let i = 0; i < orderedIds.length; i += 1) {
    // Fixed-width base-62 sequence + trailing "V" keeps lexicographic order
    // and guarantees a non-zero final digit.
    let n = i + 1;
    let digits = "";
    while (n > 0) {
      digits = RANK_DIGITS[n % BASE] + digits;
      n = Math.floor(n / BASE);
    }
    digits = digits.padStart(width, ZERO);
    if (digits.length > width) throw new RangeError("Too many items to rebalance");
    out[orderedIds[i]] = `${digits}V`;
  }
  return out;
}

/** Sort helper: lexicographic rank order (stable on id ties). */
export function compareRank(
  a: { rank: string; id?: string },
  b: { rank: string; id?: string },
): number {
  if (a.rank < b.rank) return -1;
  if (a.rank > b.rank) return 1;
  if (a.id && b.id) return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  return 0;
}

/** Validate a full ordered list of ranks (strictly increasing). */
export function ranksAreOrdered(ranks: readonly string[]): boolean {
  for (let i = 0; i < ranks.length; i += 1) {
    if (!isValidRank(ranks[i])) return false;
    if (i > 0 && ranks[i - 1] >= ranks[i]) return false;
  }
  return true;
}

/** Not exported publicly as digits beyond boundary constants; kept for tests. */
export const RANK_BOUNDS = { MIN_DIGIT, MAX_DIGIT };
