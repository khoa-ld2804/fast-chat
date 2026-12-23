//! Golden specimens: dialogs, overlays, search results, and settings.

use chat_ui::icons;
use chat_ui::kit::*;
use chat_ui::theme::scale;
use rune::{El, col, el, row, text};

use super::state::{GoldenState, input_control};

pub(super) fn body(id: &str, st: &GoldenState) -> Option<El> {
    let s = &st.style;
    let t = s.tokens();
    let body = match id {
        "DialogPanel" => col()
            .w_full()
            .gap(12.0)
            .child(dialog_panel(
                s,
                DialogSize::Md,
                "Create channel",
                Some("Channels are where teammates share updates and decisions."),
                vec![field(
                    s,
                    "Channel name",
                    input_control(st, &st.name, "gp-dialog-channel", "Channel name", "new-channel"),
                    Some("Lowercase letters, numbers and dashes."),
                    false,
                )],
                vec![
                    button(s, "Cancel", ButtonVariant::Ghost),
                    button(s, "Create channel", ButtonVariant::Primary),
                ],
            ))
            .child(dialog_panel(
                s,
                DialogSize::Lg,
                "Settings",
                Some("Appearance and notifications for this workspace."),
                vec![settings_section(
                    s,
                    "Appearance",
                    Some("Palette, theme and sketch radii"),
                    vec![
                        settings_row(
                            s,
                            "Palette",
                            Some("Notebook · warm sketchbook paper"),
                            Some(badge(s, "Notebook", Tone::Accent)),
                            false,
                        ),
                        settings_row(
                            s,
                            "Reduce motion",
                            Some("Prefer gentle static transitions"),
                            Some(switch(s, true)),
                            false,
                        ),
                    ],
                )],
                vec![
                    button(s, "Close", ButtonVariant::Ghost),
                    button(s, "Save changes", ButtonVariant::Primary),
                ],
            )),
        "OverlayPanel" => overlay_panel(
            s,
            600.0,
            vec![
                row()
                    .w_full()
                    .gap(8.0)
                    .padding(12.0)
                    .items_center()
                    .child(el().grow(1.0).min_w(0.0).child(
                        row()
                            .w_full()
                            .h(36.0)
                            .px(10.0)
                            .gap(8.0)
                            .items_center()
                            .fill(s.surface_inset)
                            .border(1.0, s.accent_border)
                            .child(icons::glyph(icons::SEARCH, 14.0, s.text_tertiary))
                            .child(
                                text("tokens".to_string())
                                    .font(s.ui(13.0, 400.0))
                                    .color(s.text_primary)
                                    .grow(1.0),
                            )
                            .child(kbd(s, "Esc")),
                    ))
                    .child(kbd(s, "⌘K")),
                el().w_full().h(1.0).fill(s.border_subtle),
                col()
                    .w_full()
                    .gap(2.0)
                    .padding(8.0)
                    .child(search_result_row(
                        s,
                        &SearchResult::new(
                            "MP",
                            "Mina Park",
                            "#design",
                            "09:24",
                            "Tokens mapped to variables — every surface now inherits the Notebook palette.",
                        )
                        .active(true),
                    ))
                    .child(search_result_row(
                        s,
                        &SearchResult::new(
                            "SK",
                            "Sofia Kim",
                            "#general",
                            "Yesterday",
                            "Base kit specimens pass review after the token swap.",
                        ),
                    )),
                el().w_full().h(1.0).fill(s.border_subtle),
                row()
                    .w_full()
                    .gap(10.0)
                    .padding(10.0)
                    .items_center()
                    .child(kbd(s, "↑↓"))
                    .child(meta_text(s, "Navigate"))
                    .child(kbd(s, "↵"))
                    .child(meta_text(s, "Open"))
                    .child(el().grow(1.0))
                    .child(meta_text(s, "2 results")),
            ],
        ),
        "SearchResultRow" => el()
            .w_full()
            .fill(t.surface_1)
            .radius(scale::RADIUS_LG)
            .border(1.0, t.border_subtle)
            .padding(6.0)
            .child(
                col()
                    .w_full()
                    .gap(2.0)
                    .child(search_result_row(
                        s,
                        &SearchResult::new(
                            "MP",
                            "Mina Park",
                            "#design",
                            "09:24",
                            "Tokens mapped to variables — every surface now inherits the Notebook palette.",
                        )
                        .active(true),
                    ))
                    .child(search_result_row(
                        s,
                        &SearchResult::new(
                            "SK",
                            "Sofia Kim",
                            "#general",
                            "Yesterday",
                            "Base kit specimens pass review after the token swap.",
                        ),
                    )),
            ),
        "SettingsSection" => settings_section(
            s,
            "Appearance",
            Some("Palette, theme and sketch radii"),
            vec![
                settings_row(
                    s,
                    "Palette",
                    Some("Notebook · warm sketchbook paper"),
                    Some(badge(s, "Notebook", Tone::Accent)),
                    false,
                ),
                settings_row(
                    s,
                    "Reduce motion",
                    Some("Prefer gentle static transitions"),
                    Some(switch(s, true)),
                    false,
                ),
                settings_row(
                    s,
                    "Message timestamps",
                    Some("Always show full timestamps"),
                    Some(switch(s, false)),
                    false,
                ),
                settings_row(
                    s,
                    "Delete workspace",
                    Some("This cannot be undone."),
                    None,
                    true,
                ),
            ],
        ),
        "SettingsRow" => col()
            .w_full()
            .gap(4.0)
            .child(settings_row(
                s,
                "Palette",
                Some("Notebook · warm sketchbook paper"),
                Some(badge(s, "Notebook", Tone::Accent)),
                false,
            ))
            .child(settings_row(
                s,
                "Notifications",
                Some("Mentions and direct messages"),
                Some(switch(s, true)),
                false,
            ))
            .child(settings_row(
                s,
                "Unavailable on this device",
                Some("Managed by workspace policy"),
                Some(badge(s, "Off", Tone::Neutral)),
                false,
            ))
            .child(settings_row(
                s,
                "Delete workspace",
                Some("This cannot be undone."),
                None,
                true,
            )),
        _ => return None,
    };
    Some(body)
}
