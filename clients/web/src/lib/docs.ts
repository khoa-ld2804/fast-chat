import { renderCodePage, renderMarkdown, type DocHeading } from "./docs-render";

import README_RAW from "../../../../README.md?raw";
import AGENTS_RAW from "../../../../AGENTS.md?raw";
import WEB_README_RAW from "../../../../clients/web/README.md?raw";
import DOC_01_RAW from "../../../../docs/01-architecture.md?raw";
import DOC_02_RAW from "../../../../docs/02-api-and-realtime.md?raw";
import DOC_03_RAW from "../../../../docs/03-data-and-durability.md?raw";
import DOC_04_RAW from "../../../../docs/04-clients-and-design.md?raw";
import DOC_05_RAW from "../../../../docs/05-delivery-plan.md?raw";
import DOC_06_RAW from "../../../../docs/06-diagrams.md?raw";
import DOC_07_RAW from "../../../../docs/07-tech-choices.md?raw";
import DOC_08_RAW from "../../../../docs/08-principles-and-slos.md?raw";
import DOC_09_RAW from "../../../../docs/09-testing-strategy.md?raw";
import DOC_10_RAW from "../../../../docs/10-limits-and-errors.md?raw";
import CHAT_PROTO_RAW from "../../../../proto/chat/v1/chat.proto?raw";
import EVENTS_PROTO_RAW from "../../../../proto/chat/v1/events.proto?raw";
import CHAT_DESIGN_RAW from "../../../../skills/chat-design/SKILL.md?raw";
import EVERFOREST_RAW from "../../../../design/palette/everforest/palette.md?raw";
import FRONTEND_DESIGN_RAW from "../../../../skills/frontend-design/SKILL.md?raw";
import BRAND_GUIDELINES_RAW from "../../../../skills/brand-guidelines/SKILL.md?raw";
import THEME_FACTORY_RAW from "../../../../skills/theme-factory/SKILL.md?raw";
import THEME_ARCTIC_FROST_RAW from "../../../../skills/theme-factory/themes/arctic-frost.md?raw";
import THEME_BOTANICAL_GARDEN_RAW from "../../../../skills/theme-factory/themes/botanical-garden.md?raw";
import THEME_DESERT_ROSE_RAW from "../../../../skills/theme-factory/themes/desert-rose.md?raw";
import THEME_FOREST_CANOPY_RAW from "../../../../skills/theme-factory/themes/forest-canopy.md?raw";
import THEME_GOLDEN_HOUR_RAW from "../../../../skills/theme-factory/themes/golden-hour.md?raw";
import THEME_MIDNIGHT_GALAXY_RAW from "../../../../skills/theme-factory/themes/midnight-galaxy.md?raw";
import THEME_MODERN_MINIMALIST_RAW from "../../../../skills/theme-factory/themes/modern-minimalist.md?raw";
import THEME_OCEAN_DEPTHS_RAW from "../../../../skills/theme-factory/themes/ocean-depths.md?raw";
import THEME_SUNSET_BOULEVARD_RAW from "../../../../skills/theme-factory/themes/sunset-boulevard.md?raw";
import THEME_TECH_INNOVATION_RAW from "../../../../skills/theme-factory/themes/tech-innovation.md?raw";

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

export const DOC_GROUPS: readonly DocGroup[] = [
  { id: "current", label: "Current docs" },
  { id: "specs", label: "Current spec docs" },
  { id: "planning", label: "Planning docs" },
  { id: "implementing", label: "Implementing docs" },
  { id: "protocol", label: "Protocol" },
  { id: "reference", label: "Skills & reference" },
];

interface DocDefinition {
  slug: string;
  source: string;
  group: DocGroupId;
  navTitle: string;
  subgroup?: string;
  kind?: DocKind;
  language?: string;
  raw: string;
}

export interface DocPage {
  slug: string;
  source: string;
  group: DocGroupId;
  groupLabel: string;
  subgroup?: string;
  navTitle: string;
  title: string;
  kind: DocKind;
  language?: string;
  html: string;
  headings: DocHeading[];
  outline: DocHeading[];
  order: number;
}

const THEME_GROUP = "Theme files";

