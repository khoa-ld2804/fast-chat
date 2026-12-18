/* Locale-aware formatting helpers (Intl-backed, SSR-safe, deterministic fallbacks). */
import { localeTag } from "./locales.ts";

function safeNumberFormat(
  locale: unknown,
  options?: Intl.NumberFormatOptions,
): Intl.NumberFormat | null {
  try {
    return new Intl.NumberFormat(localeTag(locale), options);
  } catch {
    return null;
  }
}

/** Formats a number using the locale's grouping and decimal rules. */
export function formatNumber(
  locale: unknown,
  value: number,
  options?: Intl.NumberFormatOptions,
): string {
  if (!Number.isFinite(value)) return String(value);
  const formatter = safeNumberFormat(locale, options);
  return formatter ? formatter.format(value) : String(value);
}

/** Formats a percentage from a 0–1 ratio (or a raw percent when `raw` is true). */
export function formatPercent(
  locale: unknown,
  value: number,
  raw = false,
  options?: Intl.NumberFormatOptions,
): string {
  const input = raw ? value / 100 : value;
  return formatNumber(locale, input, { style: "percent", ...options });
}

/** Formats a compact count such as 1.2K using compact notation. */
export function formatCompactNumber(locale: unknown, value: number): string {
  return formatNumber(locale, value, {
    notation: "compact",
    maximumFractionDigits: 1,
  });
}

/** Relative time string, e.g. "2 minutes ago" / "in 2 minutes". */
export function formatRelativeTime(
  locale: unknown,
  value: number,
  unit: Intl.RelativeTimeFormatUnit,
): string {
  try {
    return new Intl.RelativeTimeFormat(localeTag(locale), {
      numeric: "always",
    }).format(value, unit);
  } catch {
    const label = Math.abs(value) === 1 ? unit : `${unit}s`;
    return value < 0
      ? `${Math.abs(value)} ${label} ago`
      : `in ${value} ${label}`;
  }
}

/** Short absolute date/time (e.g. "Dec 18, 2026, 2:30 PM"). */
export function formatDateTime(
  locale: unknown,
  value: Date | number,
  options: Intl.DateTimeFormatOptions = {
    dateStyle: "medium",
    timeStyle: "short",
  },
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  try {
    return new Intl.DateTimeFormat(localeTag(locale), options).format(date);
  } catch {
    return date.toISOString();
  }
}

/** Conjunction list: "Design, Product, and Quality". */
export function formatList(locale: unknown, items: readonly string[]): string {
  if (items.length === 0) return "";
  if (items.length === 1) return items[0]!;
  try {
    return new Intl.ListFormat(localeTag(locale), {
      style: "long",
      type: "conjunction",
    }).format(items);
  } catch {
    return items.join(", ");
  }
}
