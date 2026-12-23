//! 02 · tabs, menus & notices section.

use chat_ui::icons;
use chat_ui::kit::*;
use rune::{El, col};

use super::support::{GalleryState, cell, section};

pub(super) fn build(_state: &GalleryState) -> El {
    let s = _state.style;
    let compact = s.is_compact();

    // ---------------- 02 tabs / menus / notices ----------------
    let notices_section = section(&s, "g-sec-notices", "02 · TABS, MENUS & NOTICES", "Navigation controls and feedback", vec![
        cell(&s, "g-cell-tabs", Some(340.0), col().gap(8.0)
            .child(tabs_sized(&s, &[
                Tab::new("Overview", true).count("24"),
                Tab::new("Members", false).count("8"),
                Tab::new("Pins", false).count("3"),
            ], TabsSize::Md))
            .child(tabs_sized(&s, &[
                Tab::new("Overview", true).count("24"),
                Tab::new("Members", false).count("8"),
            ], TabsSize::Sm))),
        cell(&s, "g-cell-segmented", Some(320.0), col().gap(8.0)
            .child(segmented_track(&s, vec![
                segment_item_sized(&s, "All", true, SegmentedSize::Md),
                segment_item_sized(&s, "Unread", false, SegmentedSize::Md),
                segment_item_sized(&s, "Mentions", false, SegmentedSize::Md),
            ]))
            .child(segmented_track(&s, vec![
                segment_item_sized(&s, "All", true, SegmentedSize::Sm),
                segment_item_sized(&s, "Unread", false, SegmentedSize::Sm),
                segment_item_sized(&s, "Mentions", false, SegmentedSize::Sm),
            ]))),
        cell(&s, "g-cell-menu", Some(250.0), dropdown(&s, 250.0, &[
            MenuItem::new("Mark as read").icon(icons::CHECK).shortcut("⇧E"),
            MenuItem::new("Mute room").icon(icons::BELL),
            MenuItem::new("Pin to top").icon(icons::PIN),
            MenuItem::new("Copy room link").icon(icons::FILE_TEXT).shortcut("⌘C"),
            MenuItem::new("Leave room").icon(icons::X).tone(Tone::Danger),
        ], Some(0))),
        cell(&s, "g-cell-toasts", Some(if compact { 0.0 } else { 340.0 }), col().w_full().gap(8.0)
            .child(toast(&s, Tone::Success, "Link copied", Some("Anyone in Design team can open it."), true))
            .child(toast(&s, Tone::Warning, "Connection is reconnecting", Some("New messages will sync when you are back."), false))
            .child(toast(&s, Tone::Danger, "Upload failed", Some("Check your connection and try again."), true))),
        cell(&s, "g-cell-callouts", Some(if compact { 0.0 } else { 340.0 }), col().w_full().gap(8.0)
            .child(callout(&s, Tone::Accent, Some("Pinned note"), "Design review moved to Thursday at 10:00."))
            .child(callout(&s, Tone::Warning, Some("Sketch briefing"), "Keep panel surfaces clean; the dotted paper lives on the screen background."))
            .child(callout(&s, Tone::Danger, Some("Could not sign in"), "Check your email and password, then try again."))),
    ]);

    notices_section
}
