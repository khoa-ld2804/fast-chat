/** Shared docs metadata types (used by the build plugin, SSR, and client). */

export type DocGroupId =
  | "current"
  | "specs"
  | "planning"
  | "implementing"
  | "protocol"
  | "reference";

export type DocKind = "markdown" | "code";

export interface DocGroup {
  id: DocGroupId;
  label: string;
}

export interface DocHeading {
  depth: number;
  id: string;
  text: string;
}

/** Lightweight page metadata shipped to SSR and client. */
export interface DocPageMeta {
  slug: string;
  source: string;
  group: DocGroupId;
  groupLabel: string;
  subgroup?: string;
  navTitle: string;
  title: string;
  kind: DocKind;
  /** h2/h3 headings for the "On this page" TOC and search. */
  outline: readonly DocHeading[];
}

/** Build-time search data: display fields are derived from page metadata. */
export interface DocsSearchIndex {
  /** Lowercased page haystack (title, nav title, source, group, subgroup). */
  page: readonly string[];
  /** Lowercased subject haystack used for heading rows (title, nav title, source). */
  heading: readonly string[];
}

export interface DocsBuildData {
  groups: readonly DocGroup[];
  pages: readonly DocPageMeta[];
  search: DocsSearchIndex;
  /** Rendered HTML keyed by slug; only emitted into the SSR virtual module. */
  htmlBySlug: Readonly<Record<string, string>>;
}

export interface DocSearchHit {
  kind: "page" | "heading";
  title: string;
  context: string;
  href: string;
}

export interface DocSearchResults {
  pages: DocSearchHit[];
  headings: DocSearchHit[];
  pageTotal: number;
  headingTotal: number;
}

export interface SearchToken {
  text: string;
  match: boolean;
}
