/* Public docs barrel: metadata/registry, search, and prefetch helpers. */
export {
  DOC_GROUPS,
  DOC_NAV_GROUPS,
  DOC_PAGES,
  DOC_PAGES_BY_SLUG,
  DOC_PAGE_METAS,
  getDocMeta,
  getDocNeighbors,
  getDocPage,
  resolveDocPage,
  resolveDocSlug,
} from "./registry";
export type {
  DocGroupId,
  DocHeading,
  DocKind,
  DocNavGroup,
  DocNavLink,
  DocNeighbors,
  DocPage,
  DocPageMeta,
} from "./registry";
export { buildSearchTokens, searchDocs } from "./search";
export type { DocSearchHit, DocSearchResults, SearchToken } from "./types";
export { DOCS_PREFETCH_PATHS } from "./prefetch";
export { copyText } from "./clipboard";