const DEFINITIONS: readonly DocDefinition[] = [
  // Current docs
  { slug: "overview", source: "README.md", group: "current", navTitle: "Overview", raw: README_RAW },
  { slug: "agents", source: "AGENTS.md", group: "current", navTitle: "Agent guide", raw: AGENTS_RAW },
  {
    slug: "preview-app",
    source: "clients/web/README.md",
    group: "current",
    navTitle: "Preview app",
    raw: WEB_README_RAW,
  },

  // Current spec docs
  {
    slug: "01-architecture",
    source: "docs/01-architecture.md",
    group: "specs",
    navTitle: "01 Architecture",
    raw: DOC_01_RAW,
  },
  {
    slug: "02-api-and-realtime",
    source: "docs/02-api-and-realtime.md",
    group: "specs",
    navTitle: "02 API & realtime",
    raw: DOC_02_RAW,
  },
  {
    slug: "03-data-and-durability",
    source: "docs/03-data-and-durability.md",
    group: "specs",
    navTitle: "03 Data & durability",
    raw: DOC_03_RAW,
  },
  {
    slug: "04-clients-and-design",
    source: "docs/04-clients-and-design.md",
    group: "specs",
    navTitle: "04 Clients & design",
    raw: DOC_04_RAW,
  },

  // Planning docs
  {
    slug: "05-delivery-plan",
    source: "docs/05-delivery-plan.md",
    group: "planning",
    navTitle: "05 Delivery plan",
    raw: DOC_05_RAW,
  },
  {
    slug: "06-diagrams",
    source: "docs/06-diagrams.md",
    group: "planning",
    navTitle: "06 Diagrams",
    raw: DOC_06_RAW,
  },
  {
    slug: "07-tech-choices",
    source: "docs/07-tech-choices.md",
    group: "planning",
    navTitle: "07 Tech choices",
    raw: DOC_07_RAW,
  },
  {
    slug: "08-principles-and-slos",
    source: "docs/08-principles-and-slos.md",
    group: "planning",
    navTitle: "08 Principles & SLOs",
    raw: DOC_08_RAW,
  },
  {
    slug: "09-testing-strategy",
    source: "docs/09-testing-strategy.md",
    group: "planning",
    navTitle: "09 Testing strategy",
    raw: DOC_09_RAW,
  },
  {
    slug: "10-limits-and-errors",
    source: "docs/10-limits-and-errors.md",
    group: "planning",
    navTitle: "10 Limits & errors",
    raw: DOC_10_RAW,
  },

  // Implementing docs
  {
    slug: "chat-design",
    source: "skills/chat-design/SKILL.md",
    group: "implementing",
    navTitle: "Design conventions",
    raw: CHAT_DESIGN_RAW,
  },
  {
    slug: "everforest-palette",
    source: "design/palette/everforest/palette.md",
    group: "implementing",
    navTitle: "Everforest palette",
    raw: EVERFOREST_RAW,
  },

  // Protocol
  {
    slug: "chat-proto",
    source: "proto/chat/v1/chat.proto",
    group: "protocol",
    navTitle: "chat.proto",
    kind: "code",
    language: "protobuf",
    raw: CHAT_PROTO_RAW,
  },
  {
    slug: "events-proto",
    source: "proto/chat/v1/events.proto",
    group: "protocol",
    navTitle: "events.proto",
    kind: "code",
    language: "protobuf",
    raw: EVENTS_PROTO_RAW,
  },

  // Skills & reference
  {
    slug: "frontend-design",
    source: "skills/frontend-design/SKILL.md",
    group: "reference",
    navTitle: "Frontend design",
    raw: FRONTEND_DESIGN_RAW,
  },
  {
    slug: "brand-guidelines",
    source: "skills/brand-guidelines/SKILL.md",
    group: "reference",
    navTitle: "Brand guidelines",
    raw: BRAND_GUIDELINES_RAW,
  },
  {
    slug: "theme-factory",
    source: "skills/theme-factory/SKILL.md",
    group: "reference",
    navTitle: "Theme factory",
    raw: THEME_FACTORY_RAW,
  },
  {
    slug: "theme-arctic-frost",
    source: "skills/theme-factory/themes/arctic-frost.md",
    group: "reference",
    subgroup: THEME_GROUP,
    navTitle: "Arctic frost",
    raw: THEME_ARCTIC_FROST_RAW,
  },
  {
    slug: "theme-botanical-garden",
    source: "skills/theme-factory/themes/botanical-garden.md",
    group: "reference",
    subgroup: THEME_GROUP,
    navTitle: "Botanical garden",
    raw: THEME_BOTANICAL_GARDEN_RAW,
  },
  {
    slug: "theme-desert-rose",
    source: "skills/theme-factory/themes/desert-rose.md",
    group: "reference",
    subgroup: THEME_GROUP,
    navTitle: "Desert rose",
    raw: THEME_DESERT_ROSE_RAW,
  },
  {
    slug: "theme-forest-canopy",
    source: "skills/theme-factory/themes/forest-canopy.md",
    group: "reference",
    subgroup: THEME_GROUP,
    navTitle: "Forest canopy",
    raw: THEME_FOREST_CANOPY_RAW,
  },
  {
    slug: "theme-golden-hour",
    source: "skills/theme-factory/themes/golden-hour.md",
    group: "reference",
    subgroup: THEME_GROUP,
    navTitle: "Golden hour",
    raw: THEME_GOLDEN_HOUR_RAW,
  },
  {
    slug: "theme-midnight-galaxy",
    source: "skills/theme-factory/themes/midnight-galaxy.md",
    group: "reference",
    subgroup: THEME_GROUP,
    navTitle: "Midnight galaxy",
    raw: THEME_MIDNIGHT_GALAXY_RAW,
  },
  {
    slug: "theme-modern-minimalist",
    source: "skills/theme-factory/themes/modern-minimalist.md",
    group: "reference",
    subgroup: THEME_GROUP,
    navTitle: "Modern minimalist",
    raw: THEME_MODERN_MINIMALIST_RAW,
  },
  {
    slug: "theme-ocean-depths",
    source: "skills/theme-factory/themes/ocean-depths.md",
    group: "reference",
    subgroup: THEME_GROUP,
    navTitle: "Ocean depths",
    raw: THEME_OCEAN_DEPTHS_RAW,
  },
  {
    slug: "theme-sunset-boulevard",
    source: "skills/theme-factory/themes/sunset-boulevard.md",
    group: "reference",
    subgroup: THEME_GROUP,
    navTitle: "Sunset boulevard",
    raw: THEME_SUNSET_BOULEVARD_RAW,
  },
  {
    slug: "theme-tech-innovation",
    source: "skills/theme-factory/themes/tech-innovation.md",
    group: "reference",
    subgroup: THEME_GROUP,
    navTitle: "Tech innovation",
    raw: THEME_TECH_INNOVATION_RAW,
  },
];

