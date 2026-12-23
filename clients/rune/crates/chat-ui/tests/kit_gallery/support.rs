//! Shared gallery fixtures, state, and cell/section layout helpers.

use chat_ui::kit::*;
use chat_ui::theme::{ChatTokens, Palette, ThemeMode, scale};
use rune::{El, TextEdit, col, row, text, text_input};

pub(super) const FONTS: &[&[u8]] = &[
    include_bytes!("../../../../assets/fonts/BricolageGrotesque.ttf"),
    include_bytes!("../../../../assets/fonts/Geist.ttf"),
    include_bytes!("../../../../assets/fonts/GeistMono.ttf"),
    include_bytes!("../../../../assets/fonts/Caveat.ttf"),
    include_bytes!("../../../../assets/fonts/PatrickHand.ttf"),
];

pub(super) const CELL_KEYS: &[&str] = &[
    // 01 controls
    "g-cell-btn-primary",
    "g-cell-btn-secondary",
    "g-cell-btn-subtle",
    "g-cell-btn-ghost",
    "g-cell-btn-danger",
    "g-cell-btn-sm",
    "g-cell-btn-md",
    "g-cell-btn-lg",
    "g-cell-btn-loading",
    "g-cell-btn-disabled",
    "g-cell-iconbuttons",
    "g-cell-switch",
    "g-cell-switch-row",
    "g-cell-checkbox",
    "g-cell-kbd",
    "g-cell-badges",
    "g-cell-counts",
    "g-cell-spinner",
    "g-cell-progress",
    "g-cell-skeleton",
    // 02 tabs / menus / notices
    "g-cell-tabs",
    "g-cell-segmented",
    "g-cell-menu",
    "g-cell-toasts",
    "g-cell-callouts",
    // 03 forms / cards / empties
    "g-cell-field-default",
    "g-cell-field-sizes",
    "g-cell-field-focus",
    "g-cell-field-error",
    "g-cell-field-disabled",
    "g-cell-card-elevated",
    "g-cell-card-outlined",
    "g-cell-card-inset",
    "g-cell-attachments",
    "g-cell-empty-lg",
    "g-cell-empty-sm",
    // 04 navigation / data
    "g-cell-rail",
    "g-cell-rooms",
    "g-cell-navitems",
    "g-cell-userrow",
    "g-cell-searchfield",
    "g-cell-avatars",
    "g-cell-presence",
    "g-cell-chips",
    "g-cell-priorities",
    "g-cell-meta",
    // 05 chat
    "g-cell-chat-header",
    "g-cell-bubble-other",
    "g-cell-bubble-own",
    "g-cell-bubble-states",
    "g-cell-typing",
    "g-cell-composer",
    "g-cell-day",
    // 06 overlays
    "g-cell-dialog-md",
    "g-cell-dialog-lg",
    "g-cell-overlay",
    "g-cell-settings",
    "g-cell-pageheader",
    // 07 composites / rich primitives (C4)
    "g-cell-comment",
    "g-cell-vote-rail",
    "g-cell-forum-post",
    "g-cell-task-card",
    "g-cell-doc-tree",
    "g-cell-theme-swatches",
    "g-cell-rich-content",
    "g-cell-tooltip",
    "g-cell-gradient-mark",
];

pub(super) struct GalleryState {
    pub(super) style: Style,
    pub(super) dark: bool,
    pub(super) name: TextEdit,
    pub(super) focus: TextEdit,
    pub(super) error: TextEdit,
    pub(super) disabled: TextEdit,
    pub(super) composer: TextEdit,
}

impl GalleryState {
    pub(super) fn new(compact: bool, dark: bool) -> Self {
        let tokens = ChatTokens::resolve(
            Palette::Notebook,
            if dark {
                ThemeMode::Dark
            } else {
                ThemeMode::Light
            },
            false,
        );
        Self {
            style: Style::new(tokens).compact(compact),
            dark,
            name: TextEdit::new("Mina Park"),
            focus: TextEdit::new("Design system, critique, and interface craft"),
            error: TextEdit::new("design team"),
            disabled: TextEdit::new("Locked by workspace policy"),
            composer: TextEdit::new(""),
        }
    }
}

pub(super) fn cell(s: &Style, key: &'static str, width: Option<f32>, child: El) -> El {
    let t = s.tokens();
    // Every component gets its own quiet surface tile with breathing room, so
    // specimens never sit on top of each other in one dense block.
    let mut tile = col()
        .key(key)
        .min_w(0.0)
        .padding(if s.is_compact() { 8.0 } else { 14.0 })
        .fill(t.surface_0)
        .border(1.0, t.border_subtle)
        .radius(scale::RADIUS_LG)
        .child(child);
    if s.is_compact() {
        tile = tile.w_full();
    } else if let Some(w) = width {
        tile = tile.w(w + 28.0);
    }
    tile
}

pub(super) fn cells(s: &Style, items: Vec<El>) -> El {
    if s.is_compact() {
        col().w_full().gap(16.0).children(items)
    } else {
        row()
            .w_full()
            .flex_wrap()
            .gap(22.0)
            .items_start()
            .children(items)
    }
}

pub(super) fn section(
    s: &Style,
    key: &'static str,
    eyebrow: &'static str,
    title: &'static str,
    items: Vec<El>,
) -> El {
    let t = s.tokens();
    let head = col()
        .w_full()
        .gap(2.0)
        .child(
            text(eyebrow.to_string())
                .font(s.mono(9.5, 600.0))
                .color(t.accent_text),
        )
        .child(
            text(title.to_string())
                .font(s.display(18.0, 680.0))
                .color(t.text_primary)
                .wrap(),
        );
    let body = col()
        .w_full()
        .gap(20.0)
        .padding(if s.is_compact() { 12.0 } else { 24.0 })
        .fill(t.surface_1)
        .child(head)
        .child(cells(s, items));
    let body = s.radius(body, Radius::Feature);
    let body = s.border(body, BorderKind::Subtle);
    col().key(key).w_full().child(body)
}

pub(super) fn input_control(
    state: &GalleryState,
    edit: &TextEdit,
    key: &'static str,
    label: &str,
    placeholder: &str,
) -> El {
    let s = &state.style;
    text_input(edit, s.ui(13.5, 400.0))
        .key(key)
        .label(label.to_string())
        .placeholder(placeholder.to_string(), s.text_tertiary)
        .color(s.text_primary)
        .w_full()
        .min_w(0.0)
        .padding(4.0)
}
