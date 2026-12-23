//! Token-driven component kit for native Fast Chat screens.
//!
//! Mirror of the approved web Design Lab (`clients/web/src/components/ui`) and
//! the FigCraft Notebook component library (`design/figcraft` page 02). Screens
//! compose these components instead of hand-writing every card, row or bubble.
//!
//! # Architecture
//!
//! - [`Style`] resolves every visual decision once from [`crate::ChatTokens`]:
//!   uniform token radii (3/5/7/10/14 px) and full pills for controls, solid
//!   1 px token borders, token-derived soft tone palettes and paper ink shadows.
//! - Components take `&Style` (alias for the shared context) and return a
//!   detached [`rune::El`]. They never hard-code palette colors and never store
//!   callbacks: call sites attach `.key(...)` / `.on_press(...)` (state-generic
//!   closures erase cleanly at the call site, avoiding Rune handler lifetime
//!   pitfalls). Components that wrap caller-owned controls (`Field`, `Composer`)
//!   accept the already-built `El` child.
//! - Typography comes from [`ChatTokens`] helpers (`ui`, `display`, `mono`),
//!   so Notebook automatically uses Caveat / Patrick Hand and Geist Mono for
//!   metadata while other palettes use Bricolage Grotesque / Geist / Geist Mono
//!   (font bytes are registered through `AppSpec::fonts`; see `src/lib.rs`).
//! - Dotted sketchbook paper stays a screen-background concern
//!   (`ChatTokens::paper` / `paper_shape` on opaque `surface_0` roots); kit
//!   panels stay clean paper.
//!
//! # Example
//!
//! ```ignore
//! use chat_ui::kit::{self, Button, ButtonVariant, Card, CardVariant, Style};
//!
//! fn panel(state: &AppState, style: &Style) -> rune::El {
//!     let save = Button::new("Save changes")
//!         .variant(ButtonVariant::Primary)
//!         .build(style)
//!         .key("save")
//!         .on_press(|s: &mut AppState| s.save());
//!     Card::new()
//!         .variant(CardVariant::Elevated)
//!         .child(kit::card_header(style, "Profile", Some("Visible to your workspace"), None))
//!         .build(style)
//!         .child(save)
//! }
//! ```
//!
//! # Native screen map
//!
//! | Component family | Native screens / reference variants |
//! |---|---|
//! | `Button`, `IconButton`, `Kbd`, `Switch`, `Checkbox` | Auth forms, Settings rows, Composer send, rail/header tools, confirm dialogs (`Button` Primary/Secondary/Subtle/Ghost/Danger × Sm/Md/Lg) |
//! | `Badge`, `CountBadge`, `LabelChip`, `PriorityBadge` | Room unread counts, task labels/priority, connection/status pills, forum post tags (`Tone` neutral/accent/success/warning/danger) |
//! | `Tabs`, `SegmentedControl`, `Dropdown`/`menu_panel` | Room tabs (Overview/Members/Pins), display filter (All/Unread/Mentions), room overflow menu & search filters |
//! | `Card`, `CardHeader` | Auth panel, project overview/board cards, docs preview |
//! | `Field`, `SettingsSection`, `SettingsRow` | Auth/login/register/profile forms, Settings appearance/notifications/privacy panels, project property pickers |
//! | `EmptyState`, `Callout`, `Toast`, `Spinner`, `Skeleton`, `SkeletonRow`, `ProgressBar` | Empty room/list states, auth/sync error banners, pinned/docs blockquote callouts, toast stack, auth restoring, loading lists, password strength |
//! | `AttachmentCard` | Chat composer attachments and forum/file previews |
//! | `Avatar`, `AvatarStack`, `Presence`, `RoomRow`, `NavItem`, `RailItem`, `UserRow`, `SearchField` | Workspace rail, sidebar rooms/DMs, mobile bottom nav, member lists, search trigger |
//! | `MessageBubble`, `Composer`, `ChatHeader`, `DayDivider`, `TypingIndicator` | Chat transcript (own/other, reply, reactions, thread, pending/failed/deleted/pinned), composer shell, channel header, transcript separators |
//! | `PageHeader`, `DialogPanel`, `OverlayPanel`, `SearchResultRow` | Projects/Documents/Settings headers, settings/confirm dialogs, global search overlay, auth modal panels |
//! | `Comment`, `VoteRail`, `ForumPostCard` | Forum post feed cards, nested comment tree rows, vote controls |
//! | `TaskCard`, `DocTreeRow`, `ThemeSwatchTile` | Projects board/list cards, Docs navigation tree, Settings appearance palette swatches |
//! | `RichContent`, `Tooltip`, `GradientMark` | Rich markdown renderer (paragraphs/code/links/quotes/lists/attachments/media), hover/focus hints, brand mark |
//!
//! Every catalogued kit component is wired into at least one production
//! native screen; primitives mirror approved web/FigCraft masters
//! (`clients/web/src/components/ui`, `design/figcraft/`).

