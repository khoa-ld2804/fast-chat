# Native Rune kit — golden visual matrix

Generated index of committed golden contact sheets for the **51 canonical components** (`design/component-manifest.json`). Machine-readable source: [`../golden-manifest.json`](../golden-manifest.json).

## What is covered

- **Family contact sheets:** 24 PNGs = 6 families x **Notebook light/dark** x **desktop 1600px / compact mobile 390px**; every sheet contains every canonical component cell of its family (`gp::<Component>`), key variants/states, rendered with Bricolage Grotesque, Geist, Geist Mono, Caveat and Patrick Hand.
- **Theme overview sheets:** 10 PNGs = all **10 themes** (Discord, Slack, Linear, Mono, Notebook x light/dark) with 10 token swatches plus 12 representative specimens: `Button`, `Badge`, `Spinner`, `Card`, `Callout`, `Toast`, `Field`, `MessageBubble`, `Composer`, `RoomRow`, `TaskCard`, `GradientMark`.
- **Layout gate (all themes x all components):** `cargo test -p chat-ui --test golden_parity` lays out all 51 components on all 10 themes at 1600px desktop and 390px mobile and asserts no collapsed cells, horizontal/vertical overflow, Rune overflow warnings or sibling cell overlaps.
- **Token parity:** the same test parses `clients/web/src/styles/{palettes,notebook}.css` and asserts all 260 semantic color tokens (26 tokens x 10 themes) match Rune `ChatTokens` exactly.
- **Pixel diff gate:** freshly rendered RGBA sheets are compared pixel-for-pixel (exact, lossless RGB8 conversion) against these committed PNGs by `scripts/golden_parity.py verify`.

## Honest scope / gaps

- Full pixel-by-pixel rendered goldens are committed for Notebook light/dark (desktop + mobile, all 51 components) plus one desktop overview per theme. Non-Notebook themes are covered by rendered overview specimens, all-51 layout/overflow checks and CSS token parity, not by 48 additional full-catalog PNGs.
- States are the deterministic default render frames of key variants (hover/press/pending motion frames are not animated/captured; component contract tests cover logic/behavior).
- **Human visual sign-off remains pending** (`counts.visualReview.humanSignoff`); these goldens prove deterministic rendered parity against the implementation and web tokens, not an independent human aesthetic approval.

## Regenerate & verify

```bash
cd clients/rune
cargo test -p chat-ui --test golden_parity -- --ignored generate_goldens
cd ../..
python3 scripts/golden_parity.py build
cargo test -p chat-ui --test golden_parity
```

Raw RGBA renders and analysis scratch files stay in `/tmp/opencode/golden/`; only optimized lossless PNGs and the index/README are committed.

## Theme overview sheets (10 themes)

| Sheet | Theme | Mode | Size | Components | Bytes |
|---|---|---|---|---|---|
| [`discord-light-desktop.png`](discord-light-desktop.png) | Discord | light | 1600x2169 | 12 | 321,429 |
| [`discord-dark-desktop.png`](discord-dark-desktop.png) | Discord | dark | 1600x2169 | 12 | 326,501 |
| [`slack-light-desktop.png`](slack-light-desktop.png) | Slack | light | 1600x2169 | 12 | 317,345 |
| [`slack-dark-desktop.png`](slack-dark-desktop.png) | Slack | dark | 1600x2169 | 12 | 323,425 |
| [`linear-light-desktop.png`](linear-light-desktop.png) | Linear | light | 1600x2169 | 12 | 319,844 |
| [`linear-dark-desktop.png`](linear-dark-desktop.png) | Linear | dark | 1600x2169 | 12 | 325,020 |
| [`mono-light-desktop.png`](mono-light-desktop.png) | Mono | light | 1600x2169 | 12 | 307,000 |
| [`mono-dark-desktop.png`](mono-dark-desktop.png) | Mono | dark | 1600x2169 | 12 | 308,565 |
| [`notebook-light-desktop.png`](notebook-light-desktop.png) | Notebook | light | 1600x2167 | 12 | 324,584 |
| [`notebook-dark-desktop.png`](notebook-dark-desktop.png) | Notebook | dark | 1600x2167 | 12 | 324,062 |

## Family contact sheets (Notebook, 24 sheets)

