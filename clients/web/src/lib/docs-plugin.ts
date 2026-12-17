/* Build/dev-time docs pipeline.
 *
 * Reads the markdown and proto sources in Node, renders them once with
 * `marked`, and serves the result through `virtual:chat-docs`. The browser
 * bundle receives metadata (nav/search/TOC) only; rendered HTML is emitted
 * exclusively into the SSR environment so it is never shipped or duplicated
 * in client JS.
 */

import fs from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";
import { DOC_GROUPS, DOC_SOURCES } from "./docs-sources.ts";
import { renderCodePage, renderMarkdown } from "./docs-render.ts";
import type { DocHeading, DocPageMeta, DocsBuildData } from "./docs/types";

const VIRTUAL_ID = "virtual:chat-docs";
const RESOLVED_ID = `\0${VIRTUAL_ID}`;
const MODULE_START = "\0chat-docs-module:";
/** Repo root relative to the Vite root (`clients/web`), i.e. `chat/`. */
const DEFAULT_REPO_ROOT = path.resolve(process.cwd(), "../..");

interface CacheEntry {
  root: string;
  data: DocsBuildData;
}

let cache: CacheEntry | null = null;

/** Clears the in-memory render cache (called when a watched source changes). */
export function clearDocsCache(): void {
  cache = null;
}

function readSource(root: string, source: string): string {
  try {
    return fs.readFileSync(path.resolve(root, source), "utf8");
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`[chat-docs] Cannot read docs source "${source}": ${reason}`);
  }
}

function docHref(slug: string): string {
  return `/docs/${slug}/`;
}

function buildDocsData(root: string): DocsBuildData {
  const sourceIndex = new Map(DOC_SOURCES.map((definition, index) => [definition.source, index]));
  const rawBySlug = new Map(
    DOC_SOURCES.map((definition) => [definition.slug, readSource(root, definition.source)]),
  );
  const groupLabels = new Map(DOC_GROUPS.map((group) => [group.id, group.label]));

  const pages: DocPageMeta[] = [];
  const htmlBySlug: Record<string, string> = {};
  const pageSearch: string[] = [];
  const headingSearch: string[] = [];

  for (const definition of DOC_SOURCES) {
    const raw = rawBySlug.get(definition.slug) ?? "";
    const kind = definition.kind ?? "markdown";
    const groupLabel = groupLabels.get(definition.group) ?? "";
    let title: string;
    let html: string;
    let outline: DocHeading[];

    if (kind === "code") {
      const rendered = renderCodePage(raw, definition.language ?? "text", definition.navTitle);
      title = rendered.title ?? definition.navTitle;
      html = rendered.html;
      outline = [];
    } else {
      const rendered = renderMarkdown(raw, {
        sourcePath: definition.source,
        resolveDocSource: (source) => {
          const index = sourceIndex.get(source);
          if (index === undefined) return null;
          const target = DOC_SOURCES[index];
          return target ? docHref(target.slug) : null;
        },
      });
      title = rendered.title ?? definition.navTitle;
      html = rendered.html;
      outline = rendered.headings.filter(
        (heading) => heading.depth === 2 || heading.depth === 3,
      );
    }

    pages.push({
      slug: definition.slug,
      source: definition.source,
      group: definition.group,
      groupLabel,
      subgroup: definition.subgroup,
      navTitle: definition.navTitle,
      title,
      kind,
      outline,
    });
    htmlBySlug[definition.slug] = html;

    const subject = `${definition.navTitle} ${title} ${definition.source}`.toLowerCase();
    pageSearch.push(`${subject} ${groupLabel} ${definition.subgroup ?? ""}`.toLowerCase());
    headingSearch.push(subject);
  }

  return {
    groups: DOC_GROUPS,
    pages,
    search: { page: pageSearch, heading: headingSearch },
    htmlBySlug,
  };
}

export function getDocsBuildData(root = DEFAULT_REPO_ROOT): DocsBuildData {
  if (cache?.root === root) return cache.data;
  const data = buildDocsData(root);
  cache = { root, data };
  return data;
}

function serializeDocsModule(data: DocsBuildData, includeHtml: boolean): string {
  const html = includeHtml ? data.htmlBySlug : {};
  return [
    `export const DOC_GROUPS = ${JSON.stringify(data.groups)};`,
    `export const DOC_PAGE_METAS = ${JSON.stringify(data.pages)};`,
    `export const DOC_PAGE_SEARCH = ${JSON.stringify(data.search.page)};`,
    `export const DOC_HEADING_SEARCH = ${JSON.stringify(data.search.heading)};`,
    `export const DOC_PAGE_HTML = ${JSON.stringify(html)};`,
  ].join("\n");
}

/**
 * Vite plugin serving `virtual:chat-docs`. In dev, source changes invalidate
 * the render cache + module and trigger a full reload (native SSR pages).
 */
export function chatDocsPlugin(): Plugin {
  let root = DEFAULT_REPO_ROOT;

  // Non-analyzable dynamic import specifier for per-environment code modules.
  const moduleIdFor = (consumer: string) => `${MODULE_START}${consumer}`;

  return {
    name: "chat-docs",
    enforce: "pre",
    configResolved(config) {
      root = path.resolve(config.root, "../..");
    },
    resolveId(source) {
      if (source === VIRTUAL_ID) return RESOLVED_ID;
      if (source.startsWith(MODULE_START)) return source;
      return null;
    },
    load(id) {
      if (id === RESOLVED_ID) {
        const consumer = this.environment?.config?.consumer === "server" ? "server" : "client";
        return `export * from ${JSON.stringify(moduleIdFor(consumer))};`;
      }
      if (id.startsWith(MODULE_START)) {
        const includeHtml = id === moduleIdFor("server");
        return serializeDocsModule(getDocsBuildData(root), includeHtml);
      }
      return null;
    },
    configureServer(server) {
      const watched = new Set(
        DOC_SOURCES.map((definition) => path.resolve(root, definition.source)),
      );
      server.watcher.add([...watched]);

      const onSourceChange = (file: string) => {
        if (!watched.has(path.resolve(file))) return;
        clearDocsCache();
        const ids = [
          RESOLVED_ID,
          `${MODULE_START}server`,
          `${MODULE_START}client`,
        ];
        for (const environment of Object.values(server.environments)) {
          for (const id of ids) {
            const mod = environment.moduleGraph.getModuleById(id);
            if (mod) environment.moduleGraph.invalidateModule(mod);
          }
        }
        server.ws.send({ type: "full-reload" });
      };

      server.watcher.on("change", onSourceChange);
      server.watcher.on("add", onSourceChange);
      server.httpServer?.once("close", () => {
        server.watcher.off("change", onSourceChange);
        server.watcher.off("add", onSourceChange);
      });
    },
  };
}