pub mod appearance;
pub mod chat;
pub mod controls;
pub mod data;
pub mod docs;
pub mod forum;
pub mod layout;
pub mod projects;
pub mod rich;
pub mod style;
pub mod surfaces;
pub mod tooltip;

pub use appearance::{ThemeSwatchTile, gradient_mark, gradient_mark_with_rule, theme_swatch_tile};
pub use chat::{
    Composer, MessageBubble, MessageStatus, Reaction, ReplyPreview, ThreadRef, chat_header,
    day_divider, typing_indicator,
};
pub use docs::{DocTreeRow, DocTreeVariant, doc_tree_row};
pub use forum::{
    Comment, CommentVariant, ForumPostCard, ForumPostVariant, VoteRail, VoteState, comment,
    vote_rail,
};
pub use projects::{TaskCard, TaskCardVariant, task_card};
pub use rich::{RichBlock, RichContent, RichInline, rich_content, rich_inline};
pub use tooltip::{Tooltip, TooltipSide, TooltipVariant, tooltip, tooltip_panel};

pub use controls::{
    Button, ButtonSize, ButtonVariant, CheckboxState, IconButton, IconButtonSize,
    IconButtonVariant, KbdSize, MenuItem, ProgressBarSize, SegmentedSize, SpinnerSize, SwitchSize,
    Tab, TabsSize, badge, button, checkbox, checkbox_state, count_badge, dropdown, icon_button,
    kbd, kbd_sized, menu_item, menu_panel, progress_bar, progress_bar_sized, segment_item,
    segment_item_sized, segmented_track, skeleton, skeleton_circle, skeleton_row, spinner,
    status_badge, switch, switch_row, switch_row_sized, switch_sized, tab_item, tab_item_sized,
    tabs, tabs_sized,
};
pub use data::{
    AvatarSize, Priority, RoomRow, avatar, avatar_stack, label_chip, meta_text, nav_item,
    priority_badge, rail_item, room_row, search_field, search_field_input, search_field_sized,
    timestamp, user_row,
};
pub use layout::{
    DialogSize, PageHeaderSize, SearchResult, dialog_panel, overlay_panel, page_header,
    page_header_sized, search_result_row, settings_row, settings_section,
};
pub use style::{BorderKind, Radius, Style, Tone, TonePalette};
pub use surfaces::{
    AttachmentStatus, Card, CardPadding, CardVariant, EmptySize, Field, FieldSize, FieldState,
    Presence, attachment_card, callout, card, card_header, divider, divider_label,
    divider_vertical, empty_state, field, field_sized, presence_dot, toast,
};

/// Catalog entry describing one kit component, its variants and the native
/// screens it serves.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CatalogEntry {
    pub name: &'static str,
    pub module: &'static str,
    pub variants: &'static str,
    pub screens: &'static str,
}

