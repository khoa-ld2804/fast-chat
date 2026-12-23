//! Golden matrix catalog, family definitions, and sheet descriptors.

use chat_ui::theme::Palette;

pub(super) const FONTS: &[&[u8]] = &[
    include_bytes!("../../../../assets/fonts/BricolageGrotesque.ttf"),
    include_bytes!("../../../../assets/fonts/Geist.ttf"),
    include_bytes!("../../../../assets/fonts/GeistMono.ttf"),
    include_bytes!("../../../../assets/fonts/Caveat.ttf"),
    include_bytes!("../../../../assets/fonts/PatrickHand.ttf"),
];

pub(super) const DESKTOP_WIDTH: f32 = 1600.0;
pub(super) const MOBILE_WIDTH: f32 = 390.0;
pub(super) const TMP: &str = "/tmp/opencode/golden";

#[derive(Clone, Copy)]
pub(super) struct FamilyDef {
    pub(super) slug: &'static str,
    pub(super) title: &'static str,
    pub(super) blurb: &'static str,
    pub(super) ids: &'static [&'static str],
}

pub(super) static FAMILIES: &[FamilyDef] = &[
    FamilyDef {
        slug: "controls",
        title: "01 · CONTROLS",
        blurb: "Buttons, icon buttons, status badges, counts, loaders & progress",
        ids: &[
            "Button",
            "IconButton",
            "Badge",
            "CountBadge",
            "Spinner",
            "Skeleton",
            "ProgressBar",
            "Kbd",
        ],
    },
    FamilyDef {
        slug: "inputs-navigation",
        title: "02 · INPUTS & NAVIGATION",
        blurb: "Switches, checkboxes, tabs, segmented controls, menus, fields & search",
        ids: &[
            "Switch",
            "Checkbox",
            "Tabs",
            "SegmentedControl",
            "Dropdown",
            "Field",
            "SearchField",
        ],
    },
    FamilyDef {
        slug: "surfaces",
        title: "03 · SURFACES & FEEDBACK",
        blurb: "Cards, dividers, empty states, callouts, toasts, attachments & status",
        ids: &[
            "Card",
            "CardHeader",
            "Divider",
            "EmptyState",
            "Callout",
            "Toast",
            "AttachmentCard",
            "PresenceDot",
            "LabelChip",
            "PriorityBadge",
        ],
    },
    FamilyDef {
        slug: "data-chat",
        title: "04 · DATA & CHAT",
        blurb: "Avatars, rows, nav rails, message bubbles, composer, header & transcript chrome",
        ids: &[
            "Avatar",
            "AvatarStack",
            "RoomRow",
            "NavItem",
            "RailItem",
            "UserRow",
            "MessageBubble",
            "Composer",
            "ChatHeader",
            "DayDivider",
            "TypingIndicator",
        ],
    },
    FamilyDef {
        slug: "layout-overlays",
        title: "05 · LAYOUT & OVERLAYS",
        blurb: "Page headers, dialogs, overlays, search results & settings",
        ids: &[
            "PageHeader",
            "DialogPanel",
            "OverlayPanel",
            "SearchResultRow",
            "SettingsSection",
            "SettingsRow",
        ],
    },
    FamilyDef {
        slug: "composites",
        title: "06 · COMPOSITES & RICH PRIMITIVES",
        blurb: "Forum comments/posts/tasks, docs tree, swatches, rich content, tooltips & brand",
        ids: &[
            "Comment",
            "VoteRail",
            "ForumPostCard",
            "TaskCard",
            "DocTreeRow",
            "ThemeSwatchTile",
            "RichContent",
            "Tooltip",
            "GradientMark",
        ],
    },
];

pub(super) const THEME_REPS: &[&str] = &[
    "Button",
    "Badge",
    "Spinner",
    "Card",
    "Callout",
    "Toast",
    "Field",
    "MessageBubble",
    "Composer",
    "RoomRow",
    "TaskCard",
    "GradientMark",
];

pub(super) fn all_ids() -> Vec<&'static str> {
    FAMILIES.iter().flat_map(|f| f.ids.iter().copied()).collect()
}

pub(super) fn family_for(id: &str) -> &'static FamilyDef {
    FAMILIES
        .iter()
        .find(|f| f.ids.contains(&id))
        .unwrap_or_else(|| panic!("component {id} not assigned to a family"))
}

#[derive(Clone, Copy)]
pub(super) enum SheetKind {
    Family(&'static FamilyDef),
    Full,
    Theme(Palette, bool),
}

pub(super) fn expected_ids(kind: SheetKind) -> Vec<&'static str> {
    match kind {
        SheetKind::Family(f) => f.ids.to_vec(),
        SheetKind::Full => all_ids(),
        SheetKind::Theme(..) => THEME_REPS.to_vec(),
    }
}
