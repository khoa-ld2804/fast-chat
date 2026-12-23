//! 06 · overlays section.

use chat_ui::icons;
use chat_ui::kit::*;
use rune::{El, col, el, row, text};

use super::support::{GalleryState, cell, input_control, section};

pub(super) fn build(state: &GalleryState) -> El {
    let s = state.style;
    let compact = s.is_compact();

    // ---------------- 06 overlays ----------------
    let dialog_md = dialog_panel(
        &s,
        DialogSize::Md,
        "Create channel",
        Some("Channels are where teammates share updates and decisions."),
        vec![
            field(
                &s,
                "Channel name",
                input_control(
                    state,
                    &state.name,
                    "g-dialog-name",
                    "Channel name",
                    "e.g. design-critique",
                ),
                Some("Lowercase letters, numbers and dashes."),
                false,
            ),
            switch_row(
                &s,
                "Make private",
                Some("Only invited members can join."),
                false,
            ),
        ],
        vec![
            button(&s, "Cancel", ButtonVariant::Ghost),
            button(&s, "Create", ButtonVariant::Primary),
        ],
    );
    let dialog_lg = dialog_panel(
        &s,
        DialogSize::Lg,
        "Settings",
        Some("Appearance and notifications for this workspace."),
        vec![
            settings_section(
                &s,
                "Appearance",
                Some("Palette, theme and sketch radii"),
                vec![
                    settings_row(
                        &s,
                        "Palette",
                        Some("Notebook · warm sketchbook paper"),
                        Some(badge(&s, "Notebook", Tone::Accent)),
                        false,
                    ),
                    settings_row(
                        &s,
                        "Reduce motion",
                        Some("Prefer gentle static transitions"),
                        Some(switch(&s, true)),
                        false,
                    ),
                    settings_row(
                        &s,
                        "Message timestamps",
                        Some("Always show full timestamps"),
                        Some(switch(&s, false)),
                        false,
                    ),
                ],
            ),
            settings_section(
                &s,
                "Danger zone",
                Some("Irreversible workspace actions"),
                vec![settings_row(
                    &s,
                    "Delete workspace",
                    Some("This cannot be undone."),
                    None,
                    true,
                )],
            ),
        ],
        vec![
            button(&s, "Reset", ButtonVariant::Ghost),
            button(&s, "Done", ButtonVariant::Primary),
        ],
    );
    let overlay = overlay_panel(&s, 600.0, vec![
        row().w_full().gap(8.0).padding(12.0).items_center()
            .child(el().grow(1.0).min_w(0.0).child(
                row().w_full().h(36.0).px(10.0).gap(8.0).items_center().fill(s.surface_inset)
                    .border(1.0, s.accent_border)
                    .child(icons::glyph(icons::SEARCH, 14.0, s.text_tertiary))
                    .child(text("tokens".to_string()).font(s.ui(13.0, 400.0)).color(s.text_primary).grow(1.0))
                    .child(kbd(&s, "Esc"))))
            .child(kbd(&s, "⌘K")),
        el().w_full().h(1.0).fill(s.border_subtle),
        col().w_full().gap(2.0).padding(8.0)
            .child(search_result_row(&s, &SearchResult::new("MP", "Mina Park", "#design", "09:24", "Tokens mapped to variables — every surface now inherits the Notebook palette.").active(true)))
            .child(search_result_row(&s, &SearchResult::new("SK", "Sofia Kim", "#general", "Yesterday", "Base kit specimens pass review after the token swap."))),
        el().w_full().h(1.0).fill(s.border_subtle),
        row().w_full().gap(10.0).padding(10.0).items_center()
            .child(kbd(&s, "↑↓")).child(meta_text(&s, "navigate"))
            .child(kbd(&s, "↵")).child(meta_text(&s, "open"))
            .child(kbd(&s, "Esc")).child(meta_text(&s, "close")),
    ]);
    let settings_card = settings_section(
        &s,
        "Notifications",
        Some("Choose what reaches you"),
        vec![
            settings_row(
                &s,
                "Mentions only",
                Some("Only notify when someone @mentions you"),
                Some(switch(&s, true)),
                false,
            ),
            settings_row(
                &s,
                "Direct messages",
                Some("Always notify for new DMs"),
                Some(switch(&s, true)),
                false,
            ),
            settings_row(
                &s,
                "Push notifications",
                Some("Unavailable on this device"),
                Some(badge(&s, "Off", Tone::Neutral)),
                false,
            ),
        ],
    );

    let page_head = page_header(
        &s,
        "Projects",
        Some("Board, list and timeline views for the Design team"),
        vec![button(&s, "New project", ButtonVariant::Primary)],
    );
    let overlays_section = section(
        &s,
        "g-sec-overlays",
        "06 · OVERLAYS & PAGE CHROME",
        "Dialogs, search, settings & headers",
        vec![
            cell(
                &s,
                "g-cell-dialog-md",
                Some(if compact { 0.0 } else { 480.0 }),
                dialog_md,
            ),
            cell(
                &s,
                "g-cell-dialog-lg",
                Some(if compact { 0.0 } else { 640.0 }),
                dialog_lg,
            ),
            cell(
                &s,
                "g-cell-overlay",
                Some(if compact { 0.0 } else { 640.0 }),
                overlay,
            ),
            cell(
                &s,
                "g-cell-settings",
                Some(if compact { 0.0 } else { 440.0 }),
                settings_card,
            ),
            cell(
                &s,
                "g-cell-pageheader",
                Some(if compact { 0.0 } else { 640.0 }),
                col()
                    .w_full()
                    .gap(16.0)
                    .child(page_head)
                    .child(page_header_sized(
                        &s,
                        "Appearance",
                        Some("Dense panel header"),
                        vec![button(&s, "Reset", ButtonVariant::Ghost)],
                        PageHeaderSize::Sm,
                    )),
            ),
        ],
    );

    overlays_section
}
