//! 04 · navigation & data section.

use chat_ui::icons;
use chat_ui::kit::*;
use rune::{El, col, row};

use super::support::{GalleryState, cell, section};

pub(super) fn build(_state: &GalleryState) -> El {
    let s = _state.style;
    let compact = s.is_compact();

    // ---------------- 04 navigation / data ----------------
    let nav_section = section(
        &s,
        "g-sec-nav",
        "04 · NAVIGATION & DATA",
        "Rail, rooms, people & tags",
        vec![
            cell(
                &s,
                "g-cell-rail",
                None,
                row()
                    .items_center()
                    .gap(6.0)
                    .child(rail_item(&s, icons::MESSAGE_SQUARE, "Chats", true))
                    .child(rail_item(&s, icons::FOLDER, "Projects", false))
                    .child(rail_item(&s, icons::SETTINGS, "Settings", false)),
            ),
            cell(
                &s,
                "g-cell-rooms",
                Some(if compact { 0.0 } else { 250.0 }),
                col()
                    .w_full()
                    .gap(2.0)
                    .child(room_row(
                        &s,
                        RoomRow::new("design").glyph(icons::HASH).active(true),
                    ))
                    .child(room_row(
                        &s,
                        RoomRow::new("general").glyph(icons::HASH).unread(3),
                    ))
                    .child(room_row(
                        &s,
                        RoomRow::new("muted-notes").glyph(icons::HASH).muted(true),
                    ))
                    .child(room_row(
                        &s,
                        RoomRow::new("Mina Park").glyph(icons::AT_SIGN),
                    )),
            ),
            cell(
                &s,
                "g-cell-navitems",
                Some(if compact { 0.0 } else { 220.0 }),
                col()
                    .w_full()
                    .gap(2.0)
                    .child(nav_item(&s, icons::MESSAGE_SQUARE, "Chats", true))
                    .child(nav_item(&s, icons::FOLDER, "Projects", false))
                    .child(nav_item(&s, icons::SETTINGS, "Settings", false)),
            ),
            cell(
                &s,
                "g-cell-userrow",
                Some(if compact { 0.0 } else { 250.0 }),
                user_row(&s, "AK", "Alex Kim", "Online", Presence::Online),
            ),
            cell(
                &s,
                "g-cell-searchfield",
                Some(if compact { 0.0 } else { 250.0 }),
                col()
                    .w_full()
                    .gap(6.0)
                    .child(search_field_sized(
                        &s,
                        "Search · sm",
                        Some("⌘K"),
                        FieldSize::Sm,
                    ))
                    .child(search_field_sized(
                        &s,
                        "Search · md",
                        Some("⌘K"),
                        FieldSize::Md,
                    ))
                    .child(search_field_sized(
                        &s,
                        "Search · lg",
                        Some("⌘K"),
                        FieldSize::Lg,
                    )),
            ),
            cell(
                &s,
                "g-cell-avatars",
                None,
                col()
                    .gap(8.0)
                    .child(
                        row()
                            .items_end()
                            .gap(8.0)
                            .child(avatar(&s, "XS", AvatarSize::Xs, None, false))
                            .child(avatar(
                                &s,
                                "SM",
                                AvatarSize::Sm,
                                Some(Presence::Online),
                                false,
                            ))
                            .child(avatar(
                                &s,
                                "MD",
                                AvatarSize::Md,
                                Some(Presence::Away),
                                false,
                            ))
                            .child(avatar(&s, "LG", AvatarSize::Lg, Some(Presence::Busy), true))
                            .child(avatar(
                                &s,
                                "XL",
                                AvatarSize::Xl,
                                Some(Presence::Offline),
                                false,
                            )),
                    )
                    .child(avatar_stack(&s, &["MP", "SK", "JL"], 3)),
            ),
            cell(
                &s,
                "g-cell-presence",
                None,
                row()
                    .items_center()
                    .gap(8.0)
                    .child(presence_dot(&s, Presence::Online, 10.0))
                    .child(presence_dot(&s, Presence::Away, 10.0))
                    .child(presence_dot(&s, Presence::Busy, 10.0))
                    .child(presence_dot(&s, Presence::Offline, 10.0))
                    .child(meta_text(&s, "4 states")),
            ),
            cell(
                &s,
                "g-cell-chips",
                Some(if compact { 0.0 } else { 320.0 }),
                row()
                    .flex_wrap()
                    .gap(6.0)
                    .child(label_chip(&s, "design", Tone::Accent, true))
                    .child(label_chip(&s, "native", Tone::Neutral, false))
                    .child(label_chip(&s, "shipped", Tone::Success, false))
                    .child(label_chip(&s, "review", Tone::Warning, false))
                    .child(label_chip(&s, "blocked", Tone::Danger, false)),
            ),
            cell(
                &s,
                "g-cell-priorities",
                Some(if compact { 0.0 } else { 320.0 }),
                row()
                    .flex_wrap()
                    .gap(6.0)
                    .child(priority_badge(&s, Priority::Low))
                    .child(priority_badge(&s, Priority::Medium))
                    .child(priority_badge(&s, Priority::High))
                    .child(priority_badge(&s, Priority::Urgent)),
            ),
            cell(
                &s,
                "g-cell-meta",
                None,
                row()
                    .items_center()
                    .gap(8.0)
                    .child(timestamp(&s, "09:31"))
                    .child(meta_text(&s, "PNG · 1.2 MB"))
                    .child(kbd(&s, "Esc")),
            ),
        ],
    );

    nav_section
}