const SOURCE_TO_SLUG: ReadonlyMap<string, string> = new Map(
  DEFINITIONS.map((definition) => [definition.source, definition.slug]),
);

function buildPage(definition: DocDefinition, order: number): DocPage {
  const groupLabel = DOC_GROUPS.find((group) => group.id === definition.group)?.label ?? "";
  const kind = definition.kind ?? "markdown";
  const base = {
    slug: definition.slug,
    source: definition.source,
    group: definition.group,
    groupLabel,
    subgroup: definition.subgroup,
    navTitle: definition.navTitle,
    kind,
    language: definition.language,
    order,
  };

  if (kind === "code") {
    const rendered = renderCodePage(
      definition.raw,
      definition.language ?? "text",
      definition.navTitle,
    );
    return {
      ...base,
      title: rendered.title ?? definition.navTitle,
      html: rendered.html,
      headings: rendered.headings,
      outline: [],
    };
  }

  const rendered = renderMarkdown(definition.raw, {
    sourcePath: definition.source,
    resolveDocSource: (source) => {
      const slug = SOURCE_TO_SLUG.get(source);
      return slug ? `/docs/${slug}/` : null;
    },
  });

  return {
    ...base,
    title: rendered.title ?? definition.navTitle,
    html: rendered.html,
    headings: rendered.headings,
    outline: rendered.headings.filter((heading) => heading.depth === 2 || heading.depth === 3),
  };
}

export const DOC_PAGES: readonly DocPage[] = DEFINITIONS.map((definition, order) =>
  buildPage(definition, order),
);

export const DOC_PAGES_BY_SLUG: ReadonlyMap<string, DocPage> = new Map(
  DOC_PAGES.map((page) => [page.slug, page]),
);

export interface DocNavGroup extends DocGroup {
  pages: DocPage[];
}

export const DOC_NAV_GROUPS: readonly DocNavGroup[] = DOC_GROUPS.map((group) => ({
  ...group,
  pages: DOC_PAGES.filter((page) => page.group === group.id),
}));

