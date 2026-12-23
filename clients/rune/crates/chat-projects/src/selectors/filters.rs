use super::*;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AssigneeFilter {
    Any,
    Me,
    Unassigned,
    User(String),
}

impl Default for AssigneeFilter {
    fn default() -> Self {
        AssigneeFilter::Any
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum DueWindow {
    #[default]
    Any,
    Overdue,
    Today,
    Week,
    Month,
    None,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum StatusFilter {
    #[default]
    Open,
    Completed,
    All,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TaskFilter {
    pub query: String,
    pub assignee: AssigneeFilter,
    pub label_ids: Vec<String>,
    pub priorities: Vec<i32>,
    /// `None` = any section kind.
    pub section_kind: Option<SectionKind>,
    pub due: DueWindow,
    pub status: StatusFilter,
}

impl Default for TaskFilter {
    fn default() -> Self {
        Self {
            query: String::new(),
            assignee: AssigneeFilter::Any,
            label_ids: Vec::new(),
            priorities: Vec::new(),
            section_kind: None,
            due: DueWindow::Any,
            status: StatusFilter::Open,
        }
    }
}

impl TaskFilter {
    pub fn is_active(&self) -> bool {
        !self.query.trim().is_empty()
            || self.assignee != AssigneeFilter::Any
            || !self.label_ids.is_empty()
            || !self.priorities.is_empty()
            || self.section_kind.is_some()
            || self.due != DueWindow::Any
            || self.status != StatusFilter::Open
    }
}

#[derive(Debug, Clone, Copy)]
pub struct TaskFilterContext<'a> {
    pub sections: &'a [ProjectSection],
    pub labels: &'a [Label],
    pub viewer_id: Option<&'a str>,
    pub today: &'a str,
}

pub fn task_priority(value: i32) -> TaskPriority {
    TaskPriority::try_from(value).unwrap_or(TaskPriority::None)
}

pub fn task_sort(value: i32) -> TaskSort {
    TaskSort::try_from(value).unwrap_or(TaskSort::Board)
}

pub fn priority_order(priority: i32) -> u8 {
    match task_priority(priority) {
        TaskPriority::None => 0,
        TaskPriority::Low => 1,
        TaskPriority::Medium => 2,
        TaskPriority::High => 3,
        TaskPriority::Urgent => 4,
    }
}

pub fn is_task_done(task: &Task, sections: &[ProjectSection]) -> bool {
    sections
        .iter()
        .find(|s| s.id == task.section_id)
        .map(|s| section_kind(s) == SectionKind::Done)
        .unwrap_or(false)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DueState {
    None,
    Overdue,
    Today,
    Soon,
    Later,
}

pub fn due_state(due_date: &str, today: &str) -> DueState {
    if due_date.is_empty() {
        return DueState::None;
    }
    if due_date < today {
        return DueState::Overdue;
    }
    if due_date == today {
        return DueState::Today;
    }
    if due_date <= add_days_iso(today, 7).as_str() {
        return DueState::Soon;
    }
    DueState::Later
}

pub fn format_due_label(due_date: &str, today: &str) -> String {
    if due_date.is_empty() {
        return String::new();
    }
    match due_state(due_date, today) {
        DueState::None => String::new(),
        DueState::Today => "Today".into(),
        DueState::Overdue => {
            let Some((y, m, d)) = parse_iso_date(today) else {
                return due_date.to_string();
            };
            let Some((dy, dm, dd)) = parse_iso_date(due_date) else {
                return due_date.to_string();
            };
            let diff = days_from_civil(y, m, d) - days_from_civil(dy, dm, dd);
            if diff == 1 {
                "Yesterday".into()
            } else {
                format!("{diff}d overdue")
            }
        }
        _ => {
            if due_date == add_days_iso(today, 1) {
                "Tomorrow".into()
            } else if due_date.len() >= 10 {
                due_date[5..10].replace('-', "/")
            } else {
                due_date.to_string()
            }
        }
    }
}

pub fn is_overdue(task: &Task, sections: &[ProjectSection], today: &str) -> bool {
    !task.due_date.is_empty() && task.due_date.as_str() < today && !is_task_done(task, sections)
}

pub fn matches_query(haystack: &str, query: &str) -> bool {
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return true;
    }
    haystack.to_lowercase().contains(&q)
}

pub fn filter_tasks(tasks: &[Task], filter: &TaskFilter, ctx: &TaskFilterContext<'_>) -> Vec<Task> {
    let today = ctx.today;
    let week_end = add_days_iso(today, 7);
    let month_end = add_days_iso(today, 30);
    let label_names: HashMap<&str, &str> = ctx
        .labels
        .iter()
        .map(|l| (l.id.as_str(), l.name.as_str()))
        .collect();
    tasks
        .iter()
        .filter(|task| {
            if task.deleted_at.is_some() {
                return false;
            }
            let done = is_task_done(task, ctx.sections);
            match filter.status {
                StatusFilter::Open if done => return false,
                StatusFilter::Completed if !done => return false,
                _ => {}
            }
            if let Some(kind) = filter.section_kind {
                let section = ctx.sections.iter().find(|s| s.id == task.section_id);
                if section.map(section_kind) != Some(kind) {
                    return false;
                }
            }
            match &filter.assignee {
                AssigneeFilter::Any => {}
                AssigneeFilter::Me => {
                    if ctx.viewer_id.is_none()
                        || task.assignee_id.as_str() != ctx.viewer_id.unwrap_or("")
                    {
                        return false;
                    }
                }
                AssigneeFilter::Unassigned => {
                    if !task.assignee_id.is_empty() {
                        return false;
                    }
                }
                AssigneeFilter::User(user) => {
                    if task.assignee_id != *user {
                        return false;
                    }
                }
            }
            if !filter.label_ids.is_empty() {
                let have: HashSet<&str> = task.label_ids.iter().map(|s| s.as_str()).collect();
                if !filter.label_ids.iter().all(|id| have.contains(id.as_str())) {
                    return false;
                }
            }
            if !filter.priorities.is_empty() && !filter.priorities.contains(&task.priority) {
                return false;
            }
            match filter.due {
                DueWindow::Any => {}
                DueWindow::None => {
                    if !task.due_date.is_empty() {
                        return false;
                    }
                }
                DueWindow::Overdue => {
                    if task.due_date.is_empty() || !(task.due_date.as_str() < today) || done {
                        return false;
                    }
                }
                DueWindow::Today => {
                    if task.due_date != today {
                        return false;
                    }
                }
                DueWindow::Week => {
                    if task.due_date.is_empty()
                        || task.due_date.as_str() < today
                        || task.due_date.as_str() > week_end.as_str()
                    {
                        return false;
                    }
                }
                DueWindow::Month => {
                    if task.due_date.is_empty()
                        || task.due_date.as_str() < today
                        || task.due_date.as_str() > month_end.as_str()
                    {
                        return false;
                    }
                }
            }
            if !filter.query.trim().is_empty() {
                let names: Vec<&str> = task
                    .label_ids
                    .iter()
                    .map(|id| label_names.get(id.as_str()).copied().unwrap_or(""))
                    .collect();
                let haystack = format!(
                    "{}\n{}\n{}\n{}",
                    task.title,
                    task.description_markdown,
                    names.join(" "),
                    task.task_ref
                );
                if !matches_query(&haystack, &filter.query) {
                    return false;
                }
            }
            true
        })
        .cloned()
        .collect()
}
