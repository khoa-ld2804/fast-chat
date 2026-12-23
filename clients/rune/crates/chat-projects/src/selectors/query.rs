use super::*;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum ProjectViewKind {
    #[default]
    Board,
    List,
    Timeline,
    Activity,
    MyTasks,
}

impl ProjectViewKind {
    pub fn as_str(self) -> &'static str {
        match self {
            ProjectViewKind::Board => "board",
            ProjectViewKind::List => "list",
            ProjectViewKind::Timeline => "timeline",
            ProjectViewKind::Activity => "activity",
            ProjectViewKind::MyTasks => "my",
        }
    }

    pub fn from_str(value: &str) -> Option<Self> {
        match value {
            "board" | "" => Some(ProjectViewKind::Board),
            "list" => Some(ProjectViewKind::List),
            "timeline" => Some(ProjectViewKind::Timeline),
            "activity" => Some(ProjectViewKind::Activity),
            "my" => Some(ProjectViewKind::MyTasks),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct ProjectQueryState {
    pub view: ProjectViewKind,
    pub task_id: Option<String>,
    pub filter: TaskFilter,
    pub sort: i32,
}

fn parse_priority(s: &str) -> Option<i32> {
    match s {
        "none" => Some(TaskPriority::None as i32),
        "low" => Some(TaskPriority::Low as i32),
        "medium" => Some(TaskPriority::Medium as i32),
        "high" => Some(TaskPriority::High as i32),
        "urgent" => Some(TaskPriority::Urgent as i32),
        _ => None,
    }
}

fn parse_sort(s: &str) -> Option<i32> {
    match s {
        "board" => Some(TaskSort::Board as i32),
        "due" => Some(TaskSort::Due as i32),
        "priority" => Some(TaskSort::Priority as i32),
        "updated" => Some(TaskSort::Updated as i32),
        _ => None,
    }
}

fn parse_kind(s: &str) -> Option<SectionKind> {
    match s {
        "todo" => Some(SectionKind::Todo),
        "in_progress" => Some(SectionKind::InProgress),
        "done" => Some(SectionKind::Done),
        _ => None,
    }
}

pub fn parse_project_query(search: &str) -> ProjectQueryState {
    let query = search.strip_prefix('?').unwrap_or(search);
    let mut map: HashMap<String, String> = HashMap::new();
    for pair in query.split('&') {
        if pair.is_empty() {
            continue;
        }
        let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
        map.insert(percent_decode(k), percent_decode(v));
    }
    let mut state = ProjectQueryState {
        view: ProjectViewKind::Board,
        task_id: None,
        filter: TaskFilter::default(),
        sort: TaskSort::Board as i32,
    };
    if let Some(view) = map.get("view").and_then(|v| ProjectViewKind::from_str(v)) {
        state.view = view;
    }
    if let Some(sort) = map.get("sort").and_then(|v| parse_sort(v)) {
        state.sort = sort;
    }
    if let Some(task) = map.get("task").filter(|s| !s.is_empty()) {
        state.task_id = Some(task.clone());
    }
    if let Some(q) = map.get("q") {
        state.filter.query = q.clone();
    }
    if let Some(assignee) = map.get("assignee").filter(|s| !s.is_empty()) {
        state.filter.assignee = match assignee.as_str() {
            "me" => AssigneeFilter::Me,
            "unassigned" | "none" => AssigneeFilter::Unassigned,
            "any" => AssigneeFilter::Any,
            other => AssigneeFilter::User(other.to_string()),
        };
    }
    if let Some(labels) = map.get("label") {
        state.filter.label_ids = labels
            .split(',')
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .collect();
    }
    if let Some(priorities) = map.get("priority") {
        state.filter.priorities = priorities
            .split(',')
            .filter_map(|p| parse_priority(p.trim()))
            .collect();
    }
    if let Some(kind) = map.get("kind").and_then(|v| parse_kind(v)) {
        state.filter.section_kind = Some(kind);
    }
    if let Some(due) = map.get("due") {
        state.filter.due = match due.as_str() {
            "overdue" => DueWindow::Overdue,
            "today" => DueWindow::Today,
            "week" => DueWindow::Week,
            "month" => DueWindow::Month,
            "none" => DueWindow::None,
            _ => DueWindow::Any,
        };
    }
    if let Some(status) = map.get("status") {
        state.filter.status = match status.as_str() {
            "completed" => StatusFilter::Completed,
            "all" => StatusFilter::All,
            _ => StatusFilter::Open,
        };
    }
    state
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(v) = u8::from_str_radix(&input[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        if bytes[i] == b'+' {
            out.push(b' ');
        } else {
            out.push(bytes[i]);
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn percent_encode(input: &str) -> String {
    let mut out = String::new();
    for b in input.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

pub fn build_project_query(state: &ProjectQueryState) -> String {
    let mut parts: Vec<String> = Vec::new();
    parts.push(format!("view={}", state.view.as_str()));
    if let Some(task_id) = &state.task_id {
        parts.push(format!("task={}", percent_encode(task_id)));
    }
    if !state.filter.query.trim().is_empty() {
        parts.push(format!("q={}", percent_encode(state.filter.query.trim())));
    }
    match &state.filter.assignee {
        AssigneeFilter::Any => {}
        AssigneeFilter::Me => parts.push("assignee=me".into()),
        AssigneeFilter::Unassigned => parts.push("assignee=unassigned".into()),
        AssigneeFilter::User(id) => parts.push(format!("assignee={}", percent_encode(id))),
    }
    if !state.filter.label_ids.is_empty() {
        parts.push(format!(
            "label={}",
            percent_encode(&state.filter.label_ids.join(","))
        ));
    }
    if !state.filter.priorities.is_empty() {
        let names: Vec<&str> = state
            .filter
            .priorities
            .iter()
            .filter_map(|p| match task_priority(*p) {
                TaskPriority::None => Some("none"),
                TaskPriority::Low => Some("low"),
                TaskPriority::Medium => Some("medium"),
                TaskPriority::High => Some("high"),
                TaskPriority::Urgent => Some("urgent"),
            })
            .collect();
        if !names.is_empty() {
            parts.push(format!("priority={}", names.join(",")));
        }
    }
    if let Some(kind) = state.filter.section_kind {
        let name = match kind {
            SectionKind::Todo => "todo",
            SectionKind::InProgress => "in_progress",
            SectionKind::Done => "done",
            SectionKind::Unspecified => "",
        };
        if !name.is_empty() {
            parts.push(format!("kind={name}"));
        }
    }
    if state.filter.due != DueWindow::Any {
        let name = match state.filter.due {
            DueWindow::Any => "any",
            DueWindow::Overdue => "overdue",
            DueWindow::Today => "today",
            DueWindow::Week => "week",
            DueWindow::Month => "month",
            DueWindow::None => "none",
        };
        parts.push(format!("due={name}"));
    }
    if state.filter.status != StatusFilter::Open {
        let name = match state.filter.status {
            StatusFilter::Open => "open",
            StatusFilter::Completed => "completed",
            StatusFilter::All => "all",
        };
        parts.push(format!("status={name}"));
    }
    if task_sort(state.sort) != TaskSort::Board {
        let name = match task_sort(state.sort) {
            TaskSort::Due => "due",
            TaskSort::Priority => "priority",
            TaskSort::Updated => "updated",
            _ => "board",
        };
        parts.push(format!("sort={name}"));
    }
    format!("?{}", parts.join("&"))
}
