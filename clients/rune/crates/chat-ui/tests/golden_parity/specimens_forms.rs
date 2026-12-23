//! Golden specimens: surfaces, feedback, fields, and cards.

use chat_ui::icons;
use chat_ui::kit::*;
use chat_ui::theme::scale;
use rune::{El, col, el, row, text};

use super::state::{GoldenState, input_control};

pub(super) fn body(id: &str, st: &GoldenState) -> Option<El> {
    let s = &st.style;
    let t = s.tokens();
    let body = match id {
        "Card" => col()
            .w_full()
            .gap(10.0)
            .child(
                Card::new()
                    .variant(CardVariant::Elevated)
                    .child(card_header(s, "Release checklist", Some("2 of 4 steps done"), None))
                    .child(
                        text("Tokens mapped to variables · Base kit specimens pass review".to_string())
                            .font(s.ui(12.5, 400.0))
                            .color(t.text_secondary)
                            .wrap(),
                    )
                    .build(s),
            )
            .child(
                Card::new()
                    .variant(CardVariant::Outlined)
                    .child(card_header(
                        s,
                        "Design handoff",
                        Some("Shared in #design"),
                        Some(badge(s, "v0.9", Tone::Accent)),
                    ))
                    .child(attachment_card(
                        s,
                        "badge-motion-study.png",
                        "PNG · 1.2 MB",
                        AttachmentStatus::Ready,
                    ))
                    .build(s),
            )
            .child(
                Card::new()
                    .variant(CardVariant::Inset)
                    .padding(CardPadding::Sm)
                    .child(card_header(
                        s,
                        "Notebook paper rules",
                        Some("Sketch treatment stays intentional"),
                        None,
                    ))
                    .child(
                        text("Dotted surface on screen roots only · hand-cut radii · dashed bubbles, cards and blockquotes.".to_string())
                            .font(s.ui(12.5, 400.0))
                            .color(t.text_secondary)
                            .wrap(),
                    )
                    .build(s),
            ),
        "CardHeader" => col()
            .w_full()
            .gap(12.0)
            .child(card_header(s, "Release checklist", Some("2 of 4 steps done"), None))
            .child(card_header(
                s,
                "Design handoff",
                Some("Shared in #design"),
                Some(badge(s, "v0.9", Tone::Accent)),
            )),
        "Divider" => col()
            .w_full()
            .gap(12.0)
            .child(divider(s))
            .child(divider_label(s, "New messages"))
            .child(
                row()
                    .items_center()
                    .gap(10.0)
                    .h(32.0)
                    .child(text("Messages".to_string()).font(s.ui(12.0, 500.0)).color(t.text_secondary))
                    .child(divider_vertical(s, 28.0))
                    .child(text("Files".to_string()).font(s.ui(12.0, 500.0)).color(t.text_secondary)),
            ),
        "EmptyState" => col()
            .w_full()
            .gap(10.0)
            .child(
                el().w_full()
                    .fill(t.surface_1)
                    .radius(scale::RADIUS_LG)
                    .border(1.0, t.border_subtle)
                    .child(empty_state(
                        s,
                        Some(icons::SPARKLES),
                        "No projects yet",
                        Some("Create a project to organize tasks, docs and milestones."),
                        Some(button(s, "New project", ButtonVariant::Primary)),
                        EmptySize::Md,
                    )),
            )
            .child(
                el().w_full()
                    .fill(t.surface_1)
                    .radius(scale::RADIUS_LG)
                    .border(1.0, t.border_subtle)
                    .child(empty_state(
                        s,
                        Some(icons::SEARCH),
                        "No results",
                        Some("Try a different search term."),
                        None,
                        EmptySize::Sm,
                    )),
            ),
        "Callout" => col()
            .w_full()
            .gap(8.0)
            .child(callout(
                s,
                Tone::Neutral,
                None,
                "Neutral callout without a title uses the dashed sketch border.",
            ))
            .child(callout(
                s,
                Tone::Accent,
                Some("Pinned note"),
                "Design review moved to Thursday at 10:00.",
            ))
            .child(callout(
                s,
                Tone::Warning,
                Some("Sketch briefing"),
                "Keep panel surfaces clean; the dotted paper lives on the screen background.",
            ))
            .child(callout(
                s,
                Tone::Danger,
                Some("Could not sign in"),
                "Check your email and password, then try again.",
            ))
            .child(callout(
                s,
                Tone::Success,
                Some("Link copied"),
                "Anyone in Design team can open it.",
            )),
        "Toast" => col()
            .w_full()
            .gap(8.0)
            .child(toast(
                s,
                Tone::Success,
                "Link copied",
                Some("Anyone in Design team can open it."),
                true,
            ))
            .child(toast(
                s,
                Tone::Warning,
                "Connection is reconnecting",
                Some("New messages will sync when you are back."),
                false,
            ))
            .child(toast(
                s,
                Tone::Danger,
                "Upload failed",
                Some("Check your connection and try again."),
                true,
            )),
        "Field" => col()
            .w_full()
            .gap(10.0)
            .child(field(
                s,
                "Display name",
                input_control(st, &st.name, "gp-field-name", "Display name", "Mina Park"),
                Some("Shown to members of your workspace."),
                false,
            ))
            .child(
                Field::new(input_control(
                    st,
                    &st.focus,
                    "gp-field-topic",
                    "Channel topic",
                    "Topic",
                ))
                .label("Channel topic")
                .state(FieldState::Focused)
                .hint("Focused fields use accent-border plus a soft focus ring.")
                .build(s),
            )
            .child(
                Field::new(input_control(
                    st,
                    &st.error,
                    "gp-field-slug",
                    "Workspace slug",
                    "design-team",
                ))
                .label("Workspace slug")
                .error("Use lowercase letters, numbers and dashes only.")
                .build(s),
            )
            .child(
                Field::new(input_control(
                    st,
                    &st.disabled,
                    "gp-field-disabled",
                    "Workspace policy",
                    "Locked",
                ))
                .label("Workspace policy")
                .state(FieldState::Disabled)
                .hint("Managed by your organization.")
                .build(s),
            ),
        _ => return None,
    };
    Some(body)
}
