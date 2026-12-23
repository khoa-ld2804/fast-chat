//! 05 · chat section.

use chat_ui::icons;
use chat_ui::kit::*;
use rune::{El, col, text_input};

use super::support::{GalleryState, cell, section};

pub(super) fn build(state: &GalleryState) -> El {
    let s = state.style;
    let compact = s.is_compact();

    // ---------------- 05 chat ----------------
    let bubble_other = MessageBubble::new("Mina Park", "MP", "09:24", "Can we keep the kit components variant-driven so every screen composes the same primitives?")
        .pinned(true)
        .edited(true)
        .reply("Sofia Kim", "Sketch borders on bubbles, cards and blockquotes only — panels stay clean.")
        .reaction("👍", 4, false)
        .reaction("🌿", 2, true)
        .thread(ThreadRef::new(3).last_at("09:28").unread(true))
        .build(&s);
    let bubble_own = MessageBubble::new("Alex Kim", "AK", "09:31", "Yes — buttons, fields, cards and bubbles all take the shared Style and Notebook variants now.")
        .own(true)
        .edited(true)
        .reaction("✅", 2, true)
        .build(&s);
    let bubble_states = col()
        .w_full()
        .gap(10.0)
        .child(
            MessageBubble::new("Alex Kim", "AK", "09:32", "Sending the checklist next.")
                .own(true)
                .pending()
                .build(&s),
        )
        .child(
            MessageBubble::new("Alex Kim", "AK", "09:33", "This one did not send.")
                .own(true)
                .failed()
                .build(&s),
        )
        .child(
            MessageBubble::new("Alex Kim", "AK", "09:34", "Deleted")
                .deleted()
                .build(&s),
        )
        .child(
            MessageBubble::new(
                "Sofia Kim",
                "SK",
                "09:35",
                "Follow-up without an avatar header.",
            )
            .compact(true)
            .build(&s),
        );
    let composer = Composer::new(
        text_input(&state.composer, s.ui(13.5, 400.0))
            .key("g-composer-input")
            .label("Message")
            .placeholder("Message #design".to_string(), s.text_tertiary)
            .color(s.text_primary)
            .padding(4.0),
        button(&s, "Send", ButtonVariant::Primary).key("g-composer-send"),
    )
    .hint("Enter to send  ·  Shift+Enter new line  ·  or click Send")
    .tool(
        IconButton::new(icons::PLUS, "Add attachment")
            .size(28.0)
            .build(&s),
    )
    .tool(IconButton::new(icons::SMILE, "Emoji").size(28.0).build(&s))
    .tool(
        IconButton::new(icons::PAPERCLIP, "Attach file")
            .size(28.0)
            .build(&s),
    )
    .counter("0 / 2000")
    .build(&s);
    let chat_section = section(
        &s,
        "g-sec-chat",
        "05 · CHAT",
        "Transcript, bubbles & composer",
        vec![
            cell(
                &s,
                "g-cell-chat-header",
                Some(if compact { 0.0 } else { 720.0 }),
                chat_header(
                    &s,
                    icons::HASH,
                    "design",
                    Some("Design system, critique, and interface craft"),
                    None,
                    vec![
                        IconButton::new(icons::SEARCH, "Search messages")
                            .size(32.0)
                            .build(&s),
                        IconButton::new(icons::PANEL_RIGHT, "Channel details")
                            .size(32.0)
                            .active(true)
                            .build(&s),
                    ],
                ),
            ),
            cell(
                &s,
                "g-cell-bubble-other",
                Some(if compact { 0.0 } else { 470.0 }),
                bubble_other,
            ),
            cell(
                &s,
                "g-cell-bubble-own",
                Some(if compact { 0.0 } else { 470.0 }),
                bubble_own,
            ),
            cell(
                &s,
                "g-cell-bubble-states",
                Some(if compact { 0.0 } else { 470.0 }),
                bubble_states,
            ),
            cell(
                &s,
                "g-cell-typing",
                None,
                typing_indicator(&s, "Mina is typing…"),
            ),
            cell(
                &s,
                "g-cell-composer",
                Some(if compact { 0.0 } else { 640.0 }),
                composer,
            ),
            cell(
                &s,
                "g-cell-day",
                Some(if compact { 0.0 } else { 470.0 }),
                day_divider(&s, "Today"),
            ),
        ],
    );

    chat_section
}