| Family | Mode | Context | Sheet | Size | Components | Bytes |
|---|---|---|---|---|---|---|
| 01 · Controls | light | desktop | [`controls-light-desktop.png`](controls-light-desktop.png) | 1600x822 | 8 | 83,394 |
| 01 · Controls | light | mobile | [`controls-light-mobile.png`](controls-light-mobile.png) | 390x1286 | 8 | 80,688 |
| 01 · Controls | dark | desktop | [`controls-dark-desktop.png`](controls-dark-desktop.png) | 1600x822 | 8 | 83,298 |
| 01 · Controls | dark | mobile | [`controls-dark-mobile.png`](controls-dark-mobile.png) | 390x1286 | 8 | 80,940 |
| 02 · Inputs & Navigation | light | desktop | [`inputs-navigation-light-desktop.png`](inputs-navigation-light-desktop.png) | 1600x1078 | 7 | 124,964 |
| 02 · Inputs & Navigation | light | mobile | [`inputs-navigation-light-mobile.png`](inputs-navigation-light-mobile.png) | 390x1497 | 7 | 118,331 |
| 02 · Inputs & Navigation | dark | desktop | [`inputs-navigation-dark-desktop.png`](inputs-navigation-dark-desktop.png) | 1600x1078 | 7 | 126,601 |
| 02 · Inputs & Navigation | dark | mobile | [`inputs-navigation-dark-mobile.png`](inputs-navigation-dark-mobile.png) | 390x1497 | 7 | 119,280 |
| 03 · Surfaces & Feedback | light | desktop | [`surfaces-light-desktop.png`](surfaces-light-desktop.png) | 1600x1729 | 10 | 203,126 |
| 03 · Surfaces & Feedback | light | mobile | [`surfaces-light-mobile.png`](surfaces-light-mobile.png) | 390x2580 | 10 | 193,026 |
| 03 · Surfaces & Feedback | dark | desktop | [`surfaces-dark-desktop.png`](surfaces-dark-desktop.png) | 1600x1729 | 10 | 203,558 |
| 03 · Surfaces & Feedback | dark | mobile | [`surfaces-dark-mobile.png`](surfaces-dark-mobile.png) | 390x2580 | 10 | 193,916 |
| 04 · Data & Chat | light | desktop | [`data-chat-light-desktop.png`](data-chat-light-desktop.png) | 1600x1476 | 11 | 165,475 |
| 04 · Data & Chat | light | mobile | [`data-chat-light-mobile.png`](data-chat-light-mobile.png) | 390x2185 | 11 | 152,890 |
| 04 · Data & Chat | dark | desktop | [`data-chat-dark-desktop.png`](data-chat-dark-desktop.png) | 1600x1476 | 11 | 164,775 |
| 04 · Data & Chat | dark | mobile | [`data-chat-dark-mobile.png`](data-chat-dark-mobile.png) | 390x2185 | 11 | 152,769 |
| 05 · Layout & Overlays | light | desktop | [`layout-overlays-light-desktop.png`](layout-overlays-light-desktop.png) | 1600x1466 | 6 | 195,151 |
| 05 · Layout & Overlays | light | mobile | [`layout-overlays-light-mobile.png`](layout-overlays-light-mobile.png) | 390x2103 | 6 | 186,665 |
| 05 · Layout & Overlays | dark | desktop | [`layout-overlays-dark-desktop.png`](layout-overlays-dark-desktop.png) | 1600x1466 | 6 | 196,268 |
| 05 · Layout & Overlays | dark | mobile | [`layout-overlays-dark-mobile.png`](layout-overlays-dark-mobile.png) | 390x2090 | 6 | 187,466 |
| 06 · Composites & Rich Primitives | light | desktop | [`composites-light-desktop.png`](composites-light-desktop.png) | 1600x2644 | 9 | 356,749 |
| 06 · Composites & Rich Primitives | light | mobile | [`composites-light-mobile.png`](composites-light-mobile.png) | 390x4106 | 9 | 329,276 |
| 06 · Composites & Rich Primitives | dark | desktop | [`composites-dark-desktop.png`](composites-dark-desktop.png) | 1600x2644 | 9 | 348,507 |
| 06 · Composites & Rich Primitives | dark | mobile | [`composites-dark-mobile.png`](composites-dark-mobile.png) | 390x4106 | 9 | 324,766 |

## Component map — web / native PC+mobile / FigCraft / golden cells

