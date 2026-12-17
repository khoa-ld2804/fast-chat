declare module "virtual:chat-docs" {
  import type { DocGroup, DocPageMeta } from "./types";

  export const DOC_GROUPS: readonly DocGroup[];
  export const DOC_PAGE_METAS: readonly DocPageMeta[];
  /** Lowercased page haystacks, parallel to DOC_PAGE_METAS. */
  export const DOC_PAGE_SEARCH: readonly string[];
  /** Lowercased heading subject haystacks, parallel to DOC_PAGE_METAS. */
  export const DOC_HEADING_SEARCH: readonly string[];
  /** Pre-rendered page HTML; populated in SSR builds only, empty in the client bundle. */
  export const DOC_PAGE_HTML: Readonly<Record<string, string>>;
}
