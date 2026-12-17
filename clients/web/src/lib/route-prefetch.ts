/* Lightweight native-anchor route prefetching.
 *
 * No SPA interception: anchors stay native SSR `<a>` elements. After load/idle
 * we warm the key route documents with low-priority `<link rel="prefetch">`,
 * and on hover/focus/touch intent we prefetch the target before a click lands.
 * Browser HTTP cache makes the subsequent navigation/SSR response instant under
 * slow connections. Speculation Rules cover conservative pointerdown prefetch.
 */

import { DOCS_PREFETCH_PATHS } from "./docs/prefetch";

export const SPECULATION_RULES = JSON.stringify({
  prefetch: [{ where: { href_matches: "/*" }, eagerness: "conservative" }],
});

export const DEFAULT_PREFETCH_PATHS: readonly string[] = DOCS_PREFETCH_PATHS;

interface NetworkInformationLike {
  saveData?: boolean;
}

function prefersReducedData(): boolean {
  if (typeof navigator === "undefined") return false;
  const connection = (navigator as Navigator & { connection?: NetworkInformationLike }).connection;
  return connection?.saveData === true;
}

function resolveInternalUrl(rawHref: string): URL | null {
  try {
    const url = new URL(rawHref, window.location.href);
    if (url.origin !== window.location.origin) return null;
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url;
  } catch {
    return null;
  }
}

function documentKey(url: URL): string {
  return `${url.pathname}${url.search}`;
}

/**
 * Install idle + intent prefetch listeners. Returns a cleanup function.
 * `paths` are route documents to warm once the page is loaded and idle.
 */
export function installRoutePrefetch(paths: readonly string[] = DEFAULT_PREFETCH_PATHS): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") return () => {};
  if (prefersReducedData()) return () => {};

  const prefetched = new Set<string>();
  const links = new Set<HTMLLinkElement>();
  let idleId: number | null = null;
  let timerId: number | null = null;
  let disposed = false;

  const addPrefetch = (url: URL): void => {
    if (disposed) return;
    if (url.pathname === window.location.pathname && url.search === window.location.search) return;
    const key = documentKey(url);
    if (prefetched.has(key)) return;
    prefetched.add(key);
    if (document.head.querySelector(`link[rel="prefetch"][data-route-prefetch="true"][href="${CSS.escape(url.href)}"]`)) {
      return;
    }
    const link = document.createElement("link");
    link.rel = "prefetch";
    link.href = url.href;
    link.as = "document";
    link.setAttribute("data-route-prefetch", "true");
    document.head.appendChild(link);
    links.add(link);
  };

  const prefetchPath = (path: string): void => {
    const url = resolveInternalUrl(path);
    if (url) addPrefetch(url);
  };

  const onIntent = (event: Event): void => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const anchor = target.closest<HTMLAnchorElement>("a[href]");
    if (!anchor) return;
    if (anchor.hasAttribute("download") || anchor.target === "_blank" || anchor.hasAttribute("data-no-prefetch")) {
      return;
    }
    const href = anchor.getAttribute("href");
    if (!href || href.startsWith("#")) return;
    const url = resolveInternalUrl(href);
    if (!url) return;
    url.hash = "";
    addPrefetch(url);
  };

  const warmIdleRoutes = (): void => {
    if (disposed) return;
    for (const path of paths) prefetchPath(path);
  };

  const scheduleIdleWarm = (): void => {
    if (disposed) return;
    if ("requestIdleCallback" in window) {
      idleId = window.requestIdleCallback(() => warmIdleRoutes(), { timeout: 900 });
    }
    timerId = window.setTimeout(() => {
      if (idleId !== null && "cancelIdleCallback" in window) window.cancelIdleCallback(idleId);
      idleId = null;
      warmIdleRoutes();
    }, 950);
  };

  const events: readonly [string, boolean][] = [
    ["pointerover", false],
    ["pointerenter", true],
    ["mouseover", false],
    ["focusin", true],
    ["touchstart", false],
  ];
  for (const [type, capture] of events) {
    document.addEventListener(type, onIntent, { capture, passive: type !== "focusin" });
  }

  if (document.readyState === "complete") {
    scheduleIdleWarm();
  } else {
    window.addEventListener("load", scheduleIdleWarm, { once: true });
  }

  return () => {
    disposed = true;
    window.removeEventListener("load", scheduleIdleWarm);
    if (idleId !== null && "cancelIdleCallback" in window) window.cancelIdleCallback(idleId);
    if (timerId !== null) window.clearTimeout(timerId);
    for (const [type, capture] of events) document.removeEventListener(type, onIntent, { capture });
    for (const link of links) link.remove();
    links.clear();
  };
}
