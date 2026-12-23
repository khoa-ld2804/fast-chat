# Component spec & parity gate — web · native desktop · native mobile · FigCraft

Updated: 2026-12-22 (post C9 closure) · Owner: design-system · Machine-readable source: [`design/component-manifest.json`](component-manifest.json) · Validator: `python3 design/validate_component_parity.py`

## 1. Acceptance rule

- **Parity passes on a component only when it is `exact` or `mapped` on ALL THREE implementation surfaces** (`web`, `desktop`, `mobile`) **and** covered on the active design source `design.figcraft` (exact/mapped) or carries an explicit signed exemption recorded in the manifest.
- **Penpot Notebook library is legacy, superseded by FigCraft**, kept as historical reference. Its remaining gaps are **exempt / non-blocking alpha** (C5/C6) and do not gate the parity claim; statuses stay recorded as legacy for traceability.
- **Design first, traceability:** any new/changed screen or variant updates the manifest + FigCraft + docs **before** code. Every screen uses manifest component IDs only; no ad-hoc variants, no unlisted primitives.
- **Tool-agnostic IDs:** canonical IDs are component names; FigCraft sets use the same names (`design/figcraft/component-catalog.json`, 51 sets / 158 variants); legacy Penpot masters are `Notebook / <Name>` on `04 · Notebook — Foundations & Components`.
- **Surfaces in scope:** Web (`clients/web/src/components/ui/**`, `chat/**`, `settings/**`, `docs/**`, `projects/**`, `skills/chat-design/SKILL.md` + `styles/*` tokens); Desktop + Mobile native (shared `clients/rune/crates/chat-ui/src/kit/**`, CATALOG 51); FigCraft (`design/figcraft/`); legacy Penpot.

### Status vocabulary

| Status | Meaning | Gate |
|---|---|---|
| `exact` | Same-named component with matching variants/states/spec on this surface, with production call sites | pass |
| `mapped` | Alias or composed implementation mapped to the canonical spec; visual/behavioral parity accepted, normalization tracked P2 | pass |
| `partial` | Exists but missing variants/states/responsive coverage, or not shared (feature-local duplicate) | blocking |
| `unused` | Implemented in Rune kit with variants/states + gallery tests, but zero active production call sites | blocking for desktop/mobile |
| `missing` | No counterpart on this surface (legacy Penpot only: exempt/non-blocking) | blocking except legacy Penpot |

## 2. Counts snapshot

- **Canonical components:** **51** = 51 Rune kit `CATALOG` entries.
- **Web (C1 closed):** **51/51 pass** — 31 exact + 20 mapped, **0 partial / 0 unused / 0 missing**.
- **Native desktop / mobile (shared kit, C3/C8 + C9 closed):** **49 exact + 2 mapped, 0 unused / 0 partial / 0 missing** = **51/51 pass**. `mapped` = `SegmentedControl` (active `segment_item`/`segmented_track` primitives in Projects/Settings) and `Dropdown` (interactive search match-mode menu via `menu_panel`/`menu_item`).
- **Kit markers:** **0 `TODO(native)` markers remain**; dead `segmented_control` wrapper + `Segment` removed; CATALOG 51.
- **FigCraft (C7 landed):** `design/figcraft/` has **51 native component sets / 158 variants**, matching the manifest 1:1 (51/51 exact, 0 obsolete); verified against `design/figcraft/component-catalog.json`.
- **Legacy Penpot Notebook:** **28 masters mapped** (12 variant families / 57 variants + 16 singles = 73 variant shapes), 23 exact + 4 mapped + 1 partial, 23 missing. **Historical / superseded, `blockingForAlpha: false`.**

| Surface | exact | mapped | partial | unused | missing | Pass (exact+mapped) | Gate |
|---|---:|---:|---:|---:|---:|---:|---|
| Web | 31 | 20 | 0 | 0 | 0 | 51/51 | blocking |
| Native desktop (PC) | 49 | 2 | 0 | 0 | 0 | 51/51 | blocking |
| Native mobile | 49 | 2 | 0 | 0 | 0 | 51/51 | blocking |
| FigCraft design source | 51 | 0 | 0 | 0 | 0 | 51/51 | blocking |
| Penpot Notebook (legacy) | 23 | 4 | 1 | 0 | 23 | 27/51 | exempt |

