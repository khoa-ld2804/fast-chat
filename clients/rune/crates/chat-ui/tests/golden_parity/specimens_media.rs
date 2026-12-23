//! Golden specimens: avatars, rows, search, labels, and chat framing.

use chat_ui::icons;
use chat_ui::kit::*;
use rune::{El, col, row, text_input};

use super::state::GoldenState;

pub(super) fn body(id: &str, st: &GoldenState) -> Option<El> {
    let s = &st.style;
    let body = match id {
        "AttachmentCard" => col()
            .w_full()
            .gap(8.0)
            .child(attachment_card(
                s,
                "badge-motion-study.png",
                "PNG · 1.2 MB",
                AttachmentStatus::Ready,
            ))
            .child(attachment_card(
                s,
                "launch-brief.md",
                "Uploading · 64%",
                AttachmentStatus::Pending,
            ))
            .child(attachment_card(
                s,
                "recording.mp4",
                "Failed · retry",
                AttachmentStatus::Failed,
            )),
        "PresenceDot" => row()
            .items_center()
            .gap(10.0)
            .flex_wrap()
            .child(presence_dot(s, Presence::Online, 10.0))
            .child(presence_dot(s, Presence::Away, 10.0))
            .child(presence_dot(s, Presence::Busy, 10.0))
            .child(presence_dot(s, Presence::Offline, 10.0))
            .child(meta_text(s, "Online · Away · Busy · Offline")),
        "Avatar" => col()
            .w_full()
            .gap(8.0)
            .child(
                row()
                    .items_end()
                    .gap(8.0)
                    .flex_wrap()
                    .child(avatar(s, "XS", AvatarSize::Xs, None, false))
                    .child(avatar(s, "SM", AvatarSize::Sm, Some(Presence::Online), false))
                    .child(avatar(s, "MD", AvatarSize::Md, Some(Presence::Away), false))
                    .child(avatar(s, "LG", AvatarSize::Lg, Some(Presence::Busy), true))
                    .child(avatar(s, "XL", AvatarSize::Xl, Some(Presence::Offline), false)),
            ),
        "AvatarStack" => row()
            .items_center()
            .gap(14.0)
            .flex_wrap()
            .child(avatar_stack(s, &["MP", "SK", "JL"], 3))
            .child(avatar_stack(s, &["AK", "SA"], 0)),
        "RoomRow" => col()
            .w_full()
            .gap(2.0)
            .child(
                room_row(
                    s,
                    RoomRow::new("design")
                        .glyph(icons::HASH)
                        .unread(4)
                        .active(true),
                ),
            )
            .child(room_row(s, RoomRow::new("general").glyph(icons::HASH)))
            .child(
                room_row(
                    s,
                    RoomRow::new("Mina Park")
                        .glyph(icons::MESSAGE_SQUARE)
                        .muted(true),
                ),
            ),
        "NavItem" => col()
            .w_full()
            .gap(2.0)
            .child(nav_item(s, icons::MESSAGE_SQUARE, "Chats", true))
            .child(nav_item(s, icons::FOLDER, "Projects", false))
            .child(nav_item(s, icons::FILE_TEXT, "Docs", false))
            .child(nav_item(s, icons::SETTINGS, "Settings", false)),
        "RailItem" => row()
            .items_center()
            .gap(6.0)
            .flex_wrap()
            .child(rail_item(s, icons::MESSAGE_SQUARE, "Chats", true))
            .child(rail_item(s, icons::FOLDER, "Projects", false))
            .child(rail_item(s, icons::FILE_TEXT, "Docs", false))
            .child(rail_item(s, icons::SETTINGS, "Settings", false)),
        "UserRow" => col()
            .w_full()
            .gap(4.0)
            .child(user_row(s, "AK", "Alex Kim", "Online", Presence::Online))
            .child(user_row(s, "MP", "Mina Park", "Away", Presence::Away)),
        "SearchField" => col()
            .w_full()
            .gap(8.0)
            .child(search_field(s, "Search", Some("⌘K")))
            .child(search_field(s, "Search messages", None)),
        "LabelChip" => {
            let mut c = row().flex_wrap().gap(6.0);
            for tone in Tone::ALL {
                c = c.child(label_chip(s, tone.id(), tone, false));
            }
            c.child(label_chip(s, "design", Tone::Accent, true))
                .child(label_chip(s, "v2.1", Tone::Success, true))
        }
        "PriorityBadge" => row()
            .flex_wrap()
            .gap(6.0)
            .child(priority_badge(s, Priority::Low))
            .child(priority_badge(s, Priority::Medium))
            .child(priority_badge(s, Priority::High))
            .child(priority_badge(s, Priority::Urgent)),
        "MessageBubble" => {
            let other = MessageBubble::new(
                "Mina Park",
                "MP",
                "09:24",
                "Can we keep the kit components variant-driven so every screen composes the same primitives?",
            )
            .pinned(true)
            .edited(true)
            .reply(
                "Sofia Kim",
                "Sketch borders on bubbles, cards and blockquotes only — panels stay clean.",
            )
            .reaction("👍", 4, false)
            .reaction("🌿", 2, true)
            .thread(ThreadRef::new(3).last_at("09:28").unread(true))
            .build(s);
            let own = MessageBubble::new(
                "Alex Kim",
                "AK",
                "09:31",
                "Yes — buttons, fields, cards and bubbles all take the shared Style and Notebook variants now.",
            )
            .own(true)
            .edited(true)
            .reaction("✅", 2, true)
            .build(s);
            col()
                .w_full()
                .gap(10.0)
                .child(other)
                .child(own)
                .child(
                    MessageBubble::new("Alex Kim", "AK", "09:32", "Sending the checklist next.")
                        .own(true)
                        .pending()
                        .build(s),
                )
                .child(
                    MessageBubble::new("Alex Kim", "AK", "09:33", "This one did not send.")
                        .own(true)
                        .failed()
                        .build(s),
                )
                .child(
                    MessageBubble::new("Alex Kim", "AK", "09:34", "Deleted")
                        .deleted()
                        .build(s),
                )
        }
        "Composer" => Composer::new(
            text_input(&st.composer, s.ui(13.5, 400.0))
                .key("gp-composer-input")
                .label("Message")
                .placeholder("Message #design".to_string(), s.text_tertiary)
                .color(s.text_primary)
                .padding(4.0),
            button(s, "Send", ButtonVariant::Primary).key("gp-composer-send"),
        )
        .hint("Enter to send  ·  Shift+Enter new line  ·  or click Send")
        .tool(IconButton::new(icons::PLUS, "Add attachment").size(28.0).build(s))
        .tool(IconButton::new(icons::SMILE, "Emoji").size(28.0).build(s))
        .tool(IconButton::new(icons::PAPERCLIP, "Attach file").size(28.0).build(s))
        .counter("0 / 2000")
        .build(s),
        "ChatHeader" => chat_header(
            s,
            icons::HASH,
            "design",
            Some("Design system, critique, and interface craft"),
            None,
            vec![
                IconButton::new(icons::SEARCH, "Search messages")
                    .size(32.0)
                    .build(s),
                IconButton::new(icons::PANEL_RIGHT, "Channel details")
                    .size(32.0)
                    .active(true)
                    .build(s),
            ],
        ),
        "DayDivider" => day_divider(s, "Today"),
        "TypingIndicator" => typing_indicator(s, "Mina is typing…"),
        "PageHeader" => page_header(
            s,
            "Projects",
            Some("Board, list and timeline views for the Design team"),
            vec![button(s, "New project", ButtonVariant::Primary)],
        ),
        _ => return None,
    };
    Some(body)
}
