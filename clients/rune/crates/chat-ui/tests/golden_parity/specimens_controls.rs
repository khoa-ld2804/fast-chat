//! Golden specimens: controls and status indicators.

use chat_ui::icons;
use chat_ui::kit::*;
use rune::{El, col, row, text};

use super::state::GoldenState;

pub(super) fn body(id: &str, st: &GoldenState) -> Option<El> {
    let s = &st.style;
    let t = s.tokens();
    let body = match id {
        "Button" => col()
            .w_full()
            .gap(8.0)
            .child(
                row()
                    .gap(6.0)
                    .flex_wrap()
                    .child(button(s, "Create room", ButtonVariant::Primary))
                    .child(button(s, "Cancel", ButtonVariant::Secondary))
                    .child(button(s, "Preview", ButtonVariant::Subtle))
                    .child(button(s, "Skip", ButtonVariant::Ghost))
                    .child(button(s, "Leave room", ButtonVariant::Danger)),
            )
            .child(
                row()
                    .gap(6.0)
                    .flex_wrap()
                    .items_center()
                    .child(Button::new("Small").size(ButtonSize::Sm).build(s))
                    .child(Button::new("Medium").build(s))
                    .child(Button::new("Large").size(ButtonSize::Lg).build(s))
                    .child(
                        Button::new("Attach")
                            .leading(icons::PAPERCLIP)
                            .build(s),
                    )
                    .child(Button::new("Saving").loading(true).build(s))
                    .child(Button::new("Disabled").disabled(true).build(s)),
            )
            .child(Button::new("Full width").full_width(true).build(s)),
        "IconButton" => col()
            .gap(8.0)
            .child(
                row()
                    .items_center()
                    .gap(6.0)
                    .child(IconButton::new(icons::SEARCH, "Search").build(s))
                    .child(
                        IconButton::new(icons::SETTINGS, "Settings")
                            .variant(IconButtonVariant::Subtle)
                            .build(s),
                    )
                    .child(
                        IconButton::new(icons::X, "Remove")
                            .variant(IconButtonVariant::Danger)
                            .build(s),
                    )
                    .child(IconButton::new(icons::PANEL_RIGHT, "Channel details").active(true).build(s)),
            )
            .child(
                row()
                    .items_center()
                    .gap(6.0)
                    .child(IconButton::new(icons::PLUS, "Small add").size(24.0).build(s))
                    .child(IconButton::new(icons::BELL, "Notifications").size(32.0).build(s))
                    .child(IconButton::new(icons::MENU, "Menu").size(40.0).build(s)),
            ),
        "Switch" => col()
            .w_full()
            .gap(10.0)
            .child(
                row()
                    .items_center()
                    .gap(10.0)
                    .child(switch(s, true))
                    .child(switch(s, false)),
            )
            .child(switch_row(
                s,
                "Reduce motion",
                Some("Prefer gentle static transitions"),
                true,
            ))
            .child(switch_row(
                s,
                "Message timestamps",
                Some("Always show full timestamps"),
                false,
            )),
        "Checkbox" => col()
            .gap(8.0)
            .child(
                row()
                    .items_center()
                    .gap(10.0)
                    .child(checkbox_state(s, CheckboxState::Checked))
                    .child(checkbox_state(s, CheckboxState::Unchecked))
                    .child(checkbox_state(s, CheckboxState::Indeterminate))
                    .child(
                        text("Checked / unchecked / indeterminate".to_string())
                            .font(s.ui(12.5, 400.0))
                            .color(t.text_secondary),
                    ),
            ),
        "Kbd" => row()
            .items_center()
            .gap(6.0)
            .flex_wrap()
            .child(kbd(s, "⌘K"))
            .child(kbd(s, "⇧E"))
            .child(kbd(s, "Esc"))
            .child(kbd(s, "Enter")),
        "Badge" => {
            let mut c = col().gap(6.0).w_full();
            for tone in Tone::ALL {
                c = c.child(
                    row()
                        .gap(6.0)
                        .items_center()
                        .flex_wrap()
                        .child(badge(s, tone.id().to_string(), tone))
                        .child(status_badge(s, tone.id().to_string(), tone, true)),
                );
            }
            c
        }
        "CountBadge" => row()
            .items_center()
            .gap(8.0)
            .child(count_badge(s, 3, false))
            .child(count_badge(s, 12, false))
            .child(count_badge(s, 99, true))
            .child(meta_text(s, "accent / muted")),
        "Tabs" => tabs(
            s,
            &[
                Tab::new("Overview", true).count("24"),
                Tab::new("Members", false).count("8"),
                Tab::new("Pins", false).count("3"),
            ],
        ),
        "SegmentedControl" => col()
            .gap(8.0)
            .child(segmented_track(
                s,
                vec![
                    segment_item(s, "All", true),
                    segment_item(s, "Unread", false),
                    segment_item(s, "Mentions", false),
                ],
            ))
            .child(segmented_track(
                s,
                vec![
                    segment_item(s, "Board", true),
                    segment_item(s, "List", false),
                    segment_item(s, "Timeline", false),
                ],
            )),
        "Dropdown" => dropdown(
            s,
            250.0,
            &[
                MenuItem::new("Mark as read").icon(icons::CHECK).shortcut("⇧E"),
                MenuItem::new("Mute room").icon(icons::BELL),
                MenuItem::new("Pin to top").icon(icons::PIN),
                MenuItem::new("Copy room link")
                    .icon(icons::FILE_TEXT)
                    .shortcut("⌘C"),
                MenuItem::new("Leave room").icon(icons::X).tone(Tone::Danger),
            ],
            Some(0),
        ),
        "Spinner" => row()
            .items_center()
            .gap(14.0)
            .child(spinner(s, 14.0, t.accent))
            .child(spinner(s, 20.0, t.accent))
            .child(spinner(s, 28.0, t.accent))
            .child(spinner(s, 20.0, t.text_tertiary))
            .child(meta_text(s, "14 · 20 · 28 px")),
        "Skeleton" => col()
            .w_full()
            .gap(8.0)
            .child(skeleton_row(s))
            .child(
                row()
                    .items_center()
                    .gap(8.0)
                    .child(skeleton_circle(s, 28.0))
                    .child(skeleton(s, 140.0, 28.0)),
            )
            .child(skeleton(s, 180.0, 10.0))
            .child(skeleton(s, 120.0, 8.0)),
        "ProgressBar" => col()
            .w_full()
            .gap(6.0)
            .child(progress_bar(s, 220.0, 0.35, Tone::Danger))
            .child(progress_bar(s, 220.0, 0.65, Tone::Warning))
            .child(progress_bar(s, 220.0, 0.9, Tone::Success)),
        _ => return None,
    };
    Some(body)
}
