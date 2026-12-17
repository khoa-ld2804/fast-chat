import { DOC_HEADING_SEARCH, DOC_PAGE_SEARCH } from "virtual:chat-docs";
import { DOC_PAGES } from "./registry";
import type {
  DocPageMeta,
  DocSearchHit,
  DocSearchResults,
  SearchToken,
} from "./types";

const MAX_PAGES = 12;
const MAX_HEADINGS = 20;

const EMPTY_RESULTS: DocSearchResults = {
  pages: [],
  headings: [],
  pageTotal: 0,
  headingTotal: 0,
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

interface QueryMatchers {
  phrase: string;
  phraseBoundary: RegExp;
  termBoundaries: Array<{ term: string; boundary: RegExp }>;
}

function compileQuery(phrase: string, terms: readonly string[]): QueryMatchers {
  return {
    phrase,
    phraseBoundary: new RegExp(`(^|[^a-z0-9])${escapeRegExp(phrase)}`),
    termBoundaries: terms.map((term) => ({
      term,
      boundary: new RegExp(`(^|[^a-z0-9])${escapeRegExp(term)}`),
    })),
  };
}

function scoreEntry(
  kind: DocSearchHit["kind"],
  title: string,
  matchers: QueryMatchers,
): number {
  const { phrase, phraseBoundary, termBoundaries } = matchers;
  let score = kind === "page" ? 20 : 0;
  if (title === phrase) score += 100;
  else if (title.startsWith(phrase)) score += 60;
  else if (phraseBoundary.test(title)) score += 35;
  else if (title.includes(phrase)) score += 20;

  for (const { term, boundary } of termBoundaries) {
    if (title.startsWith(term)) score += 14;
    else if (boundary.test(title)) score += 8;
  }
  return score;
}

interface RankedHit {
  hit: DocSearchHit;
  score: number;
  order: number;
}

function pageHit(page: DocPageMeta): DocSearchHit {
  return {
    kind: "page",
    title: page.navTitle,
    context: page.title !== page.navTitle ? page.title : page.source,
    href: `/docs/${page.slug}/`,
  };
}

function headingHit(page: DocPageMeta, headingIndex: number): DocSearchHit | null {
  const heading = page.outline[headingIndex];
  if (!heading) return null;
  return {
    kind: "heading",
    title: heading.text,
    context: page.navTitle,
    href: `/docs/${page.slug}/#${heading.id}`,
  };
}

function sortRanked(hits: RankedHit[]): RankedHit[] {
  return hits.sort((a, b) => b.score - a.score || a.order - b.order);
}

export function searchDocs(
  query: string,
  maxPages = MAX_PAGES,
  maxHeadings = MAX_HEADINGS,
): DocSearchResults {
  const phrase = query.trim().toLowerCase().replace(/\s+/g, " ");
  if (!phrase) return EMPTY_RESULTS;

  const terms = phrase.split(" ").filter(Boolean);
  const matchers = compileQuery(phrase, terms);
  const pageHits: RankedHit[] = [];
  const headingHits: RankedHit[] = [];

  for (const [pageIndex, page] of DOC_PAGES.entries()) {
    const pageHaystack = DOC_PAGE_SEARCH[pageIndex] ?? "";
    const headingSubject = DOC_HEADING_SEARCH[pageIndex] ?? "";
    const order = pageIndex * 10_000;

    if (terms.every((term) => pageHaystack.includes(term))) {
      const hit = pageHit(page);
      pageHits.push({
        hit,
        score: scoreEntry("page", hit.title.toLowerCase(), matchers),
        order,
      });
    }

    for (const [headingIndex, heading] of page.outline.entries()) {
      const title = heading.text.toLowerCase();
      if (
        !terms.every(
          (term) => headingSubject.includes(term) || title.includes(term),
        )
      ) {
        continue;
      }
      const hit = headingHit(page, headingIndex);
      if (!hit) continue;
      headingHits.push({
        hit,
        score: scoreEntry("heading", title, matchers),
        order: order + headingIndex + 1,
      });
    }
  }

  sortRanked(pageHits);
  sortRanked(headingHits);

  return {
    pages: pageHits.slice(0, Math.max(0, maxPages)).map(({ hit }) => hit),
    headings: headingHits.slice(0, Math.max(0, maxHeadings)).map(({ hit }) => hit),
    pageTotal: pageHits.length,
    headingTotal: headingHits.length,
  };
}

/** Splits display text into highlight tokens for the active search query. */
export function buildSearchTokens(text: string, query: string): SearchToken[] {
  const terms = Array.from(
    new Set(
      query
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter((term) => term.length > 0),
    ),
  )
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp);

  if (terms.length === 0) return [{ text, match: false }];

  const regex = new RegExp(`(${terms.join("|")})`, "gi");
  const parts = text.split(regex);
  const tokens: SearchToken[] = [];
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index] ?? "";
    if (part.length > 0) tokens.push({ text: part, match: index % 2 === 1 });
  }
  return tokens.length > 0 ? tokens : [{ text, match: false }];
}
