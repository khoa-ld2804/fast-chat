//! Shared imports for section builders.

use chat_ui::icons;
use chat_ui::kit::*;
use rune::{El, col, row};

pub(super) use super::support::{GalleryState, cell, section};

pub(super) fn build(state: &GalleryState) -> El {
    let s = state.style;
    let t = s.tokens();
    let compact = s.is_compact();

    // ---------------- 01 controls ----------------
    let mut badge_col = col().gap(6.0);
    for tone in Tone::ALL {
        badge_col = badge_col.child(
            row()
                .gap(6.0)
                .items_center()
                .flex_wrap()
                .child(badge(&s, tone.id().to_string(), tone))
                .child(status_badge(&s, tone.id().to_string(), tone, true)),
        );
    }
    let controls_section = section(
        &s,
        "g-sec-controls",
        "01 · CONTROLS",
        "Buttons, switches & status",
        vec![
            cell(
                &s,
                "g-cell-btn-primary",
                None,
                button(&s, "Create room", ButtonVariant::Primary),
            ),
            cell(
                &s,
                "g-cell-btn-secondary",
                None,
                button(&s, "Cancel", ButtonVariant::Secondary),
            ),
            cell(
                &s,
                "g-cell-btn-subtle",
                None,
                button(&s, "Mark read", ButtonVariant::Subtle),
            ),
            cell(
                &s,
                "g-cell-btn-ghost",
                None,
                button(&s, "Back", ButtonVariant::Ghost),
            ),
            cell(
                &s,
                "g-cell-btn-danger",
                None,
                button(&s, "Leave room", ButtonVariant::Danger),
            ),
            cell(
                &s,
                "g-cell-btn-sm",
                None,
                Button::new("Small").size(ButtonSize::Sm).build(&s),
            ),
            cell(
                &s,
                "g-cell-btn-md",
                None,
                Button::new("Medium")
                    .size(ButtonSize::Md)
                    .leading(icons::PLUS)
                    .build(&s),
            ),
            cell(
                &s,
                "g-cell-btn-lg",
                None,
                Button::new("Large").size(ButtonSize::Lg).build(&s),
            ),
            cell(
                &s,
                "g-cell-btn-loading",
                None,
                Button::new("Saving").loading(true).build(&s),
            ),
            cell(
                &s,
                "g-cell-btn-disabled",
                None,
                Button::new("Disabled").disabled(true).build(&s),
            ),
            cell(
                &s,
                "g-cell-iconbuttons",
                None,
                row()
                    .items_center()
                    .gap(6.0)
                    .child(IconButton::new(icons::SEARCH, "Search").build(&s))
                    .child(
                        IconButton::new(icons::SETTINGS, "Settings")
                            .variant(IconButtonVariant::Subtle)
                            .build(&s),
                    )
                    .child(
                        IconButton::new(icons::X, "Remove")
                            .variant(IconButtonVariant::Danger)
                            .build(&s),
                    )
                    .child(
                        IconButton::new(icons::PANEL_RIGHT, "Channel details")
                            .active(true)
                            .build(&s),
                    )
                    .child(
                        IconButton::new(icons::PLUS, "Small add")
                            .size(IconButtonSize::Sm)
                            .build(&s),
                    )
                    .child(
                        IconButton::new(icons::BELL, "Notifications")
                            .size(IconButtonSize::Md)
                            .build(&s),
                    )
                    .child(
                        IconButton::new(icons::SETTINGS, "Custom size")
                            .size(28.0)
                            .build(&s),
                    ),
            ),
            cell(
                &s,
                "g-cell-switch",
                None,
                col()
                    .gap(8.0)
                    .child(
                        row()
                            .items_center()
                            .gap(8.0)
                            .child(meta_text(&s, "xs"))
                            .child(switch_sized(&s, true, SwitchSize::Xs))
                            .child(switch_sized(&s, false, SwitchSize::Xs)),
                    )
                    .child(
                        row()
                            .items_center()
                            .gap(8.0)
                            .child(meta_text(&s, "sm"))
                            .child(switch_sized(&s, true, SwitchSize::Sm))
                            .child(switch_sized(&s, false, SwitchSize::Sm)),
                    )
                    .child(
                        row()
                            .items_center()
                            .gap(8.0)
                            .child(meta_text(&s, "md"))
                            .child(switch_sized(&s, true, SwitchSize::Md))
                            .child(switch_sized(&s, false, SwitchSize::Md)),
                    ),
            ),
            cell(
                &s,
                "g-cell-switch-row",
                Some(290.0),
                switch_row(
                    &s,
                    "Reduce motion",
                    Some("Prefer gentle static transitions"),
                    true,
                ),
            ),
            cell(
                &s,
                "g-cell-checkbox",
                None,
                row()
                    .items_center()
                    .gap(12.0)
                    .child(checkbox_state(&s, CheckboxState::Checked))
                    .child(checkbox_state(&s, CheckboxState::Unchecked))
                    .child(checkbox_state(&s, CheckboxState::Indeterminate)),
            ),
            cell(
                &s,
                "g-cell-kbd",
                None,
                col()
                    .gap(6.0)
                    .child(
                        row()
                            .items_center()
                            .gap(6.0)
                            .child(kbd_sized(&s, "⌘K", KbdSize::Sm))
                            .child(kbd_sized(&s, "⇧E", KbdSize::Sm))
                            .child(kbd_sized(&s, "Esc", KbdSize::Sm)),
                    )
                    .child(
                        row()
                            .items_center()
                            .gap(6.0)
                            .child(kbd_sized(&s, "⌘K", KbdSize::Md))
                            .child(kbd_sized(&s, "⇧E", KbdSize::Md))
                            .child(kbd_sized(&s, "Esc", KbdSize::Md)),
                    ),
            ),
            cell(
                &s,
                "g-cell-badges",
                Some(if compact { 0.0 } else { 300.0 }),
                badge_col,
            ),
            cell(
                &s,
                "g-cell-counts",
                None,
                row()
                    .items_center()
                    .gap(8.0)
                    .child(count_badge(&s, 3, false))
                    .child(count_badge(&s, 12, false))
                    .child(count_badge(&s, 99, true)),
            ),
            cell(
                &s,
                "g-cell-spinner",
                Some(220.0),
                row()
                    .items_center()
                    .gap(14.0)
                    .child(spinner(&s, SpinnerSize::Xs, t.accent))
                    .child(spinner(&s, SpinnerSize::Sm, t.text_secondary))
                    .child(spinner(&s, SpinnerSize::Md, t.accent))
                    .child(spinner(&s, SpinnerSize::Lg, t.text_secondary))
                    .child(meta_text(&s, "xs · sm · md · lg")),
            ),
            cell(
                &s,
                "g-cell-progress",
                Some(220.0),
                col()
                    .w_full()
                    .gap(8.0)
                    .child(progress_bar_sized(
                        &s,
                        220.0,
                        0.35,
                        Tone::Danger,
                        ProgressBarSize::Xs,
                    ))
                    .child(progress_bar_sized(
                        &s,
                        220.0,
                        0.5,
                        Tone::Warning,
                        ProgressBarSize::Sm,
                    ))
                    .child(progress_bar_sized(
                        &s,
                        220.0,
                        0.65,
                        Tone::Accent,
                        ProgressBarSize::Md,
                    ))
                    .child(progress_bar_sized(
                        &s,
                        220.0,
                        0.9,
                        Tone::Success,
                        ProgressBarSize::Lg,
                    )),
            ),
            cell(
                &s,
                "g-cell-skeleton",
                Some(260.0),
                col()
                    .w_full()
                    .gap(10.0)
                    .child(skeleton_row(&s))
                    .child(
                        row()
                            .items_center()
                            .gap(10.0)
                            .child(skeleton_circle(&s, 28.0))
                            .child(skeleton(&s, 140.0, 28.0)),
                    )
                    .child(skeleton(&s, 180.0, 10.0)),
            ),
        ],
    );
    controls_section
}
