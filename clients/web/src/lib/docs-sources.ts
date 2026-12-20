/* Build-time docs manifest.
 *
 * Single source of truth for which repo files become `/docs/<slug>/` pages,
 * their grouping, and navigation order. Read only by `docs-plugin.ts` in Node;
 * never import this from client code.
 */

import type { DocGroup, DocGroupId, DocKind } from "./docs/types";

export interface DocSourceDefinition {
  slug: string;
  /** Repo-relative source path. */
  source: string;
  group: DocGroupId;
  navTitle: string;
  subgroup?: string;
  kind?: DocKind;
  language?: string;
}

export const DOC_GROUPS: readonly DocGroup[] = [
  { id: "current", label: "Current docs" },
  { id: "specs", label: "Current spec docs" },
  { id: "planning", label: "Planning docs" },
  { id: "implementing", label: "Implementing docs" },
  { id: "protocol", label: "Protocol" },
  { id: "reference", label: "Skills & reference" },
];

const THEME_GROUP = "Theme files";

export const DOC_SOURCES: readonly DocSourceDefinition[] = [
  // Current docs
  { slug: "overview", source: "README.md", group: "current", navTitle: "Overview" },
  { slug: "agents", source: "AGENTS.md", group: "current", navTitle: "Agent guide" },
  {
    slug: "preview-app",
    source: "clients/web/README.md",
    group: "current",
    navTitle: "Preview app",
  },

  // Current spec docs
  {
    slug: "01-architecture",
    source: "docs/01-architecture.md",
    group: "specs",
    navTitle: "01 Architecture",
  },
  {
    slug: "02-api-and-realtime",
    source: "docs/02-api-and-realtime.md",
    group: "specs",
    navTitle: "02 API & realtime",
  },
  {
    slug: "03-data-and-durability",
    source: "docs/03-data-and-durability.md",
    group: "specs",
    navTitle: "03 Data & durability",
  },
  {
    slug: "04-clients-and-design",
    source: "docs/04-clients-and-design.md",
    group: "specs",
    navTitle: "04 Clients & design",
  },

  // Planning docs
  {
    slug: "05-delivery-plan",
    source: "docs/05-delivery-plan.md",
    group: "planning",
    navTitle: "05 Delivery plan",
  },
  {
    slug: "06-diagrams",
    source: "docs/06-diagrams.md",
    group: "planning",
    navTitle: "06 Diagrams",
  },
  {
    slug: "07-tech-choices",
    source: "docs/07-tech-choices.md",
    group: "planning",
    navTitle: "07 Tech choices",
  },
  {
    slug: "08-principles-and-slos",
    source: "docs/08-principles-and-slos.md",
    group: "planning",
    navTitle: "08 Principles & SLOs",
  },
  {
    slug: "09-testing-strategy",
    source: "docs/09-testing-strategy.md",
    group: "planning",
    navTitle: "09 Testing strategy",
  },
  {
    slug: "10-limits-and-errors",
    source: "docs/10-limits-and-errors.md",
    group: "planning",
    navTitle: "10 Limits & errors",
  },
  {
    slug: "11-frontend-architecture",
    source: "docs/11-frontend-architecture.md",
    group: "specs",
    navTitle: "11 Frontend architecture",
  },
  {
    slug: "12-auth-and-security",
    source: "docs/12-auth-and-security.md",
    group: "specs",
    navTitle: "12 Auth & security",
  },
  {
    slug: "13-project-management",
    source: "docs/13-project-management.md",
    group: "specs",
    navTitle: "13 Project management",
  },
  {
    slug: "14-capabilities-matrix",
    source: "docs/14-capabilities-matrix.md",
    group: "specs",
    navTitle: "14 Capabilities matrix",
  },

  // Implementing docs
  {
    slug: "chat-design",
    source: "skills/chat-design/SKILL.md",
    group: "implementing",
    navTitle: "Design conventions",
  },
  {
    slug: "everforest-palette",
    source: "design/palette/everforest/palette.md",
    group: "implementing",
    navTitle: "Everforest palette",
  },

  // Protocol
  {
    slug: "chat-proto",
    source: "proto/chat/v1/chat.proto",
    group: "protocol",
    navTitle: "chat.proto",
    kind: "code",
    language: "protobuf",
  },
  {
    slug: "events-proto",
    source: "proto/chat/v1/events.proto",
    group: "protocol",
    navTitle: "events.proto",
    kind: "code",
    language: "protobuf",
  },

  // Skills & reference
  {
    slug: "frontend-design",
    source: "skills/frontend-design/SKILL.md",
    group: "reference",
    navTitle: "Frontend design",
  },
  {
    slug: "brand-guidelines",
    source: "skills/brand-guidelines/SKILL.md",
    group: "reference",
    navTitle: "Brand guidelines",
  },
  {
    slug: "theme-factory",
    source: "skills/theme-factory/SKILL.md",
    group: "reference",
    navTitle: "Theme factory",
  },
  {
    slug: "theme-arctic-frost",
    source: "skills/theme-factory/themes/arctic-frost.md",
    group: "reference",
    subgroup: THEME_GROUP,
    navTitle: "Arctic frost",
  },
  {
    slug: "theme-botanical-garden",
    source: "skills/theme-factory/themes/botanical-garden.md",
    group: "reference",
    subgroup: THEME_GROUP,
    navTitle: "Botanical garden",
  },
  {
    slug: "theme-desert-rose",
    source: "skills/theme-factory/themes/desert-rose.md",
    group: "reference",
    subgroup: THEME_GROUP,
    navTitle: "Desert rose",
  },
  {
    slug: "theme-forest-canopy",
    source: "skills/theme-factory/themes/forest-canopy.md",
    group: "reference",
    subgroup: THEME_GROUP,
    navTitle: "Forest canopy",
  },
  {
    slug: "theme-golden-hour",
    source: "skills/theme-factory/themes/golden-hour.md",
    group: "reference",
    subgroup: THEME_GROUP,
    navTitle: "Golden hour",
  },
  {
    slug: "theme-midnight-galaxy",
    source: "skills/theme-factory/themes/midnight-galaxy.md",
    group: "reference",
    subgroup: THEME_GROUP,
    navTitle: "Midnight galaxy",
  },
  {
    slug: "theme-modern-minimalist",
    source: "skills/theme-factory/themes/modern-minimalist.md",
    group: "reference",
    subgroup: THEME_GROUP,
    navTitle: "Modern minimalist",
  },
  {
    slug: "theme-ocean-depths",
    source: "skills/theme-factory/themes/ocean-depths.md",
    group: "reference",
    subgroup: THEME_GROUP,
    navTitle: "Ocean depths",
  },
  {
    slug: "theme-sunset-boulevard",
    source: "skills/theme-factory/themes/sunset-boulevard.md",
    group: "reference",
    subgroup: THEME_GROUP,
    navTitle: "Sunset boulevard",
  },
  {
    slug: "theme-tech-innovation",
    source: "skills/theme-factory/themes/tech-innovation.md",
    group: "reference",
    subgroup: THEME_GROUP,
    navTitle: "Tech innovation",
  },
];
