use super::*;

pub(crate) fn priority_label(priority: i32) -> &'static str {
    match TaskPriority::try_from(priority).unwrap_or(TaskPriority::None) {
        TaskPriority::Low => "Low",
        TaskPriority::Medium => "Medium",
        TaskPriority::High => "High",
        TaskPriority::Urgent => "Urgent",
        TaskPriority::None => "None",
    }
}

pub(crate) fn due_color(t: &ChatTokens, state: DueState) -> rune::Color {
    match state {
        DueState::Overdue => t.danger,
        DueState::Today => t.warning,
        DueState::Soon => t.accent_text,
        _ => t.text_secondary,
    }
}

pub(crate) fn kit_style(t: &ChatTokens, compact: bool) -> Style {
    Style::from_tokens(t).compact(compact)
}

pub(crate) fn priority_kit(priority: i32) -> Option<Priority> {
    match TaskPriority::try_from(priority).unwrap_or(TaskPriority::None) {
        TaskPriority::Low => Some(Priority::Low),
        TaskPriority::Medium => Some(Priority::Medium),
        TaskPriority::High => Some(Priority::High),
        TaskPriority::Urgent => Some(Priority::Urgent),
        TaskPriority::None => None,
    }
}

pub(crate) fn label_tone(tone: i32) -> Tone {
    match LabelTone::try_from(tone).unwrap_or(LabelTone::Unspecified) {
        LabelTone::Neutral => Tone::Neutral,
        LabelTone::Accent => Tone::Accent,
        LabelTone::Success => Tone::Success,
        LabelTone::Warning => Tone::Warning,
        LabelTone::Danger => Tone::Danger,
        LabelTone::Unspecified => Tone::Neutral,
    }
}

pub(crate) fn due_tone(state: DueState, done: bool) -> Tone {
    if done {
        Tone::Neutral
    } else {
        match state {
            DueState::Overdue => Tone::Danger,
            DueState::Today | DueState::Soon => Tone::Warning,
            _ => Tone::Neutral,
        }
    }
}

pub(crate) fn priority_badge_el(s: &Style, priority: i32) -> El {
    match priority_kit(priority) {
        Some(p) => priority_badge(s, p),
        None => badge(s, "None", Tone::Neutral),
    }
}

pub(crate) fn due_badge(s: &Style, due_date: &str, today: &str, done: bool) -> El {
    let state = due_state(due_date, today);
    let label = format_due_label(due_date, today);
    if done {
        badge(s, label, Tone::Neutral)
    } else {
        badge(s, label, due_tone(state, false))
    }
}

pub(crate) fn initials_of(name: &str) -> String {
    name.split_whitespace()
        .filter_map(|w| w.chars().next())
        .take(2)
        .collect::<String>()
        .to_uppercase()
}

pub(crate) fn kit_button(
    s: &Style,
    label: impl Into<String>,
    variant: ButtonVariant,
    size: ButtonSize,
) -> El {
    Button::new(label).variant(variant).size(size).build(s)
}
