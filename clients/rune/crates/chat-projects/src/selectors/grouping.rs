use super::*;

pub fn sort_sections(sections: &[ProjectSection]) -> Vec<ProjectSection> {
    let mut out = sections.to_vec();
    out.sort_by(|a, b| compare_rank(&a.rank, &a.id, &b.rank, &b.id));
    out
}

pub fn sort_tasks(tasks: &[Task], sort: i32) -> Vec<Task> {
    let mut copy = tasks.to_vec();
    match task_sort(sort) {
        TaskSort::Board | TaskSort::Unspecified => {
            copy.sort_by(|a, b| compare_rank(&a.rank, &a.id, &b.rank, &b.id));
        }
        TaskSort::Due => {
            copy.sort_by(|a, b| {
                let da = if a.due_date.is_empty() {
                    "9999-12-31"
                } else {
                    a.due_date.as_str()
                };
                let db = if b.due_date.is_empty() {
                    "9999-12-31"
                } else {
                    b.due_date.as_str()
                };
                da.cmp(db)
                    .then_with(|| compare_rank(&a.rank, &a.id, &b.rank, &b.id))
            });
        }
        TaskSort::Priority => {
            copy.sort_by(|a, b| {
                priority_order(b.priority)
                    .cmp(&priority_order(a.priority))
                    .then_with(|| compare_rank(&a.rank, &a.id, &b.rank, &b.id))
            });
        }
        TaskSort::Updated => {
            copy.sort_by(|a, b| {
                let ta = crate::date::timestamp_to_ms(a.updated_at.as_ref());
                let tb = crate::date::timestamp_to_ms(b.updated_at.as_ref());
                tb.cmp(&ta)
                    .then_with(|| compare_rank(&a.rank, &a.id, &b.rank, &b.id))
            });
        }
    }
    copy
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BoardColumn {
    pub section: ProjectSection,
    pub tasks: Vec<Task>,
    pub count: usize,
    pub done_count: usize,
    pub open_count: usize,
}

pub fn build_board_columns(sections: &[ProjectSection], tasks: &[Task]) -> Vec<BoardColumn> {
    let ordered = sort_sections(sections);
    let mut buckets: HashMap<&str, Vec<Task>> = HashMap::new();
    for task in tasks {
        if task.deleted_at.is_some() {
            continue;
        }
        if ordered.iter().any(|s| s.id == task.section_id) {
            buckets
                .entry(task.section_id.as_str())
                .or_default()
                .push(task.clone());
        }
    }
    ordered
        .into_iter()
        .map(|section| {
            let mut list = buckets.remove(section.id.as_str()).unwrap_or_default();
            list.sort_by(|a, b| compare_rank(&a.rank, &a.id, &b.rank, &b.id));
            let count = list.len();
            let done_count = if section_kind(&section) == SectionKind::Done {
                count
            } else {
                0
            };
            BoardColumn {
                section,
                tasks: list,
                count,
                done_count,
                open_count: count - done_count,
            }
        })
        .collect()
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ListGroup {
    pub key: String,
    pub label: String,
    pub kind: SectionKind,
    pub section_id: Option<String>,
    pub tasks: Vec<Task>,
}

/// Group flat tasks for List view: sections in board order (including one
/// "Completed" group for done tasks whose section is unknown).
pub fn build_list_groups(sections: &[ProjectSection], tasks: &[Task], sort: i32) -> Vec<ListGroup> {
    let ordered = sort_sections(sections);
    let sorted = sort_tasks(tasks, sort);
    let mut groups = Vec::new();
    for section in &ordered {
        let in_section: Vec<Task> = sorted
            .iter()
            .filter(|t| t.section_id == section.id && t.deleted_at.is_none())
            .cloned()
            .collect();
        if in_section.is_empty() {
            continue;
        }
        groups.push(ListGroup {
            key: section.id.clone(),
            label: section.name.clone(),
            kind: section_kind(section),
            section_id: Some(section.id.clone()),
            tasks: in_section,
        });
    }
    let orphans: Vec<Task> = sorted
        .iter()
        .filter(|t| t.deleted_at.is_none() && !ordered.iter().any(|s| s.id == t.section_id))
        .cloned()
        .collect();
    if !orphans.is_empty() {
        groups.push(ListGroup {
            key: "completed".into(),
            label: "Completed".into(),
            kind: SectionKind::Done,
            section_id: None,
            tasks: orphans,
        });
    }
    groups
}

/// My Tasks: flatten across projects, optionally with status filter.
pub fn filter_my_tasks(tasks: &[Task], status: StatusFilter) -> Vec<Task> {
    tasks
        .iter()
        .filter(|task| {
            if task.deleted_at.is_some() {
                return false;
            }
            let done = task.completed_at.is_some();
            match status {
                StatusFilter::Open => !done,
                StatusFilter::Completed => done,
                StatusFilter::All => true,
            }
        })
        .cloned()
        .collect()
}

/// My Tasks grouped by project id, sorted by project key/name.
pub fn group_my_tasks_by_project(
    tasks: &[Task],
    projects: &[Project],
) -> Vec<(Project, Vec<Task>)> {
    let mut by_project: BTreeMap<&str, Vec<Task>> = BTreeMap::new();
    for t in tasks {
        if t.deleted_at.is_none() {
            by_project
                .entry(t.project_id.as_str())
                .or_default()
                .push(t.clone());
        }
    }
    let mut out: Vec<(Project, Vec<Task>)> = projects
        .iter()
        .filter_map(|p| {
            by_project.remove(p.id.as_str()).map(|mut list| {
                list.sort_by(|a, b| compare_rank(&a.rank, &a.id, &b.rank, &b.id));
                (p.clone(), list)
            })
        })
        .collect();
    out.sort_by(|a, b| a.0.name.to_lowercase().cmp(&b.0.name.to_lowercase()));
    out
}

pub fn sort_projects_for_home(projects: &[Project]) -> Vec<Project> {
    let mut out = projects.to_vec();
    out.sort_by(|a, b| {
        let sa = if a.status == chat_core::proto::ProjectStatus::Archived as i32 {
            1
        } else {
            0
        };
        let sb = if b.status == chat_core::proto::ProjectStatus::Archived as i32 {
            1
        } else {
            0
        };
        sa.cmp(&sb)
            .then_with(|| {
                let ua = crate::date::timestamp_to_ms(a.updated_at.as_ref());
                let ub = crate::date::timestamp_to_ms(b.updated_at.as_ref());
                ub.cmp(&ua)
            })
            .then_with(|| {
                let ca = crate::date::timestamp_to_ms(a.created_at.as_ref());
                let cb = crate::date::timestamp_to_ms(b.created_at.as_ref());
                cb.cmp(&ca)
            })
    });
    out
}

pub fn resolve_task_labels(task: &Task, labels: &[Label]) -> Vec<Label> {
    let by_id: HashMap<&str, &Label> = labels.iter().map(|l| (l.id.as_str(), l)).collect();
    task.label_ids
        .iter()
        .filter_map(|id| by_id.get(id.as_str()).copied().cloned())
        .collect()
}

pub fn checklist_progress(items: &[chat_core::proto::ChecklistItem]) -> (usize, usize, u8) {
    let total = items.len();
    let done = items.iter().filter(|i| i.done).count();
    let percent = if total > 0 {
        ((done * 100) / total) as u8
    } else {
        0
    };
    (done, total, percent)
}