/// Complete kit inventory (also asserted by `tests/kit_api.rs`).
pub const CATALOG: &[CatalogEntry] = &[
    CatalogEntry {
        name: "Button",
        module: "controls",
        variants: "Primary/Secondary/Subtle/Ghost/Danger × Sm/Md/Lg, loading, disabled, leading icon, full width",
        screens: "Auth, Settings, Chat composer, Projects, Forum, Search, Dialogs",
    },
    CatalogEntry {
        name: "IconButton",
        module: "controls",
        variants: "Ghost/Subtle/Danger, active, Sm/Md/custom size",
        screens: "Rail, Chat header, Sidebar, Composer tools, Attachment download",
    },
    CatalogEntry {
        name: "Switch",
        module: "controls",
        variants: "on/off, Xs/Sm/Md, switch_row with label + description",
        screens: "Settings toggles, Projects watch toggle",
    },
    CatalogEntry {
        name: "Checkbox",
        module: "controls",
        variants: "checked/unchecked",
        screens: "Auth remember-me, task checklist, filter lists",
    },
    CatalogEntry {
        name: "Kbd",
        module: "controls",
        variants: "Sm/Md keycap label",
        screens: "Sidebar search hint, Dropdown shortcuts, Search overlay footer",
    },
    CatalogEntry {
        name: "Badge",
        module: "controls",
        variants: "Tone × soft/solid/dot",
        screens: "Status pills, forum tags, project labels, notifications",
    },
    CatalogEntry {
        name: "CountBadge",
        module: "controls",
        variants: "accent/muted",
        screens: "Sidebar unread counts, mobile room rows",
    },
    CatalogEntry {
        name: "Tabs",
        module: "controls",
        variants: "active/inactive, optional mono count, Sm/Md",
        screens: "Room tabs (Overview/Members/Pins), Forum tabs",
    },
    CatalogEntry {
        name: "SegmentedControl",
        module: "controls",
        variants: "segment_item + segmented_track primitives, Sm/Md",
        screens: "Display filter (All/Unread/Mentions), Search scopes, Settings reductions",
    },
    CatalogEntry {
        name: "Dropdown",
        module: "controls",
        variants: "menu_panel + menu_item with icon/shortcut/tone/disabled/highlight",
        screens: "Room overflow menu, Settings selects, Search filter menus",
    },
    CatalogEntry {
        name: "Spinner",
        module: "controls",
        variants: "Xs/Sm/Md/Lg/custom size, color",
        screens: "Button loading, Auth restoring",
    },
    CatalogEntry {
        name: "Skeleton",
        module: "controls",
        variants: "block, skeleton_row",
        screens: "Loading lists in Chat, Projects, Forum, Docs",
    },
    CatalogEntry {
        name: "ProgressBar",
        module: "controls",
        variants: "fraction + Tone, Xs/Sm/Md/Lg height",
        screens: "Password strength, upload progress",
    },
    CatalogEntry {
        name: "Card",
        module: "surfaces",
        variants: "Elevated/Outlined/Inset × None/Sm/Md/Lg padding",
        screens: "Auth panel, Projects overview, Docs cards, Settings groups",
    },
    CatalogEntry {
        name: "CardHeader",
        module: "surfaces",
        variants: "title, description, trailing action",
        screens: "Project cards, Auth panel headers, Channel panel",
    },
    CatalogEntry {
        name: "Divider",
        module: "surfaces",
        variants: "hairline, labelled, vertical",
        screens: "Settings sections, Search overlay footer, Chat header, Sidebar",
    },
    CatalogEntry {
        name: "EmptyState",
        module: "surfaces",
        variants: "Sm/Md, icon tile, title, description, action",
        screens: "No room selected, empty Projects/Forum/Docs/Search results",
    },
    CatalogEntry {
        name: "Callout",
        module: "surfaces",
        variants: "Tone, optional title, dashed on paper for neutral/warning",
        screens: "Auth error banners, sync warnings, docs blockquotes, pinned notices",
    },
    CatalogEntry {
        name: "Toast",
        module: "surfaces",
        variants: "Tone notice/error/success, dismissible",
        screens: "Copy-link / save / error toasts in Chat, Projects, Settings",
    },
    CatalogEntry {
        name: "Field",
        module: "surfaces",
        variants: "Default/Focused/Error/Disabled, Sm/Md/Lg, label, hint, error, required",
        screens: "Auth login/register/reset/profile, Settings workspace fields, Forum/Docs forms",
    },
    CatalogEntry {
        name: "AttachmentCard",
        module: "surfaces",
        variants: "Ready/Pending/Failed",
        screens: "Chat composer attachments, Forum/Docs file cards",
    },
    CatalogEntry {
        name: "PresenceDot",
        module: "surfaces",
        variants: "Online/Away/Busy/Offline",
        screens: "Avatars, member lists, user row",
    },
    CatalogEntry {
        name: "Avatar",
        module: "data",
        variants: "Xs/Sm/Md/Lg/Xl, presence, ring",
        screens: "Chat messages, sidebar user, member lists, search results",
    },
    CatalogEntry {
        name: "AvatarStack",
        module: "data",
        variants: "initials + overflow count",
        screens: "Thread participants, Forum post authors, Project assignees",
    },
    CatalogEntry {
        name: "RoomRow",
        module: "data",
        variants: "active/unread/muted, glyph icon",
        screens: "Sidebar rooms & DMs, mobile room list",
    },
    CatalogEntry {
        name: "NavItem",
        module: "data",
        variants: "active/inactive",
        screens: "Sidebar navigation, mobile bottom nav",
    },
    CatalogEntry {
        name: "RailItem",
        module: "data",
        variants: "active/inactive workspace/tool wells",
        screens: "Desktop workspace rail",
    },
    CatalogEntry {
        name: "UserRow",
        module: "data",
        variants: "presence + status",
        screens: "Sidebar footer account row, member panels",
    },
    CatalogEntry {
        name: "SearchField",
        module: "data",
        variants: "placeholder, optional shortcut keycap, Sm/Md/Lg",
        screens: "Sidebar search trigger, mobile search entry",
    },
    CatalogEntry {
        name: "LabelChip",
        module: "data",
        variants: "Tone × selected",
        screens: "Project task labels, Forum tags, filters",
    },
    CatalogEntry {
        name: "PriorityBadge",
        module: "data",
        variants: "Low/Medium/High/Urgent",
        screens: "Projects task cards/list rows/detail panel",
    },
    CatalogEntry {
        name: "MessageBubble",
        module: "chat",
        variants: "own/other, compact, pinned, edited, reply, reactions, thread, pending/failed/deleted, dashed on Notebook",
        screens: "Chat transcript (desktop + mobile)",
    },
    CatalogEntry {
        name: "Composer",
        module: "chat",
        variants: "editor + hint + tools + counter + send",
        screens: "Chat composer (desktop + mobile)",
    },
    CatalogEntry {
        name: "ChatHeader",
        module: "chat",
        variants: "glyph, title, topic, actions",
        screens: "Chat pane header, mobile chat header",
    },
    CatalogEntry {
        name: "DayDivider",
        module: "chat",
        variants: "mono uppercase label",
        screens: "Chat transcript day separators",
    },
    CatalogEntry {
        name: "TypingIndicator",
        module: "chat",
        variants: "label",
        screens: "Chat transcript presence",
    },
    CatalogEntry {
        name: "PageHeader",
        module: "layout",
        variants: "title, subtitle, actions, Sm/Md",
        screens: "Projects, Documents/Forum, Settings, Auth headers",
    },
    CatalogEntry {
        name: "DialogPanel",
        module: "layout",
        variants: "Md (480) / Lg (640) + header/body/footer",
        screens: "Settings dialog, task detail dialog, confirm/quick-create dialogs",
    },
    CatalogEntry {
        name: "OverlayPanel",
        module: "layout",
        variants: "custom width surface_0 panel",
        screens: "Global search overlay, mobile sheets, auth modal surfaces",
    },
    CatalogEntry {
        name: "SearchResultRow",
        module: "layout",
        variants: "active/inactive",
        screens: "Global search overlay results",
    },
    CatalogEntry {
        name: "SettingsSection",
        module: "layout",
        variants: "section eyebrow + rows card",
        screens: "Settings appearance/notifications/privacy/security panels",
    },
    CatalogEntry {
        name: "SettingsRow",
        module: "layout",
        variants: "description, trailing control, danger, clickable",
        screens: "Settings rows, project property rows",
    },
    CatalogEntry {
        name: "Comment",
        module: "forum",
        variants: "TopLevel/Nested/DepthCapped/Best/Collapsed/Deleted, depth indent, vote rail, actions, resolved",
        screens: "Forum thread replies, Docs comments",
    },
    CatalogEntry {
        name: "VoteRail",
        module: "forum",
        variants: "Neutral/Up/Down, vertical rail, compact horizontal score pill",
        screens: "Forum post/comment voting rail, footer vote control",
    },
    CatalogEntry {
        name: "ForumPostCard",
        module: "forum",
        variants: "Open/Resolved/Pinned, unread, deleted, compact, tags, author avatar + vote rail + comment count",
        screens: "Forum channel post feed cards",
    },
    CatalogEntry {
        name: "TaskCard",
        module: "projects",
        variants: "Default/Selected/Dragging/Completed, priority, labels, assignee stack, due/meta",
        screens: "Projects board/list task cards",
    },
    CatalogEntry {
        name: "DocTreeRow",
        module: "docs",
        variants: "Active/Inactive/Nested/Proto, depth indent, icon, badge",
        screens: "Docs navigation tree",
    },
    CatalogEntry {
        name: "ThemeSwatchTile",
        module: "appearance",
        variants: "selected/unselected, light/dark preview, palette name",
        screens: "Settings appearance theme swatches",
    },
    CatalogEntry {
        name: "GradientMark",
        module: "appearance",
        variants: "inline pixel mark, optional hairline rule",
        screens: "Brand mark in headers/dialogs",
    },
    CatalogEntry {
        name: "RichContent",
        module: "rich",
        variants: "paragraph/heading/bold/italic/code/link/mention/quote/list/attachment/image/rule, code blocks, on-accent",
        screens: "Chat messages, forum posts, docs excerpts",
    },
    CatalogEntry {
        name: "Tooltip",
        module: "tooltip",
        variants: "Label/Panel, side Top/Bottom/Left/Right, delay, shortcut, native help attach + anchored overlay",
        screens: "Hover/focus hints (title bar, icon buttons, metadata)",
    },
];

/// Number of catalogued kit components (sanity helper for tests/tooling).
pub const CATALOG_COUNT: usize = CATALOG.len();
