//! Projects board/list task cards.
//!
//! Mirrors `clients/web/src/components/projects/TaskBoard.tsx` + `TaskList.tsx`
//! card chrome: task key, priority, title, labels, due/meta footer and
//! assignee stack, with selected/dragging/completed states.

use rune::{Color, El, Icon, col, el, icon, row, text};

use super::data::{Priority, avatar_stack, label_chip, meta_text, priority_badge};
use super::style::{BorderKind, Radius, Style, Tone};
use crate::icons;

static CALENDAR: Icon = Icon {
    name: "kit-calendar",
    view: 24.0,
    body: r#"<rect fill="none" stroke="currentColor" stroke-width="2" x="3" y="5" width="18" height="16" rx="2"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M3 10h18M8 3v4M16 3v4"/>"#,
};

static CHECK_SQUARE: Icon = Icon {
    name: "kit-check-square",
    view: 24.0,
    body: r#"<rect fill="none" stroke="currentColor" stroke-width="2" x="3" y="3" width="18" height="18" rx="3"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="m8 12 2.5 2.5L16 9"/>"#,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum TaskCardVariant {
    Default,
    Selected,
    Dragging,
    Completed,
}

impl TaskCardVariant {
    pub const ALL: [TaskCardVariant; 4] = [
        TaskCardVariant::Default,
        TaskCardVariant::Selected,
        TaskCardVariant::Dragging,
        TaskCardVariant::Completed,
    ];

    pub const fn id(self) -> &'static str {
        match self {
            TaskCardVariant::Default => "default",
            TaskCardVariant::Selected => "selected",
            TaskCardVariant::Dragging => "dragging",
            TaskCardVariant::Completed => "completed",
        }
    }
}

/// Board/list task card builder.
#[derive(Debug, Clone)]
pub struct TaskCard {
    task_key: String,
    title: String,
    priority: Option<Priority>,
    labels: Vec<(String, Tone)>,
    assignees: Vec<String>,
    assignee_extra: u32,
    due: Option<String>,
    overdue: bool,
    meta: Option<String>,
    variant: TaskCardVariant,
}

impl TaskCard {
    pub fn new(task_key: impl Into<String>, title: impl Into<String>) -> Self {
        Self {
            task_key: task_key.into(),
            title: title.into(),
            priority: None,
            labels: Vec::new(),
            assignees: Vec::new(),
            assignee_extra: 0,
            due: None,
            overdue: false,
            meta: None,
            variant: TaskCardVariant::Default,
        }
    }

    pub fn variant(mut self, variant: TaskCardVariant) -> Self {
        self.variant = variant;
        self
    }

    pub fn priority(mut self, priority: Priority) -> Self {
        self.priority = Some(priority);
        self
    }

    pub fn label(mut self, label: impl Into<String>, tone: Tone) -> Self {
        self.labels.push((label.into(), tone));
        self
    }

    pub fn assignee(mut self, initials: impl Into<String>) -> Self {
        self.assignees.push(initials.into());
        self
    }

    pub fn assignees(mut self, initials: &[&str], extra: u32) -> Self {
        self.assignees = initials.iter().map(|s| (*s).to_string()).collect();
        self.assignee_extra = extra;
        self
    }

    /// Due date label, e.g. "Fri" or "Sep 24".
    pub fn due(mut self, label: impl Into<String>) -> Self {
        self.due = Some(label.into());
        self
    }

    /// Flag the due date as overdue (danger tone).
    pub fn overdue(mut self, overdue: bool) -> Self {
        self.overdue = overdue;
        self
    }

    /// Secondary metadata such as checklist counts ("2/5") or timestamps.
    pub fn meta(mut self, meta: impl Into<String>) -> Self {
        self.meta = Some(meta.into());
        self
    }