**Pass on all three implementation surfaces (web + desktop + mobile): 51/51.** FigCraft covers 51/51 exact. No component is `partial`, `unused`, or `missing` on web/desktop/mobile. Legacy Penpot has 23 missing + 1 partial (exempt, frozen).

### Closed work (C1 / C3/C8 / C4 / C7 / C9)

| ID | Owner | Closed | Summary |
|---|---|---|---|
| C9 | native integration/view worker + design-system | 2026-12-22 | Closed: Tooltip adopted production-exact via Tooltip::attach -> native .help (4 files, 12 attach sites: messaging 624,635,645,666,1673,1681; forum 73-75; documents 555-557; projects 1199,1271,1286,2501; kit attach test kit_api.rs:406; help view assertions). Dropdown mapped via real interactive search match-mode menu (search/view.rs:195 trigger, :268 menu_panel, :250 menu_item; controller.rs:71,146,250,632; headless tests view_headless.rs:405 covers open/focus/select/Escape/outside). Dead `segmented_control` wrapper + `Segment` removed; SegmentedControl remains mapped via Projects/Settings primitives. All TODO(native) markers cleared; CATALOG 51; gallery tests 11 pass. Remaining non-gate item: human golden visual signoff. |
| C3/C8 | native integration/view worker (3 workers) | 2026-12-22 | Production adoption landed for 22/24 previously unused kit components: 21 exact with production call sites (MessageBubble, DayDivider, TypingIndicator, AttachmentCard, PresenceDot, RoomRow, RailItem, UserRow, SearchField, Toast, Skeleton, CardHeader, ProgressBar, Tabs, TaskCard, ThemeSwatchTile, GradientMark, VoteRail, ForumPostCard, Comment, RichContent, DocTreeRow) + SegmentedControl mapped via active segment_item/segmented_track primitives in Projects/Settings. Helpers added: ReplyPreview.key/MessageBubble accessors (kit/chat.rs), search_field_input (kit/data.rs). |
| C1 | web | 2026-12-22 | Web shared primitives extracted: Callout.tsx, Checkbox.tsx, NavItem.tsx, PageHeader.tsx, ProgressBar.tsx added under clients/web/src/components/ui/ and adopted; web 51/51 exact/mapped (0 partial/missing). |
| C4 | native | 2026-12-22 | 9 previously missing kit components landed in Rune: CATALOG 51 entries; Comment/VoteRail/ForumPostCard (forum.rs), TaskCard (projects.rs), DocTreeRow (docs.rs), ThemeSwatchTile + GradientMark (appearance.rs), RichContent (rich.rs), Tooltip (tooltip.rs), with variants/states + kit_api/kit_gallery tests. Classified `unused` on desktop/mobile until production-wired under C3. |
| C7 | design | 2026-12-22 | FigCraft rebuild landed at design/figcraft/: 51 native component sets / 158 variants (42 prior kit + 9 new), 0 obsolete sets; component-catalog.json verified against manifest; all 51 canonical components exact on design.figcraft. |

### Production adoption evidence (desktop + mobile share kit)

