# FigCraft parity — Fast Chat Notebook

Date: 2026-12-22. Source of truth: `design/figcraft/FastChat-Notebook.figcraft`.
Machine-readable inventory: `component-catalog.json`; manifest:
`design/component-manifest.json`; repo validator:
`python3 design/validate_component_parity.py`.

## Component coverage

| Axis | Count |
|---|---:|
| Canonical components in manifest | 51 |
| Native FigCraft component sets | **51** |
| Native FigCraft variants | **158** |
| — 42 current Rune kit catalog families | 42 sets / 123 variants |
| — 9 manifest composites/primitives (C4/C7) | 9 sets / 35 variants |
| Obsolete pre-cleanup sets (`SectionHeader`, `Checklist`, `StatTile`, `ChoiceTile`) | 0 |
| `design.figcraft` manifest status | **51 exact / 0 mapped / 0 partial / 0 missing** |

The 9 composites/primitives added from `design/component-manifest.json`:

| Family | Set variants |
|---|---|
| `Comment` | `State` Open / Resolved / Author / Actions (4) |
| `DocTreeRow` | `State × Depth` Active/Inactive × Root/Nested (4) |
| `ForumPostCard` | `State` Open / Pinned / Resolved / Unread (4) |
| `TaskCard` | `State` Default / Selected / Dragging / Done (4) |
| `ThemeSwatchTile` | `Theme` NotebookLight / NotebookDark / GraphiteLight / GraphiteDark (4) |
| `VoteRail` | `State` Upvoted / Neutral / Downvoted (3) |
| `RichContent` | `Kind` Markdown / CodeBlock / LinkMention / Attachments / InlineMedia / Quote (6) |
| `Tooltip` | `Side` Top / Bottom / Left / Right (4) |
| `GradientMark` | `Variant` Inline / WithRule (2) |

The 42 original kit families keep the axes in `clients/rune/crates/chat-ui/src/kit/mod.rs` (now 51 CATALOG entries after the 9 composites/primitives below were added to the kit)
(`Button` Tone×Size 5×3, `IconButton` 3, `Switch` 3, `Checkbox` 3, `Kbd` 2,
`Badge` 8, `CountBadge` 2, `Tabs` 3, `SegmentedControl` 2, `Dropdown` 3,
`Spinner` 3, `Skeleton` 3, `ProgressBar` 3, `Card` 5, `CardHeader` 2,
`Divider` 3, `EmptyState` 2, `Callout` 4, `Toast` 3, `Field` 4,
`AttachmentCard` 3, `PresenceDot` 4, `Avatar` 4, `AvatarStack` 2, `RoomRow` 3,
`NavItem` 2, `RailItem` 2, `UserRow` 3, `SearchField` 2, `LabelChip` 3,
`PriorityBadge` 4, `MessageBubble` 4, `Composer` 2, `ChatHeader` 2,
`DayDivider` 2, `TypingIndicator` 1, `PageHeader` 2, `DialogPanel` 2,
`OverlayPanel` 2, `SearchResultRow` 2, `SettingsSection` 2, `SettingsRow` 2).

Validation chain:

1. `scripts/validate_native.py` — archive ↔ manifest ↔ catalog ↔ tokens:
   set names, per-set variant counts, 88 variables / 2 collections / Light+Dark,
   required boards, obsolete-set absence, font list, bound nodes, instances.
2. `design/validate_component_parity.py` — manifest internal consistency, closure
   coverage for every blocking `(component, surface)` gap, and live FigCraft
   catalog cross-check (`artifactSets`, `artifactVariants`, names, variants).

## Surfaces / screens

All 46 boards on 10 pages are native FigCraft documents (no imported Penpot
layers remain). Library, foundation and composite boards use native instances;
the live-parity screen boards (pages 03–09) are rebuilt from the running web
app with flat primitive layers bound to Notebook variables.

| Surface | Screens |
|---|---|
| Web + PC desktop (1440×900) | Foundations tokens, 51-set library, States/overlays, Auth sign-in/sign-up, global Search overlay, Chat light + dark + thread + empty, Forum feed + detail + new post, Docs home + editor + preview/outline + history/conflict, Projects overview/tasks + Kanban + task detail, Workspace + Settings (appearance/security/notifications), Composites matrix/applied |
| Native mobile (390×844-class) | States stack, Auth sign-in/verify code, Search results, Chat light + thread + empty + channel list, Forum feed + thread, Docs home + editor/outline, Projects home/tasks + board + task bottom sheet, Workspace + settings index/appearance/security/notifications |

Dark mode: component library and foundation layers use bound fills/strokes;
screen paints on pages 03–09 are bound to `Notebook/color.*` where a token
matches (`variable.bind`), so switching the Notebook collection mode to Dark
re-renders those layers (previews for Foundations, Library, Chat and
Auth/Search are exported both ways). Two Chat desktop boards exist as explicit
light and dark duplicates; all other boards follow the collection mode.

## Honest scope notes

- **FigCraft surface is complete; implementation parity is tracked elsewhere.**
  The manifest records desktop/mobile `unused` for 23 kit families (14 retained
  `TODO(native)` + the 9 kit-added composites awaiting native screen call sites,
  closure C2–C4) and Penpot source staleness (C5–C6). Those belong to the
  Rune/web/Penpot workers; the FigCraft design source covers all 51 canonically
  and has a real master for every family.
- **Screens are live-app parity rebuilds of the web/PC/mobile app.** Layouts,
  copy and components on pages 03–09 match the running app; pages 01, 02 and 10
  carry the native library and schematic composite specimens.
- **No runtime claim for auto-layout/prototyping/collab server.** This
  migration uses frames, text, shapes, variables/collections/modes, component
  sets, variant properties, instances and PNG export — all exercised through
  `figcraft-cli run`/`export`.
- **Fonts:** rendered with the repo TTFs (Bricolage Grotesque, Caveat, Geist,
  Geist Mono, Patrick Hand + Inter/JetBrains Mono) via a private
  `XDG_DATA_HOME`; `missingFonts: []`.
- **Binary not committed:** install with `scripts/setup_figcraft.sh`
  (release v0.21.0, SHA-256 pinned).
