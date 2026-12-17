/**
 * Docs prefetch warm list. Individual doc pages are prefetched on hover /
 * focus / touch intent by `installRoutePrefetch`; only the home route is
 * warmed after idle so the docs tree never floods the network.
 */
export const DOCS_PREFETCH_PATHS: readonly string[] = ["/", "/docs/"];