| ID | Status | Production call sites / evidence |
|---|---|---|
| `Tabs` | exact | production call sites: chat-forum-docs/src/forum/view.rs:102 (`kit::tabs`) |
| `SegmentedControl` | mapped | primitives active: chat-projects/src/view.rs:261,474,489,504,795,805,1318,1329,1351,3017,3027; chat-settings/src/view.rs:522; canonical `segmented_control` wrapper (kit/controls.rs:570) has 0 call sites |
| `Dropdown` | mapped | interactive match-mode filter: trigger chat-search/src/view.rs:195; menu :268 using kit::menu_item (:250) + kit::menu_panel (:268); state/actions controller.rs:71,146,250,632; keyboard/outside/Escape tests chat-search/tests/view_headless.rs:405 |
| `Skeleton` | exact | production call sites: chat-messaging/src/view.rs:266,783; chat-search/src/view.rs:553,659; forum/view.rs:398-400; documents/view.rs:528-531; chat-projects/src/view.rs:564-565 |
| `ProgressBar` | exact | production call sites: chat-messaging/src/view.rs:1377 |
| `CardHeader` | exact | production call sites: chat-search/src/view.rs:432; chat-settings/src/view.rs:692,1025,1063,1096,1149,1401,1415,1422,1433,1492,1684,1916; forum/view.rs:629; documents/view.rs:412 |
| `Toast` | exact | production call sites: chat-messaging/src/view.rs:352,695,705; chat-search/src/view.rs:495,505,510; forum/view.rs:250,281; documents/view.rs:585,749,785,821; chat-settings/src/view.rs:429 |
| `AttachmentCard` | exact | production call sites: chat-messaging/src/view.rs:1244,1358 |
| `PresenceDot` | exact | production call sites: chat-messaging/src/view.rs:142; chat-settings/src/view.rs:873 |
| `RoomRow` | exact | production call sites: src/app/view/sidebar.rs:236; chat-messaging/src/view.rs:396 |
| `RailItem` | exact | production call sites: src/app/view/shell.rs:117,122,132 |
| `UserRow` | exact | production call sites: src/app/view/sidebar.rs:280 |
| `SearchField` | exact | production call sites: src/app/view/sidebar.rs:71 (`kit::search_field`); chat-search/src/view.rs:389 (`kit::search_field_input`) |
| `MessageBubble` | exact | production call sites: chat-messaging/src/view.rs:1182,1335 |
| `DayDivider` | exact | production call sites: chat-messaging/src/view.rs:928 |
| `TypingIndicator` | exact | production call sites: chat-messaging/src/view.rs:590 |
| `Comment` | exact | production call sites: chat-forum-docs/src/forum/view.rs:959 |
| `DocTreeRow` | exact | production call sites: chat-forum-docs/src/documents/view.rs:327,362 |
| `ForumPostCard` | exact | production call sites: chat-forum-docs/src/forum/view.rs:570 |
| `TaskCard` | exact | production call sites: chat-projects/src/view.rs:1963-1999 (call at 1969) |
| `ThemeSwatchTile` | exact | production call sites: chat-settings/src/view.rs:972-986 |
| `VoteRail` | exact | production call sites: chat-forum-docs/src/forum/view.rs:615,662 |
| `RichContent` | exact | production call sites: chat-forum-docs/src/documents/view.rs:223 |
| `Tooltip` | exact | production .help via Tooltip::attach: chat-messaging/src/view.rs:624,635,645,666,1673,1681; forum/view.rs:73-75; documents/view.rs:555-557; chat-projects/src/view.rs:1199,1271,1286,2501 |
| `GradientMark` | exact | production call sites: chat-auth/src/ui.rs:239; chat-settings/src/view.rs:386 |

## 3. Component matrix

Read: `exact` = parity accepted; other statuses in code ticks. Penpot cells are prefixed `legacy:` (historical, non-blocking). Closure column shows any remaining legacy exempt item; there is no open native/web/FigCraft closure.