/** Resolves the docs page for `/docs/` and `/docs/<slug>/` paths (null when unknown). */
export function resolveDocPage(pathname: string): DocPage | null {
  if (/^\/docs\/?$/.test(pathname)) return DOC_PAGES[0] ?? null;
  const match = /^\/docs\/([^/]+)\/?$/.exec(pathname);
  if (!match) return null;
  const rawSlug = match[1] ?? "";
  let slug = rawSlug;
  try {
    slug = decodeURIComponent(rawSlug);
  } catch {
    /* Keep raw slug when percent-decoding fails. */
  }
  return DOC_PAGES_BY_SLUG.get(slug) ?? null;
}

export function getDocPage(slug: string): DocPage | null {
  return DOC_PAGES_BY_SLUG.get(slug) ?? null;
}

export interface DocNeighbors {
  prev: DocPage | null;
  next: DocPage | null;
}

const NEIGHBORS: ReadonlyMap<string, DocNeighbors> = new Map(
  DOC_PAGES.map((page, index) => [
    page.slug,
    { prev: DOC_PAGES[index - 1] ?? null, next: DOC_PAGES[index + 1] ?? null },
  ]),
);

export function getDocNeighbors(slug: string): DocNeighbors {
  return NEIGHBORS.get(slug) ?? { prev: null, next: null };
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

interface SearchEntry {
  hit: DocSearchHit;
  haystack: string;
  order: number;
}

const SEARCH_ENTRIES: readonly SearchEntry[] = DOC_PAGES.flatMap((page) => {
  const pageHit: DocSearchHit = {
    kind: "page",
    title: page.navTitle,
    context: page.title !== page.navTitle ? page.title : page.source,
    href: `/docs/${page.slug}/`,
  };
  const pageEntry: SearchEntry = {
    hit: pageHit,
    haystack: `${page.navTitle} ${page.title} ${page.source} ${page.groupLabel} ${page.subgroup ?? ""}`.toLowerCase(),
    order: page.order * 10000,
  };
  const headingEntries: SearchEntry[] = page.outline.map((heading, index) => ({
    hit: {
      kind: "heading",
      title: heading.text,
      context: page.navTitle,
      href: `/docs/${page.slug}/#${heading.id}`,
    },
    haystack: `${heading.text} ${page.navTitle} ${page.title} ${page.source}`.toLowerCase(),
    order: page.order * 10000 + index + 1,
  }));
  return [pageEntry, ...headingEntries];
});

const MAX_PAGES = 12;
const MAX_HEADINGS = 20;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function scoreEntry(entry: SearchEntry, terms: readonly string[], phrase: string): number {
  const title = entry.hit.title.toLowerCase();
  let score = entry.hit.kind === "page" ? 20 : 0;
  if (title === phrase) score += 100;
  else if (title.startsWith(phrase)) score += 60;
  else if (new RegExp(`(^|[^a-z0-9])${escapeRegExp(phrase)}`).test(title)) score += 35;
  else if (title.includes(phrase)) score += 20;

  for (const term of terms) {
    if (title.startsWith(term)) score += 14;
    else if (new RegExp(`(^|[^a-z0-9])${escapeRegExp(term)}`).test(title)) score += 8;
  }
  return score;
}

export function searchDocs(query: string, maxPages = MAX_PAGES, maxHeadings = MAX_HEADINGS): DocSearchResults {
  const phrase = query.trim().toLowerCase().replace(/\s+/g, " ");
  if (!phrase) return { pages: [], headings: [], pageTotal: 0, headingTotal: 0 };

  const terms = phrase.split(" ").filter(Boolean);
  const matched = SEARCH_ENTRIES.filter((entry) =>
    terms.every((term) => entry.haystack.includes(term)),
  )
    .map((entry) => ({ entry, score: scoreEntry(entry, terms, phrase) }))
    .sort((a, b) => b.score - a.score || a.entry.order - b.entry.order)
    .map(({ entry }) => entry);

  const pageHits = matched.filter((entry) => entry.hit.kind === "page");
  const headingHits = matched.filter((entry) => entry.hit.kind === "heading");

  return {
    pages: pageHits.slice(0, maxPages).map((entry) => entry.hit),
    headings: headingHits.slice(0, maxHeadings).map((entry) => entry.hit),
    pageTotal: pageHits.length,
    headingTotal: headingHits.length,
  };
}
