/* Pure text helpers for global search: folding, tokenizing, highlighting,
 * snippets and Markdown flattening. No Qwik/DOM/storage. */

import type { HighlightPart } from "./types.ts";

const DIACRITICS = /[\u0300-\u036f]/g;

interface FoldedMapping {
  text: string;
  starts: number[];
  ends: number[];
}

/**
 * Folds text for matching (NFD, diacritics removed, lowercased) while
 * recording each folded character's original UTF-16 span so highlights map
 * back onto the untouched source text.
 */
function foldWithOffsets(input: string): FoldedMapping {
  let text = "";
  const starts: number[] = [];
  const ends: number[] = [];
  let offset = 0;
  for (const ch of input) {
    const folded = ch.normalize("NFD").replace(DIACRITICS, "").toLowerCase();
    for (const out of folded) {
      text += out;
      for (let unit = 0; unit < out.length; unit++) {
        starts.push(offset);
        ends.push(offset + ch.length);
      }
    }
    offset += ch.length;
  }
  return { text, starts, ends };
}

/** Case/accent-insensitive fold used for indexing and matching. */
export function foldText(input: string): string {
  return input.normalize("NFD").replace(DIACRITICS, "").toLowerCase();
}

/**
 * Normalizes a raw query into unique folded tokens. Leading `#`/`@` routing
 * sigils and trailing punctuation are ignored so "#design" and "design,"
 * match the same content.
 */
export function tokenizeQuery(query: string): string[] {
  if (!query) return [];
  const folded = foldText(query);
  const seen: Record<string, true> = {};
  const tokens: string[] = [];
  for (const raw of folded.split(/\s+/)) {
    const token = raw
      .replace(/^[#@]+/, "")
      .replace(/^[([{"'“]+|[)\]}"',.;:!?…]+$/g, "");
    if (!token || seen[token]) continue;
    seen[token] = true;
    tokens.push(token);
  }
  return tokens;
}

/** Base token plus light plural variants ("tokens" also matches "token"). */
export function termVariants(term: string): string[] {
  const base = foldText(term).trim();
  if (!base) return [];
  const variants: string[] = [base];
  if (base.length > 3 && base.endsWith("s")) {
    variants.push(base.slice(0, -1));
  }
  if (base.length > 4 && base.endsWith("ies")) {
    variants.push(`${base.slice(0, -3)}y`);
  }
  if (base.length > 4 && base.endsWith("es")) {
    variants.push(base.slice(0, -2));
  }
  return variants.filter((value, index) => value.length > 0 && variants.indexOf(value) === index);
}

function collectVariants(terms: readonly string[]): string[] {
  const seen: Record<string, true> = {};
  const out: string[] = [];
  for (const term of terms) {
    for (const token of tokenizeQuery(term)) {
      for (const variant of termVariants(token)) {
        if (seen[variant]) continue;
        seen[variant] = true;
        out.push(variant);
      }
    }
  }
  return out;
}

/**
 * Splits text into plain/marked parts for every query term. Matching is
 * case/accent-insensitive and maps back to original casing; overlaps and
 * adjacent hits merge into one mark.
 */
export function highlightParts(text: string, terms: readonly string[]): HighlightPart[] {
  if (!text) return [];
  const variants = collectVariants(terms);
  if (variants.length === 0) return [{ text, match: false }];

  const folded = foldWithOffsets(text);
  const ranges: Array<[number, number]> = [];
  for (const variant of variants) {
    let from = 0;
    while (from <= folded.text.length - variant.length) {
      const index = folded.text.indexOf(variant, from);
      if (index < 0) break;
      const start = folded.starts[index];
      const end = folded.ends[index + variant.length - 1];
      if (start !== undefined && end !== undefined && end > start) {
        ranges.push([start, end]);
      }
      from = index + 1;
    }
  }
  if (ranges.length === 0) return [{ text, match: false }];

  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: Array<[number, number]> = [];
  for (const range of ranges) {
    const last = merged[merged.length - 1];
    if (last && range[0] <= last[1]) {
      if (range[1] > last[1]) last[1] = range[1];
    } else {
      merged.push([range[0], range[1]]);
    }
  }

  const parts: HighlightPart[] = [];
  let cursor = 0;
  for (const [start, end] of merged) {
    if (start > cursor) parts.push({ text: text.slice(cursor, start), match: false });
    parts.push({ text: text.slice(start, end), match: true });
    cursor = end;
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor), match: false });
  return parts;
}

/**
 * Builds a single-line snippet around the first query hit, collapsing
 * whitespace and adding ellipses only where text was cut.
 */
export function makeSnippet(raw: string, terms: readonly string[], maxLength = 150): string {
  const text = raw.replace(/\s+/g, " ").trim();
  if (!text) return "";
  if (text.length <= maxLength) return text;

  const variants = collectVariants(terms);
  const folded = foldWithOffsets(text);
  let firstMatch = -1;
  for (const variant of variants) {
    const index = folded.text.indexOf(variant);
    if (index >= 0 && (firstMatch < 0 || index < firstMatch)) firstMatch = index;
  }

  let start = 0;
  if (firstMatch >= 0) {
    const originalStart = folded.starts[firstMatch] ?? 0;
    if (originalStart > 40) {
      start = originalStart - 40;
      const nextSpace = text.indexOf(" ", start);
      if (nextSpace > 0 && nextSpace < originalStart && nextSpace - start <= 24) {
        start = nextSpace + 1;
      }
    }
  }

  let end = Math.min(text.length, start + maxLength);
  if (end < text.length) {
    const lastSpace = text.lastIndexOf(" ", end);
    if (lastSpace > start + Math.floor(maxLength * 0.55)) end = lastSpace;
  }
  const slice = text.slice(start, end).trimEnd();
  return `${start > 0 ? "…" : ""}${slice}${end < text.length ? "…" : ""}`;
}

/** Flattens Markdown into readable plain text for indexing and snippets. */
export function plainTextFromMarkdown(markdown: string): string {
  return markdown
    .replace(/```[a-zA-Z0-9_-]*/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]*>/g, " ")
    .replace(/^\s{0,3}(?:#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
    .replace(/[*_~]{1,3}/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