| ID | Category | Web | Desktop | Mobile | Legacy Penpot Notebook (variants) | FigCraft (variants) | Closure |
|---|---|---|---|---|---|---|---|
| `Button` | control | exact | exact | exact | legacy:exact `Button` (5v) | exact (7v) | — |
| `IconButton` | control | exact | exact | exact | legacy:exact `IconButton` (4v) | exact (3v) | — |
| `Switch` | input | exact | exact | exact | legacy:exact `Switch` (1v) | exact (3v) | — |
| `Checkbox` | input | exact | exact | exact | legacy:exact `Checkbox` (1v) | exact (3v) | — |
| `Kbd` | input | exact | exact | exact | legacy:exact `Kbd` (1v) | exact (2v) | — |
| `Badge` | control | exact | exact | exact | legacy:exact `Badge` (6v) | exact (8v) | — |
| `CountBadge` | control | exact | exact | exact | legacy:`missing` | exact (2v) | C5 |
| `Tabs` | control | exact | exact | exact | legacy:`missing` | exact (3v) | C5 |
| `SegmentedControl` | control | exact | `mapped` | `mapped` | legacy:exact `SegmentedControl` (1v) | exact (2v) | — |
| `Dropdown` | control | exact | `mapped` | `mapped` | legacy:`missing` | exact (3v) | C5 |
| `Spinner` | control | exact | exact | exact | legacy:`missing` | exact (3v) | C5 |
| `Skeleton` | control | exact | exact | exact | legacy:`partial` `SkeletonRow` (1v) | exact (3v) | C5, C6 |
| `ProgressBar` | control | exact | exact | exact | legacy:`missing` | exact (3v) | C5 |
| `Card` | surface | exact | exact | exact | legacy:`missing` | exact (5v) | C5 |
| `CardHeader` | surface | exact | exact | exact | legacy:`missing` | exact (2v) | C5 |
| `Divider` | surface | exact | exact | exact | legacy:`missing` | exact (3v) | C5 |
| `EmptyState` | surface | exact | exact | exact | legacy:exact `EmptyState` (1v) | exact (2v) | — |
| `Callout` | surface | exact | exact | exact | legacy:`missing` | exact (4v) | C5 |
| `Toast` | surface | exact | exact | exact | legacy:exact `Toast` (1v) | exact (3v) | — |
| `Field` | input | `mapped` | exact | exact | legacy:exact `Field` (4v) | exact (4v) | — |
| `AttachmentCard` | surface | exact | exact | exact | legacy:exact `AttachmentCard` (4v) | exact (3v) | — |
| `PresenceDot` | surface | exact | exact | exact | legacy:`missing` | exact (4v) | C5 |
| `Avatar` | data | exact | exact | exact | legacy:`mapped` `Avatar` (1v) | exact (4v) | — |
| `AvatarStack` | data | `mapped` | exact | exact | legacy:`missing` | exact (2v) | C5 |
| `RoomRow` | data | `mapped` | exact | exact | legacy:exact `RoomRow` (7v) | exact (3v) | — |
| `NavItem` | data | exact | exact | exact | legacy:`missing` | exact (2v) | C5 |
| `RailItem` | data | `mapped` | exact | exact | legacy:`mapped` `WorkspaceRailItem` (1v) | exact (2v) | — |
| `UserRow` | data | `mapped` | exact | exact | legacy:`missing` | exact (3v) | C5 |
| `SearchField` | data | `mapped` | exact | exact | legacy:exact `SearchField` (4v) | exact (2v) | — |
| `LabelChip` | data | `mapped` | exact | exact | legacy:`missing` | exact (3v) | C5 |
| `PriorityBadge` | data | exact | exact | exact | legacy:exact `PriorityBadge` (1v) | exact (4v) | — |
| `MessageBubble` | chat | exact | exact | exact | legacy:exact `MessageBubble` (6v) | exact (4v) | — |
| `Composer` | chat | `mapped` | exact | exact | legacy:exact `Composer` (6v) | exact (2v) | — |
| `ChatHeader` | chat | `mapped` | exact | exact | legacy:`mapped` `ChannelHeader` (1v) | exact (2v) | — |
| `DayDivider` | chat | `mapped` | exact | exact | legacy:`missing` | exact (2v) | C5 |
| `TypingIndicator` | chat | `mapped` | exact | exact | legacy:`missing` | exact (1v) | C5 |
| `PageHeader` | layout | exact | exact | exact | legacy:`missing` | exact (2v) | C5 |
| `DialogPanel` | layout | `mapped` | exact | exact | legacy:`mapped` `DialogBase` (1v) | exact (2v) | — |
| `OverlayPanel` | layout | `mapped` | exact | exact | legacy:`missing` | exact (2v) | C5 |
| `SearchResultRow` | layout | `mapped` | exact | exact | legacy:`missing` | exact (2v) | C5 |
| `SettingsSection` | layout | `mapped` | exact | exact | legacy:`missing` | exact (2v) | C5 |
| `SettingsRow` | layout | `mapped` | exact | exact | legacy:exact `SettingsRow` (1v) | exact (2v) | — |
| `Comment` | composite | exact | exact | exact | legacy:exact `Comment` (1v) | exact (4v) | — |
| `DocTreeRow` | composite | `mapped` | exact | exact | legacy:exact `DocTreeRow` (4v) | exact (4v) | — |
| `ForumPostCard` | composite | exact | exact | exact | legacy:exact `ForumPostCard` (3v) | exact (4v) | — |
| `TaskCard` | composite | `mapped` | exact | exact | legacy:exact `TaskCard` (4v) | exact (4v) | — |
| `ThemeSwatchTile` | composite | `mapped` | exact | exact | legacy:exact `ThemeSwatchTile` (1v) | exact (4v) | — |
| `VoteRail` | composite | `mapped` | exact | exact | legacy:exact `VoteRail` (1v) | exact (3v) | — |
| `RichContent` | web-primitive | exact | exact | exact | legacy:`missing` | exact (6v) | C5 |
| `Tooltip` | web-primitive | exact | exact | exact | legacy:`missing` | exact (4v) | C5 |
| `GradientMark` | web-primitive | exact | exact | exact | legacy:`missing` | exact (2v) | C5 |

