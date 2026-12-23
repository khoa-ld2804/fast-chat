import { foldText, termVariants } from "../../../core/search/text.ts";

/* ---------------- mock keyword search helpers ---------------- */

export function searchScoreText(
  text: string,
  tokens: readonly string[],
): number {
  if (!text || tokens.length === 0) return 0;
  const folded = foldText(text);
  let score = 0;
  for (const token of tokens) {
    const variants = termVariants(token);
    let matched = "";
    for (const variant of variants) {
      if (variant && folded.includes(variant)) {
        matched = variant;
        break;
      }
    }
    if (!matched) return 0;
    let from = 0;
    let count = 0;
    while (from <= folded.length - matched.length) {
      const index = folded.indexOf(matched, from);
      if (index < 0) break;
      count += 1;
      from = index + matched.length;
    }
    score += count;
  }
  return Math.round(score * 100) / 100;
}

export function decodeSearchCursor(raw: string | undefined): number | null {
  if (!raw) return 0;
  const match = /^o:(\d+)$/.exec(raw);
  if (!match) return null;
  const offset = Number(match[1]);
  return Number.isSafeInteger(offset) && offset >= 0 ? offset : null;
}

export function encodeSearchCursor(offset: number): string {
  return `o:${offset}`;
}