    pub fn build(self, s: &Style) -> El {
        let t = s.tokens();
        let selected = self.variant == TaskCardVariant::Selected;
        let dragging = self.variant == TaskCardVariant::Dragging;
        let done = self.variant == TaskCardVariant::Completed;

        // --- header: key + priority + drag cue -----------------------------
        let mut header = row().w_full().min_w(0.0).gap(6.0).items_center().child(
            text(self.task_key.clone())
                .font(s.mono(9.5, 550.0))
                .color(t.text_tertiary),
        );
        if let Some(priority) = self.priority {
            header = header.child(priority_badge(s, priority));
        }
        if dragging {
            header = header.child(
                text("Moving".to_string())
                    .font(s.mono(8.5, 600.0))
                    .color(t.accent_text),
            );
        }
        header = header.child(el().grow(1.0));
        if done {
            header = header.child(icon(icons::CHECK, 13.0).color(t.success));
        } else if selected {
            header = header.child(icon(icons::CHECK, 13.0).color(t.accent_text));
        }

        let title = text(self.title.clone())
            .font(s.ui(13.0, 560.0))
            .color(if done {
                t.text_secondary
            } else {
                t.text_primary
            })
            .wrap_anywhere();
        let mut card = col()
            .w_full()
            .min_w(0.0)
            .gap(7.0)
            .padding(if s.is_compact() { 9.0 } else { 10.0 })
            .child(header)
            .child(title);

        if !self.labels.is_empty() {
            let mut labels = row().w_full().flex_wrap().gap(4.0);
            for (label, tone) in &self.labels {
                labels = labels.child(label_chip(s, label.clone(), *tone, false));
            }
            card = card.child(labels);
        }

        // --- footer: due/meta + assignee stack -----------------------------
        let mut footer = row().w_full().min_w(0.0).gap(8.0).items_center();
        if let Some(due) = &self.due {
            let tone = if self.overdue {
                t.danger
            } else {
                t.text_tertiary
            };
            let due_pill = row()
                .h(20.0)
                .px(6.0)
                .gap(4.0)
                .items_center()
                .fill(if self.overdue {
                    t.danger_soft
                } else {
                    Color::TRANSPARENT
                })
                .child(icon(&CALENDAR, 11.0).color(tone))
                .child(text(due.clone()).font(s.mono(9.5, 500.0)).color(tone));
            footer = footer.child(s.radius(due_pill, Radius::Sm));
        }
        if let Some(meta) = &self.meta {
            footer = footer.child(
                row()
                    .gap(4.0)
                    .items_center()
                    .child(icon(&CHECK_SQUARE, 11.0).color(t.text_tertiary))
                    .child(meta_text(s, meta.clone())),
            );
        }
        footer = footer.child(el().grow(1.0));
        if self.assignees.is_empty() {
            let empty = el()
                .size(20.0, 20.0)
                .radius(10.0)
                .center()
                .border(1.0, t.border_strong)
                .child(
                    text("?".to_string())
                        .font(s.mono(9.0, 500.0))
                        .color(t.text_tertiary),
                );
            footer = footer.child(empty);
        } else {
            let refs: Vec<&str> = self.assignees.iter().map(String::as_str).collect();
            footer = footer.child(avatar_stack(s, &refs, self.assignee_extra));
        }
        card = card.child(footer);

        if done {
            card = card.opacity(0.78);
        }
        let fill = match self.variant {
            TaskCardVariant::Dragging => t.surface_2,
            TaskCardVariant::Completed => t.surface_1.mix(t.surface_0, 0.4),
            _ => t.surface_1,
        };
        let card = card.fill(fill);
        let card = s.radius(card, Radius::Md);
        let card = s.border(
            card,
            match self.variant {
                TaskCardVariant::Selected | TaskCardVariant::Dragging => BorderKind::Accent,
                TaskCardVariant::Default | TaskCardVariant::Completed => BorderKind::Subtle,
            },
        );
        if dragging {
            if s.is_handdrawn() {
                s.lift(card, 4.0)
            } else {
                card.shadow(
                    6.0,
                    16.0,
                    t.text_primary.alpha(if t.dark { 0.5 } else { 0.18 }),
                )
            }
        } else if selected {
            s.lift(card, 1.0)
        } else {
            card
        }
    }
}

/// Convenience constructor for a basic task card.
pub fn task_card(
    s: &Style,
    task_key: impl Into<String>,
    title: impl Into<String>,
    variant: TaskCardVariant,
) -> El {
    TaskCard::new(task_key, title).variant(variant).build(s)
}