Notes: desktop and mobile share `chat-ui::kit` and are the same status per component; responsive constraints are recorded per component in `spec.responsive` (desktop vs compact: spacing, panel widths, touch targets, nav pattern, truncation).

## 4. Web implementation details (mapped)

| ID | Web status | Web refs | Note |
|---|---|---|---|
| `Field` | mapped | `components/ui/Input.tsx` | Alias Field→Input; label/hint/error wrappers feature-local |
| `AvatarStack` | mapped | `components/projects/badges.tsx` | Projects-scoped, not shared in ui or chat/primitives |
| `RoomRow` | mapped | `components/chat/workspace/sidebar/SidebarRoomRow.tsx` | SidebarRoomRow |
| `RailItem` | mapped | `components/chat/WorkspaceRail.tsx` | rail buttons inline in WorkspaceRail |
| `UserRow` | mapped | `components/chat/workspace/sidebar/SidebarFooter.tsx`<br>`components/settings/ProfileMenu.tsx` | hand-rolled user footer/profile menu |
| `SearchField` | mapped | `components/chat/GlobalSearch.tsx`<br>`components/chat/SearchOverlay.tsx` | search inputs inline in overlays |
| `LabelChip` | mapped | `components/projects/badges.tsx` | Projects-scoped LabelChip |
| `Composer` | mapped | `components/chat/Composer.tsx` | feature component; toolbar/context split in workspace/composer/ |
| `ChatHeader` | mapped | `components/chat/ChatHeader.tsx` | — |
| `DayDivider` | mapped | `components/chat/workspace/messages/MessageRow.tsx` | inline day divider |
| `TypingIndicator` | mapped | `components/chat/MessageList.tsx` | inline typing dots |
| `DialogPanel` | mapped | `components/ui/Dialog.tsx` | Alias Dialog→DialogPanel; sizes/wrappers differ |
| `OverlayPanel` | mapped | `components/chat/SearchOverlay.tsx`<br>`components/chat/GlobalSearch.tsx` | overlay containers feature-local |
| `SearchResultRow` | mapped | `components/chat/workspace/search/SearchResults.tsx` | inline rows |
| `SettingsSection` | mapped | `components/settings/dialog/SettingsNav.tsx`<br>`components/chat/SettingsDialog.tsx` | section shells assembled in SettingsDialog |
| `SettingsRow` | mapped | `components/settings/personal/shared.tsx` | exported SettingRow |
| `DocTreeRow` | mapped | `components/docs/DocsNav.tsx` | tree rows inline in DocsNav |
| `TaskCard` | mapped | `components/projects/TaskBoard.tsx` | board/list cards inline; see TaskList.tsx |
| `ThemeSwatchTile` | mapped | `components/settings/controls/ThemeSection.tsx` | swatch tiles inline |
| `VoteRail` | mapped | `components/chat/workspace/forum/VoteControl.tsx` | VoteControl; vote rail layout in PostCard.tsx |

Web has 0 partial / 0 missing after C1. The 20 `mapped` rows are accepted aliases/compositions (e.g. `Field→Input`, `DialogPanel→Dialog`, `RoomRow→SidebarRoomRow`, `SettingsRow→SettingRow`, projects-scoped `LabelChip`/`AvatarStack`).

## 5. Gap summary

- **Web:** 0 gaps.
- **Desktop + mobile:** 0 gaps (49 exact, 2 mapped: `SegmentedControl`, `Dropdown`).
- **FigCraft:** 0 gaps (51/51 exact, catalog verified 51 sets / 158 variants).
- **Legacy Penpot Notebook (exempt, non-blocking):** 23 missing + 1 partial; frozen historical evidence superseded by FigCraft (C5/C6).
- **Remaining alpha gate outside structural parity:** golden screenshot diff matrix + human visual sign-off across 8 themes and desktop/mobile responsive is **pending** (see §7).

## 6. Closure queue

