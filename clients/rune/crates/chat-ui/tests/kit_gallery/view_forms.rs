//! 03 · forms, cards & empties section.

use chat_ui::icons;
use chat_ui::kit::*;
use rune::{El, col, text};

use super::support::{GalleryState, cell, input_control, section};

pub(super) fn build(state: &GalleryState) -> El {
    let s = state.style;
    let t = s.tokens();
    let compact = s.is_compact();

    // ---------------- 03 forms / cards / empties ----------------
    let forms_section = section(&s, "g-sec-forms", "03 · FORMS & SURFACES", "Fields, cards, attachments & empties", vec![
        cell(&s, "g-cell-field-default", Some(340.0), field(&s, "Display name",
            input_control(state, &state.name, "g-field-name", "Display name", "Mina Park"),
            Some("Shown to members of your workspace."), false)),
        cell(&s, "g-cell-field-sizes", Some(340.0), col().w_full().gap(10.0)
            .child(Field::new(input_control(
                state, &state.name, "g-field-size-sm", "Small field", "Mina Park"))
                .label("Small field").size(FieldSize::Sm).build(&s))
            .child(Field::new(input_control(
                state, &state.name, "g-field-size-md", "Medium field", "Mina Park"))
                .label("Medium field").size(FieldSize::Md).build(&s))
            .child(Field::new(input_control(
                state, &state.name, "g-field-size-lg", "Large field", "Mina Park"))
                .label("Large field").size(FieldSize::Lg).build(&s))),
        cell(&s, "g-cell-field-focus", Some(340.0), Field::new(
            input_control(state, &state.focus, "g-field-topic", "Channel topic", "Topic"))
            .label("Channel topic").state(FieldState::Focused)
            .hint("Focused fields use accent-border plus a soft focus ring.").build(&s)),
        cell(&s, "g-cell-field-error", Some(340.0), Field::new(
            input_control(state, &state.error, "g-field-slug", "Workspace slug", "design-team"))
            .label("Workspace slug").error("Use lowercase letters, numbers and dashes only.").build(&s)),
        cell(&s, "g-cell-field-disabled", Some(340.0), Field::new(
            input_control(state, &state.disabled, "g-field-disabled", "Workspace policy", "Locked"))
            .label("Workspace policy").state(FieldState::Disabled).hint("Managed by your organization.").build(&s)),
        cell(&s, "g-cell-card-elevated", Some(if compact { 0.0 } else { 310.0 }), Card::new()
            .variant(CardVariant::Elevated)
            .child(card_header(&s, "Release checklist", Some("2 of 4 steps done"), None))
            .child(text("Tokens mapped to variables · Base kit specimens pass review".to_string())
                .font(s.ui(12.5, 400.0)).color(s.text_secondary).wrap())
            .build(&s)),
        cell(&s, "g-cell-card-outlined", Some(if compact { 0.0 } else { 310.0 }), Card::new()
            .variant(CardVariant::Outlined)
            .child(card_header(&s, "Design handoff", Some("Shared in #design"), Some(badge(&s, "v0.9", Tone::Accent))))
            .child(attachment_card(&s, "badge-motion-study.png", "PNG · 1.2 MB", AttachmentStatus::Ready))
            .build(&s)),
        cell(&s, "g-cell-card-inset", Some(if compact { 0.0 } else { 310.0 }), Card::new()
            .variant(CardVariant::Inset)
            .child(card_header(&s, "Notebook paper rules", Some("Sketch treatment stays intentional"), None))
            .child(text("Dotted surface on screen roots only · standard token radii · solid hairlines · dashed only for deleted tombstones.".to_string())
                .font(s.ui(12.5, 400.0)).color(t.text_secondary).wrap())
            .build(&s)),
        cell(&s, "g-cell-attachments", Some(if compact { 0.0 } else { 310.0 }), col().w_full().gap(8.0)
            .child(attachment_card(&s, "release-notes.pdf", "PDF · 480 KB", AttachmentStatus::Ready))
            .child(attachment_card(&s, "sketch-scan.jpg", "JPG · 2.4 MB", AttachmentStatus::Pending))
            .child(attachment_card(&s, "offline-export.zip", "ZIP · 0 KB", AttachmentStatus::Failed))),
        cell(&s, "g-cell-empty-lg", Some(if compact { 0.0 } else { 330.0 }), empty_state(
            &s, Some(icons::MESSAGE_SQUARE), "Pick a room", Some("Choose a conversation from the room list to start reading."),
            Some(button(&s, "Browse rooms", ButtonVariant::Primary)), EmptySize::Md)),
        cell(&s, "g-cell-empty-sm", Some(if compact { 0.0 } else { 330.0 }), empty_state(
            &s, Some(icons::SEARCH), "No results", Some("Try another keyword or filter."), None, EmptySize::Sm)),
    ]);

    forms_section
}