Every canonical component maps to its web source, shared Rune kit source (used by both desktop and mobile), FigCraft native set/variants, and its keyed cell in the Notebook light/dark desktop+mobile family sheets. Cells marked `overview` also appear in all 10 theme overview sheets.

| # | Component | Family | Web | Native kit (PC + mobile) | FigCraft set (variants) | Golden cell key | Sheets | Overview |
|---|---|---|---|---|---|---|---|---|
| 1 | `Button` | 01 · Controls | `components/ui/Button.tsx` | `kit/controls.rs` | Button (7) | `gp::Button` | `controls-dark-desktop.png`, `controls-dark-mobile.png`, `controls-light-desktop.png`, `controls-light-mobile.png` | yes |
| 2 | `IconButton` | 01 · Controls | `components/ui/IconButton.tsx` | `kit/controls.rs` | IconButton (3) | `gp::IconButton` | `controls-dark-desktop.png`, `controls-dark-mobile.png`, `controls-light-desktop.png`, `controls-light-mobile.png` | layout gate only |
| 3 | `Switch` | 02 · Inputs & Navigation | `components/ui/Switch.tsx` | `kit/controls.rs` | Switch (3) | `gp::Switch` | `inputs-navigation-dark-desktop.png`, `inputs-navigation-dark-mobile.png`, `inputs-navigation-light-desktop.png`, `inputs-navigation-light-mobile.png` | layout gate only |
| 4 | `Checkbox` | 02 · Inputs & Navigation | `components/ui/Checkbox.tsx; components/chat/workspace/sidebar/InviteDialog.tsx; components/settings/security/MfaCard.tsx; components/projects/TaskDetailPanel.tsx` | `kit/controls.rs` | Checkbox (3) | `gp::Checkbox` | `inputs-navigation-dark-desktop.png`, `inputs-navigation-dark-mobile.png`, `inputs-navigation-light-desktop.png`, `inputs-navigation-light-mobile.png` | layout gate only |
| 5 | `Kbd` | 01 · Controls | `components/ui/Kbd.tsx` | `kit/controls.rs` | Kbd (2) | `gp::Kbd` | `controls-dark-desktop.png`, `controls-dark-mobile.png`, `controls-light-desktop.png`, `controls-light-mobile.png` | layout gate only |
| 6 | `Badge` | 01 · Controls | `components/ui/Badge.tsx` | `kit/controls.rs` | Badge (8) | `gp::Badge` | `controls-dark-desktop.png`, `controls-dark-mobile.png`, `controls-light-desktop.png`, `controls-light-mobile.png` | yes |
| 7 | `CountBadge` | 01 · Controls | `components/ui/Badge.tsx` | `kit/controls.rs` | CountBadge (2) | `gp::CountBadge` | `controls-dark-desktop.png`, `controls-dark-mobile.png`, `controls-light-desktop.png`, `controls-light-mobile.png` | layout gate only |
| 8 | `Tabs` | 02 · Inputs & Navigation | `components/ui/Tabs.tsx` | `clients/rune/crates/chat-forum-docs/src/forum/view.rs` | Tabs (3) | `gp::Tabs` | `inputs-navigation-dark-desktop.png`, `inputs-navigation-dark-mobile.png`, `inputs-navigation-light-desktop.png`, `inputs-navigation-light-mobile.png` | layout gate only |
| 9 | `SegmentedControl` | 02 · Inputs & Navigation | `components/ui/SegmentedControl.tsx` | `clients/rune/crates/chat-projects/src/view.rs; clients/rune/crates/chat-settings/src/view.rs` | SegmentedControl (2) | `gp::SegmentedControl` | `inputs-navigation-dark-desktop.png`, `inputs-navigation-dark-mobile.png`, `inputs-navigation-light-desktop.png`, `inputs-navigation-light-mobile.png` | layout gate only |
| 10 | `Dropdown` | 02 · Inputs & Navigation | `components/ui/Dropdown.tsx` | `clients/rune/crates/chat-search/src/view.rs; clients/rune/crates/chat-search/src/controller.rs; clients/rune/crates/chat-search/tests/view_headless.rs` | Dropdown (3) | `gp::Dropdown` | `inputs-navigation-dark-desktop.png`, `inputs-navigation-dark-mobile.png`, `inputs-navigation-light-desktop.png`, `inputs-navigation-light-mobile.png` | layout gate only |
| 11 | `Spinner` | 01 · Controls | `components/ui/Spinner.tsx` | `kit/controls.rs` | Spinner (3) | `gp::Spinner` | `controls-dark-desktop.png`, `controls-dark-mobile.png`, `controls-light-desktop.png`, `controls-light-mobile.png` | yes |
| 12 | `Skeleton` | 01 · Controls | `components/ui/Skeleton.tsx` | `clients/rune/crates/chat-messaging/src/view.rs; clients/rune/crates/chat-search/src/view.rs; clients/rune/crates/chat-forum-docs/src/forum/view.rs; clients/rune/crates/chat-forum-docs/src/documents/view.rs; clients/rune/crates/chat-projects/src/view.rs` | Skeleton (3) | `gp::Skeleton` | `controls-dark-desktop.png`, `controls-dark-mobile.png`, `controls-light-desktop.png`, `controls-light-mobile.png` | layout gate only |
| 13 | `ProgressBar` | 01 · Controls | `components/ui/ProgressBar.tsx; components/chat/workspace/composer/ComposerContext.tsx; components/chat/workspace/messages/AttachmentCard.tsx; components/projects/TaskDetailPanel.tsx` | `clients/rune/crates/chat-messaging/src/view.rs` | ProgressBar (3) | `gp::ProgressBar` | `controls-dark-desktop.png`, `controls-dark-mobile.png`, `controls-light-desktop.png`, `controls-light-mobile.png` | layout gate only |
| 14 | `Card` | 03 · Surfaces & Feedback | `components/ui/Card.tsx` | `kit/surfaces.rs` | Card (5) | `gp::Card` | `surfaces-dark-desktop.png`, `surfaces-dark-mobile.png`, `surfaces-light-desktop.png`, `surfaces-light-mobile.png` | yes |
| 15 | `CardHeader` | 03 · Surfaces & Feedback | `components/ui/Card.tsx` | `clients/rune/crates/chat-search/src/view.rs; clients/rune/crates/chat-settings/src/view.rs; clients/rune/crates/chat-forum-docs/src/forum/view.rs; clients/rune/crates/chat-forum-docs/src/documents/view.rs` | CardHeader (2) | `gp::CardHeader` | `surfaces-dark-desktop.png`, `surfaces-dark-mobile.png`, `surfaces-light-desktop.png`, `surfaces-light-mobile.png` | layout gate only |
| 16 | `Divider` | 03 · Surfaces & Feedback | `components/ui/Divider.tsx` | `kit/surfaces.rs` | Divider (3) | `gp::Divider` | `surfaces-dark-desktop.png`, `surfaces-dark-mobile.png`, `surfaces-light-desktop.png`, `surfaces-light-mobile.png` | layout gate only |
| 17 | `EmptyState` | 03 · Surfaces & Feedback | `components/ui/EmptyState.tsx` | `kit/surfaces.rs` | EmptyState (2) | `gp::EmptyState` | `surfaces-dark-desktop.png`, `surfaces-dark-mobile.png`, `surfaces-light-desktop.png`, `surfaces-light-mobile.png` | layout gate only |
| 18 | `Callout` | 03 · Surfaces & Feedback | `components/ui/Callout.tsx; components/auth/shared.tsx; components/settings/security/ui.tsx; components/chat/workspace/forum/ForumRoom.tsx; components/projects/ProjectWorkspacePage.tsx` | `kit/surfaces.rs` | Callout (4) | `gp::Callout` | `surfaces-dark-desktop.png`, `surfaces-dark-mobile.png`, `surfaces-light-desktop.png`, `surfaces-light-mobile.png` | yes |
| 19 | `Toast` | 03 · Surfaces & Feedback | `components/ui/Toast.tsx` | `clients/rune/crates/chat-messaging/src/view.rs; clients/rune/crates/chat-search/src/view.rs; clients/rune/crates/chat-forum-docs/src/forum/view.rs; clients/rune/crates/chat-forum-docs/src/documents/view.rs; clients/rune/crates/chat-settings/src/view.rs` | Toast (3) | `gp::Toast` | `surfaces-dark-desktop.png`, `surfaces-dark-mobile.png`, `surfaces-light-desktop.png`, `surfaces-light-mobile.png` | yes |
| 20 | `Field` | 02 · Inputs & Navigation | `components/ui/Input.tsx` | `kit/surfaces.rs` | Field (4) | `gp::Field` | `inputs-navigation-dark-desktop.png`, `inputs-navigation-dark-mobile.png`, `inputs-navigation-light-desktop.png`, `inputs-navigation-light-mobile.png` | yes |
| 21 | `AttachmentCard` | 03 · Surfaces & Feedback | `components/ui/Attachment.tsx; components/chat/workspace/messages/AttachmentCard.tsx` | `clients/rune/crates/chat-messaging/src/view.rs` | AttachmentCard (3) | `gp::AttachmentCard` | `surfaces-dark-desktop.png`, `surfaces-dark-mobile.png`, `surfaces-light-desktop.png`, `surfaces-light-mobile.png` | layout gate only |
| 22 | `PresenceDot` | 03 · Surfaces & Feedback | `components/chat/primitives/index.tsx` | `clients/rune/crates/chat-messaging/src/view.rs; clients/rune/crates/chat-settings/src/view.rs` | PresenceDot (4) | `gp::PresenceDot` | `surfaces-dark-desktop.png`, `surfaces-dark-mobile.png`, `surfaces-light-desktop.png`, `surfaces-light-mobile.png` | layout gate only |
| 23 | `Avatar` | 04 · Data & Chat | `components/ui/Avatar.tsx` | `kit/data.rs` | Avatar (4) | `gp::Avatar` | `data-chat-dark-desktop.png`, `data-chat-dark-mobile.png`, `data-chat-light-desktop.png`, `data-chat-light-mobile.png` | layout gate only |
| 24 | `AvatarStack` | 04 · Data & Chat | `components/projects/badges.tsx` | `kit/data.rs` | AvatarStack (2) | `gp::AvatarStack` | `data-chat-dark-desktop.png`, `data-chat-dark-mobile.png`, `data-chat-light-desktop.png`, `data-chat-light-mobile.png` | layout gate only |
| 25 | `RoomRow` | 04 · Data & Chat | `components/chat/workspace/sidebar/SidebarRoomRow.tsx` | `clients/rune/src/app/view/sidebar.rs; clients/rune/crates/chat-messaging/src/view.rs` | RoomRow (3) | `gp::RoomRow` | `data-chat-dark-desktop.png`, `data-chat-dark-mobile.png`, `data-chat-light-desktop.png`, `data-chat-light-mobile.png` | yes |
| 26 | `NavItem` | 04 · Data & Chat | `components/ui/NavItem.tsx; components/settings/dialog/SettingsNav.tsx; components/projects/ProjectSidebar.tsx` | `kit/data.rs` | NavItem (2) | `gp::NavItem` | `data-chat-dark-desktop.png`, `data-chat-dark-mobile.png`, `data-chat-light-desktop.png`, `data-chat-light-mobile.png` | layout gate only |
| 27 | `RailItem` | 04 · Data & Chat | `components/chat/WorkspaceRail.tsx` | `clients/rune/src/app/view/shell.rs` | RailItem (2) | `gp::RailItem` | `data-chat-dark-desktop.png`, `data-chat-dark-mobile.png`, `data-chat-light-desktop.png`, `data-chat-light-mobile.png` | layout gate only |
| 28 | `UserRow` | 04 · Data & Chat | `components/chat/workspace/sidebar/SidebarFooter.tsx; components/settings/ProfileMenu.tsx` | `clients/rune/src/app/view/sidebar.rs` | UserRow (3) | `gp::UserRow` | `data-chat-dark-desktop.png`, `data-chat-dark-mobile.png`, `data-chat-light-desktop.png`, `data-chat-light-mobile.png` | layout gate only |
| 29 | `SearchField` | 02 · Inputs & Navigation | `components/chat/GlobalSearch.tsx; components/chat/SearchOverlay.tsx` | `clients/rune/src/app/view/sidebar.rs; clients/rune/crates/chat-search/src/view.rs` | SearchField (2) | `gp::SearchField` | `inputs-navigation-dark-desktop.png`, `inputs-navigation-dark-mobile.png`, `inputs-navigation-light-desktop.png`, `inputs-navigation-light-mobile.png` | layout gate only |
| 30 | `LabelChip` | 03 · Surfaces & Feedback | `components/projects/badges.tsx` | `kit/data.rs` | LabelChip (3) | `gp::LabelChip` | `surfaces-dark-desktop.png`, `surfaces-dark-mobile.png`, `surfaces-light-desktop.png`, `surfaces-light-mobile.png` | layout gate only |
| 31 | `PriorityBadge` | 03 · Surfaces & Feedback | `components/projects/badges.tsx` | `kit/data.rs` | PriorityBadge (4) | `gp::PriorityBadge` | `surfaces-dark-desktop.png`, `surfaces-dark-mobile.png`, `surfaces-light-desktop.png`, `surfaces-light-mobile.png` | layout gate only |
| 32 | `MessageBubble` | 04 · Data & Chat | `components/ui/MessageBubble.tsx` | `clients/rune/crates/chat-messaging/src/view.rs` | MessageBubble (4) | `gp::MessageBubble` | `data-chat-dark-desktop.png`, `data-chat-dark-mobile.png`, `data-chat-light-desktop.png`, `data-chat-light-mobile.png` | yes |
| 33 | `Composer` | 04 · Data & Chat | `components/chat/Composer.tsx` | `kit/chat.rs` | Composer (2) | `gp::Composer` | `data-chat-dark-desktop.png`, `data-chat-dark-mobile.png`, `data-chat-light-desktop.png`, `data-chat-light-mobile.png` | yes |
| 34 | `ChatHeader` | 04 · Data & Chat | `components/chat/ChatHeader.tsx` | `kit/chat.rs` | ChatHeader (2) | `gp::ChatHeader` | `data-chat-dark-desktop.png`, `data-chat-dark-mobile.png`, `data-chat-light-desktop.png`, `data-chat-light-mobile.png` | layout gate only |
| 35 | `DayDivider` | 04 · Data & Chat | `components/chat/workspace/messages/MessageRow.tsx` | `clients/rune/crates/chat-messaging/src/view.rs` | DayDivider (2) | `gp::DayDivider` | `data-chat-dark-desktop.png`, `data-chat-dark-mobile.png`, `data-chat-light-desktop.png`, `data-chat-light-mobile.png` | layout gate only |
| 36 | `TypingIndicator` | 04 · Data & Chat | `components/chat/MessageList.tsx` | `clients/rune/crates/chat-messaging/src/view.rs` | TypingIndicator (1) | `gp::TypingIndicator` | `data-chat-dark-desktop.png`, `data-chat-dark-mobile.png`, `data-chat-light-desktop.png`, `data-chat-light-mobile.png` | layout gate only |
| 37 | `PageHeader` | 05 · Layout & Overlays | `components/ui/PageHeader.tsx; components/projects/ProjectsHome.tsx; components/settings/personal/shared.tsx` | `kit/layout.rs` | PageHeader (2) | `gp::PageHeader` | `layout-overlays-dark-desktop.png`, `layout-overlays-dark-mobile.png`, `layout-overlays-light-desktop.png`, `layout-overlays-light-mobile.png` | layout gate only |
| 38 | `DialogPanel` | 05 · Layout & Overlays | `components/ui/Dialog.tsx` | `kit/layout.rs` | DialogPanel (2) | `gp::DialogPanel` | `layout-overlays-dark-desktop.png`, `layout-overlays-dark-mobile.png`, `layout-overlays-light-desktop.png`, `layout-overlays-light-mobile.png` | layout gate only |
| 39 | `OverlayPanel` | 05 · Layout & Overlays | `components/chat/SearchOverlay.tsx; components/chat/GlobalSearch.tsx` | `kit/layout.rs` | OverlayPanel (2) | `gp::OverlayPanel` | `layout-overlays-dark-desktop.png`, `layout-overlays-dark-mobile.png`, `layout-overlays-light-desktop.png`, `layout-overlays-light-mobile.png` | layout gate only |
| 40 | `SearchResultRow` | 05 · Layout & Overlays | `components/chat/workspace/search/SearchResults.tsx` | `kit/layout.rs` | SearchResultRow (2) | `gp::SearchResultRow` | `layout-overlays-dark-desktop.png`, `layout-overlays-dark-mobile.png`, `layout-overlays-light-desktop.png`, `layout-overlays-light-mobile.png` | layout gate only |
| 41 | `SettingsSection` | 05 · Layout & Overlays | `components/settings/dialog/SettingsNav.tsx; components/chat/SettingsDialog.tsx` | `kit/layout.rs` | SettingsSection (2) | `gp::SettingsSection` | `layout-overlays-dark-desktop.png`, `layout-overlays-dark-mobile.png`, `layout-overlays-light-desktop.png`, `layout-overlays-light-mobile.png` | layout gate only |
| 42 | `SettingsRow` | 05 · Layout & Overlays | `components/settings/personal/shared.tsx` | `kit/layout.rs` | SettingsRow (2) | `gp::SettingsRow` | `layout-overlays-dark-desktop.png`, `layout-overlays-dark-mobile.png`, `layout-overlays-light-desktop.png`, `layout-overlays-light-mobile.png` | layout gate only |
| 43 | `Comment` | 06 · Composites & Rich Primitives | `components/chat/workspace/forum/CommentNode.tsx` | `clients/rune/crates/chat-forum-docs/src/forum/view.rs` | Comment (4) | `gp::Comment` | `composites-dark-desktop.png`, `composites-dark-mobile.png`, `composites-light-desktop.png`, `composites-light-mobile.png` | layout gate only |
| 44 | `DocTreeRow` | 06 · Composites & Rich Primitives | `components/docs/DocsNav.tsx` | `clients/rune/crates/chat-forum-docs/src/documents/view.rs` | DocTreeRow (4) | `gp::DocTreeRow` | `composites-dark-desktop.png`, `composites-dark-mobile.png`, `composites-light-desktop.png`, `composites-light-mobile.png` | layout gate only |
| 45 | `ForumPostCard` | 06 · Composites & Rich Primitives | `components/chat/workspace/forum/PostCard.tsx` | `clients/rune/crates/chat-forum-docs/src/forum/view.rs` | ForumPostCard (4) | `gp::ForumPostCard` | `composites-dark-desktop.png`, `composites-dark-mobile.png`, `composites-light-desktop.png`, `composites-light-mobile.png` | layout gate only |
| 46 | `TaskCard` | 06 · Composites & Rich Primitives | `components/projects/TaskBoard.tsx` | `clients/rune/crates/chat-projects/src/view.rs` | TaskCard (4) | `gp::TaskCard` | `composites-dark-desktop.png`, `composites-dark-mobile.png`, `composites-light-desktop.png`, `composites-light-mobile.png` | yes |
| 47 | `ThemeSwatchTile` | 06 · Composites & Rich Primitives | `components/settings/controls/ThemeSection.tsx` | `clients/rune/crates/chat-settings/src/view.rs` | ThemeSwatchTile (4) | `gp::ThemeSwatchTile` | `composites-dark-desktop.png`, `composites-dark-mobile.png`, `composites-light-desktop.png`, `composites-light-mobile.png` | layout gate only |
| 48 | `VoteRail` | 06 · Composites & Rich Primitives | `components/chat/workspace/forum/VoteControl.tsx` | `clients/rune/crates/chat-forum-docs/src/forum/view.rs` | VoteRail (3) | `gp::VoteRail` | `composites-dark-desktop.png`, `composites-dark-mobile.png`, `composites-light-desktop.png`, `composites-light-mobile.png` | layout gate only |
| 49 | `RichContent` | 06 · Composites & Rich Primitives | `components/chat/RichContent.tsx` | `clients/rune/crates/chat-forum-docs/src/documents/view.rs` | RichContent (6) | `gp::RichContent` | `composites-dark-desktop.png`, `composites-dark-mobile.png`, `composites-light-desktop.png`, `composites-light-mobile.png` | layout gate only |
| 50 | `Tooltip` | 06 · Composites & Rich Primitives | `components/ui/Tooltip.tsx` | `clients/rune/crates/chat-messaging/src/view.rs; clients/rune/crates/chat-forum-docs/src/forum/view.rs; clients/rune/crates/chat-forum-docs/src/documents/view.rs; clients/rune/crates/chat-projects/src/view.rs` | Tooltip (4) | `gp::Tooltip` | `composites-dark-desktop.png`, `composites-dark-mobile.png`, `composites-light-desktop.png`, `composites-light-mobile.png` | layout gate only |
| 51 | `GradientMark` | 06 · Composites & Rich Primitives | `components/ui/GradientMark.tsx` | `clients/rune/crates/chat-auth/src/ui.rs; clients/rune/crates/chat-settings/src/view.rs` | GradientMark (2) | `gp::GradientMark` | `composites-dark-desktop.png`, `composites-dark-mobile.png`, `composites-light-desktop.png`, `composites-light-mobile.png` | yes |

## Totals

- Components: **51** · Sheets: **34** · Cells: **324** · Committed PNG bytes: **7,569,654** (budget 18,874,368).