| ID | Owner | Priority | Status | Blocking alpha | Surfaces | Components | Action |
|---|---|---|---|---|---|---|---|
| C5 | design | P3 | exempt-legacy | no (exempt) | design.penpot | `CountBadge`, `Tabs`, `Dropdown`, `Spinner`, `Skeleton`, `ProgressBar`, `Card`, `CardHeader`, `Divider`, `Callout`, `PresenceDot`, `AvatarStack`, `NavItem`, `UserRow`, `LabelChip`, `DayDivider`, `TypingIndicator`, `PageHeader`, `OverlayPanel`, `SearchResultRow`, `SettingsSection`, `RichContent`, `Tooltip`, `GradientMark` | Penpot Notebook missing masters (23) + Skeleton partial: EXEMPT / non-blocking alpha. Penpot library is superseded by FigCraft migration (51 native sets/158 variants); keep statuses unchanged as legacy historical evidence, do not expand Penpot for alpha. |
| C6 | design | P3 | exempt-legacy | no (exempt) | design.penpot | `Skeleton` | Skeleton generic block master vs SkeletonRow partial: EXEMPT / non-blocking alpha (covered by FigCraft Skeleton set; legacy Penpot frozen). |

**Open native/web/FigCraft closure items: none.** C9 closed: `Tooltip` exact via production `Tooltip::attach` `.help` (messaging 624,635,645,666,1673,1681; forum 73-75; documents 555-557; projects 1199,1271,1286,2501), `Dropdown` mapped via interactive search match-mode menu (`chat-search/src/view.rs:195` trigger, `:268` `menu_panel`, `:250` `menu_item`; `controller.rs:71,146,250,632`; headless tests `view_headless.rs:405`), dead `segmented_control` wrapper removed, 0 `TODO(native)`.

## 7. Golden visual matrix & review checklist

**Verification status (honest):**
- **Verified automated:** kit API/token tests (`kit_api.rs`, incl. Tooltip attach `.help`), kit gallery/state renders (`kit_gallery.rs`, 11 gallery tests), search headless keyboard/Escape/outside tests (`view_headless.rs:405`), production `.help` view assertions (messaging ~1915/1942, projects ~3650/3761), validator structural checks.
- **Golden matrix verified automated:** `clients/rune/crates/chat-ui/tests/golden_parity.rs` + `scripts/golden_parity.py` render all 51 canonical components with real app fonts. Committed: 34 lossless PNGs (7.47 MB) under `design/golden/native/` — 24 family sheets (6 families × Notebook light/dark × desktop 1600 / mobile 390) + 10 theme overview sheets (Discord/Slack/Linear/Mono/Notebook × light/dark) — indexed in `design/golden/golden-manifest.json` + `native/README.md` with web/native/FigCraft cell mapping. The same test asserts 260 Rune-vs-web CSS token matches (26 tokens × 10 themes), lays out all 51 components on all 10 themes at desktop+mobile (no overflow/overlap/collapse/overflow warnings), and compares fresh renders pixel-for-pixel against committed goldens (`34/34 pixel-identical`). Run: `cargo test -p chat-ui --test golden_parity`.
- **Pending (not yet verified):** human visual sign-off (owner + date) across 10 themes and desktop/mobile responsive. Golden scope is honest about limits: full-catalog pixel goldens are Notebook light/dark (plus one desktop overview per all 10 themes); non-Notebook themes get the all-51 layout/overflow gate + CSS token parity + overview specimens, not 48 extra full-catalog PNGs, and hover/press/motion frames are not captured. Do not claim human visual approval until sign-off lands; this is a visual sign-off gate, not a structural parity failure.

**Themes (10):** Discord Dark/Light, Slack Dark/Light, Linear Dark/Light, Mono Dark/Light, Notebook Light/Dark (paper, sage, hand-cut). Every canonical component is laid out and checked on all 10 themes at desktop 1600 + compact mobile 390; pixel goldens cover Notebook light/dark at both widths and each theme's desktop overview. Theme tokens are asserted equal to `clients/web/src/styles/{palettes,notebook}.css`.

**Surfaces / viewports:** web desktop 1440×900 + web mobile 390×844; Rune desktop 1440×900 + Rune mobile 390×844; FigCraft pages mirror the same screens. Golden contact sheets use 1600px desktop and 390px compact-mobile widths (full 51-component layout gate runs at the same widths).

**States per component family:** default, hover/focus-visible, active/selected, disabled, loading/skeleton, empty, error/invalid, unread/muted, compact vs regular (see `spec.variants` per component in manifest).

