import { DOC_GROUPS, DOC_PAGE_METAS, DOC_PAGE_HTML } from "virtual:chat-docs";
import type { DocGroup, DocHeading, DocGroupId, DocKind, DocPageMeta } from "./types";

export type { DocGroup, DocHeading, DocGroupId, DocKind, DocPageMeta };
export { DOC_GROUPS, DOC_PAGE_METAS };

/** Page metadata + rendered HTML (HTML is present in SSR, empty in the browser). */
export interface DocPage extends DocPageMeta {
  html: string;
}

export const DOC_PAGES: readonly DocPageMeta[] = DOC_PAGE_METAS;

export const DOC_PAGES_BY_SLUG: ReadonlyMap<string, DocPageMeta> = new Map(
  DOC_PAGES.map((page) => [page.slug, page]),
);

export interface DocNavGroup extends DocGroup {
  pages: readonly DocPageMeta[];
}

export const DOC_NAV_GROUPS: readonly DocNavGroup[] = DOC_GROUPS.map((group) => ({
  ...group,
  pages: DOC_PAGES.filter((page) => page.group === group.id),
}));

function safeDecodeSlug(rawSlug: string): string {
  try {
    return decodeURIComponent(rawSlug);
  } catch {
    /* Keep the raw slug when percent-decoding fails. */
    return rawSlug;
  }
}

/** Resolves the docs page for `/docs/` and `/docs/<slug>/` paths (null when unknown). */
export function resolveDocPage(pathname: string): DocPage | null {
  const slug = resolveDocSlug(pathname);
  if (slug === null) return null;
  const meta = DOC_PAGES_BY_SLUG.get(slug);
  if (!meta) return null;
  return { ...meta, html: DOC_PAGE_HTML[slug] ?? "" };
}

/** Resolves a docs pathname to a page slug without touching rendered HTML. */
export function resolveDocSlug(pathname: string): string | null {
  if (/^\/docs\/?$/.test(pathname)) return DOC_PAGES[0]?.slug ?? null;
  const match = /^\/docs\/([^/]+)\/?$/.exec(pathname);
  if (!match) return null;
  const slug = safeDecodeSlug(match[1] ?? "");
  return DOC_PAGES_BY_SLUG.has(slug) ? slug : null;
}

export function getDocPage(slug: string): DocPage | null {
  const meta = DOC_PAGES_BY_SLUG.get(slug);
  return meta ? { ...meta, html: DOC_PAGE_HTML[slug] ?? "" } : null;
}

export function getDocMeta(slug: string): DocPageMeta | null {
  return DOC_PAGES_BY_SLUG.get(slug) ?? null;
}

export interface DocNavLink {
  slug: string;
  navTitle: string;
}

export interface DocNeighbors {
  prev: DocNavLink | null;
  next: DocNavLink | null;
}

function navLink(page: DocPageMeta | undefined): DocNavLink | null {
  return page ? { slug: page.slug, navTitle: page.navTitle } : null;
}

const NEIGHBORS: ReadonlyMap<string, DocNeighbors> = new Map(
  DOC_PAGES.map((page, index) => [
    page.slug,
    { prev: navLink(DOC_PAGES[index - 1]), next: navLink(DOC_PAGES[index + 1]) },
  ]),
);

export function getDocNeighbors(slug: string): DocNeighbors {
  return NEIGHBORS.get(slug) ?? { prev: null, next: null };
}