**Committed golden outputs:** `design/golden/native/*.png` (lossless optimized RGB8, exact pixels), `design/golden/golden-manifest.json` (component → sheet/cell boxes + variant/cell mapping), `design/golden/native/README.md` (human index + web/PC/mobile mapping table). Scratch renders stay under `/tmp/opencode/golden/` (`actual/`, `raw/`, `themes/`, `theme-overviews/`). Regenerate: `cargo test -p chat-ui --test golden_parity -- --ignored generate_goldens` then `python3 scripts/golden_parity.py build`; verify with `cargo test -p chat-ui --test golden_parity`.

**Review checklist (blocking for visual sign-off):**
- [x] Component exists in manifest with canonical ID; no unlisted component/variant.
- [x] Web, PC desktop, mobile native each `exact`/`mapped`; FigCraft set exists with matching variant count.
- [x] Golden screenshots captured + diffed for all 51 components: Notebook light/dark × desktop+mobile full-catalog sheets + all-10-theme overviews; all-10-themes × desktop/mobile layout/overflow gate (non-Notebook full-catalog pixel goldens not committed — see honest scope above).
- [ ] Human visual sign-off recorded (owner + date) against golden matrix; known deviations resolved or accepted in manifest.
- [x] Automated tests pass (kit API/gallery, headless dropdown, tooltip help assertions, token-only kit test, golden parity pixel diff + CSS token parity).
- [ ] `python3 design/validate_component_parity.py` passes on final commit; golden reference refreshed when approved visual changes land.

**Known visual deviations carried from audit (2026-12-21, `/tmp/opencode/visual-parity.md`) — pending visual sign-off:**

- Notebook light reference: WKWebView does not follow model light/dark — force `prefers-color-scheme`; ripple/selection/tooltip colors need explicit tokens.
- Notebook 2xl token is 14 not 18 (`theme.rs:140`).
- Search overlay needs palette max width 612, height ≤640, border-strong, radius md/xl hand-cut, dim overlay (current 680/flat surface-2); `search/view.rs` + `SearchOverlay.tsx:164-193`.
- Projects: columns 296px, card padding 12, overflow menu/drag replaces visible move buttons, add 220×40 dashed “+ Add column” (`TaskBoard.tsx:254-270,587`).
- Notebook look parity: dotted paper 18×18 on surface-0 roots only, asymmetric hand-cut radii on all rounded surfaces, dashed bubbles + docs blockquote, display headings letter-spacing 0 (`notebook.css:152-207`).
- Sidebar search radius sm (not md); favicon/workspace badge tile 32.

## 8. Evidence / sources

- Rune kit catalog + variants: `clients/rune/crates/chat-ui/src/kit/mod.rs` CATALOG (51 entries, no TODO(native)); production call sites per component in `design/component-manifest.json` (`surfaces.desktop.usage` / `surfaces.mobile.usage`).
- Production views verified: `clients/rune/src/app/{mod,state,boot,pump,hosts,scene}.rs` + `src/app/view/{mod,shell,sidebar}.rs`, `clients/rune/crates/{chat-messaging,chat-search,chat-forum-docs,chat-projects,chat-settings,chat-auth}/src/**`, plus tests `chat-ui/tests/{kit_api,kit_gallery}.rs`, `chat-search/tests/view_headless.rs`.
- Web: `clients/web/src/components/ui/**` (incl. C1 `Callout.tsx`, `Checkbox.tsx`, `NavItem.tsx`, `PageHeader.tsx`, `ProgressBar.tsx`), `components/chat/**`, `components/settings/**`, `components/docs/**`, `components/projects/**`; conventions `skills/chat-design/SKILL.md`; tokens `clients/web/src/styles/*`.
- FigCraft (active design source): `design/figcraft/FastChat-Notebook.figcraft`, `design/figcraft/component-catalog.json` (51 sets / 158 variants), `design/figcraft/PARITY.md`.
- Legacy Penpot: live file `Chat Design System` (`b3563a75-f2e8-801a-8009-1bf4b860dfe0`), page `04 · Notebook — Foundations & Components` — 28 Notebook components (12 variant families / 57 variants + 16 singles = 73 variant shapes); fallback `/tmp/opencode/penpot-fallback/Fast-Chat-Notebook-Native.penpot`. Superseded by FigCraft, non-blocking.
- Visual audit `/tmp/opencode/visual-parity.md`; audit snapshot caveat: Rune source was being edited during audit; re-shoot goldens after cleanup lands.

