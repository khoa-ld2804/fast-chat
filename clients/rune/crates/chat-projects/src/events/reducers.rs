use std::collections::HashMap;

use chat_core::proto::{
    Project, ProjectEvent, ProjectEventType, ProjectSection, ProjectView, Task, TaskComment,
    TaskDetail, project_event,
};
use prost_types::Timestamp;

use crate::date::timestamp_to_ms;
use crate::rank::compare_rank;

use super::sequencer::event_type;

fn bump_seq(mut view: ProjectView, event: &ProjectEvent) -> ProjectView {
    view.activity_seq = view.activity_seq.max(event.seq);
    if let Some(project) = view.project.as_mut() {
        project.activity_seq = project.activity_seq.max(event.seq);
    }
    view
}

fn merge_project(current: &Project, incoming: &Project) -> Project {
    let mut out = incoming.clone();
    if out.caller_permissions == 0 {
        out.caller_permissions = current.caller_permissions;
    }
    if out.open_task_count == 0 && current.open_task_count > 0 {
        out.open_task_count = current.open_task_count;
    }
    if out.member_count == 0 {
        out.member_count = current.member_count;
    }
    if out.lead_id.is_empty() {
        out.lead_id = current.lead_id.clone();
    }
    out
}

fn sync_open_task_count(project: &mut Project, event: &ProjectEvent) {
    if let Some(project_event::Payload::Project(incoming)) = &event.payload {
        if incoming.activity_seq >= event.seq || incoming.open_task_count > 0 {
            project.open_task_count = incoming.open_task_count;
        }
    }
    project.activity_seq = project.activity_seq.max(event.seq);
}

/// Apply a ProjectEvent to a ProjectView.
pub fn apply_project_event_to_view(view: &ProjectView, event: &ProjectEvent) -> ProjectView {
    let Some(current_project) = view.project.as_ref() else {
        return view.clone();
    };
    if current_project.id != event.project_id {
        return view.clone();
    }
    let payload = event.payload.as_ref();
    match event_type(event) {
        ProjectEventType::ProjectUpdated => {
            let Some(project_event::Payload::Project(project)) = payload else {
                return bump_seq(view.clone(), event);
            };
            let mut next = view.clone();
            next.project = Some(merge_project(current_project, project));
            next.activity_seq = next.activity_seq.max(event.seq);
            next
        }
        ProjectEventType::ProjectDeleted => {
            let deleted_at = match payload {
                Some(project_event::Payload::Project(p)) => p.deleted_at.clone(),
                _ => Some(Timestamp {
                    seconds: event.sent_at_ms / 1000,
                    nanos: ((event.sent_at_ms % 1000) * 1_000_000) as i32,
                }),
            };
            let mut next = view.clone();
            if let Some(project) = next.project.as_mut() {
                project.deleted_at = deleted_at;
            }
            bump_seq(next, event)
        }
        ProjectEventType::SectionCreated | ProjectEventType::SectionUpdated => {
            let Some(project_event::Payload::Section(section)) = payload else {
                return bump_seq(view.clone(), event);
            };
            let mut next = view.clone();
            replace_section(&mut next.sections, section.clone());
            bump_seq(next, event)
        }
        ProjectEventType::SectionDeleted => {
            let id = match payload {
                Some(project_event::Payload::SectionDeleted(d)) => Some(d.id.clone()),
                Some(project_event::Payload::Section(s)) => Some(s.id.clone()),
                _ => None,
            };
            let mut next = view.clone();
            if let Some(id) = id {
                next.sections.retain(|s| s.id != id);
            }
            bump_seq(next, event)
        }
        ProjectEventType::LabelCreated | ProjectEventType::LabelUpdated => {
            let Some(project_event::Payload::Label(label)) = payload else {
                return bump_seq(view.clone(), event);
            };
            let mut next = view.clone();
            replace_label(&mut next.labels, label.clone());
            bump_seq(next, event)
        }
        ProjectEventType::LabelDeleted => {
            let id = match payload {
                Some(project_event::Payload::LabelDeleted(d)) => Some(d.id.clone()),
                Some(project_event::Payload::Label(l)) => Some(l.id.clone()),
                _ => None,
            };
            let mut next = view.clone();
            if let Some(id) = id {
                next.labels.retain(|l| l.id != id);
            }
            bump_seq(next, event)
        }
        ProjectEventType::TaskCreated
        | ProjectEventType::TaskUpdated
        | ProjectEventType::TaskMoved
        | ProjectEventType::TaskDeleted => {
            let mut next = view.clone();
            if let Some(project) = next.project.as_mut() {
                sync_open_task_count(project, event);
            }
            bump_seq(next, event)
        }
        _ => bump_seq(view.clone(), event),
    }
}

fn replace_section(sections: &mut Vec<ProjectSection>, section: ProjectSection) {
    match sections.iter_mut().find(|s| s.id == section.id) {
        Some(existing) => *existing = section,
        None => sections.push(section),
    }
    sections.sort_by(|a, b| compare_rank(&a.rank, &a.id, &b.rank, &b.id));
}

fn replace_label(labels: &mut Vec<chat_core::proto::Label>, label: chat_core::proto::Label) {
    match labels.iter_mut().find(|l| l.id == label.id) {
        Some(existing) => *existing = label,
        None => labels.push(label),
    }
    labels.sort_by(|a, b| {
        a.name
            .to_lowercase()
            .cmp(&b.name.to_lowercase())
            .then_with(|| a.id.cmp(&b.id))
    });
}

/// Apply a ProjectEvent to a flat task list (create/update/move/soft delete).
pub fn apply_project_event_to_tasks(tasks: &[Task], event: &ProjectEvent) -> Vec<Task> {
    let payload = event.payload.as_ref();
    if let ProjectEventType::SectionDeleted = event_type(event) {
        if let Some(project_event::Payload::SectionDeleted(deleted)) = payload {
            if !deleted.target_section_id.is_empty() {
                return tasks
                    .iter()
                    .map(|task| {
                        if task.section_id == deleted.id {
                            let mut next = task.clone();
                            next.section_id = deleted.target_section_id.clone();
                            next
                        } else {
                            task.clone()
                        }
                    })
                    .collect();
            }
        }
    }
    match event_type(event) {
        ProjectEventType::TaskCreated
        | ProjectEventType::TaskUpdated
        | ProjectEventType::TaskMoved => {
            let Some(task) = (match payload {
                Some(project_event::Payload::Task(task)) => Some(task),
                _ => None,
            }) else {
                return tasks.to_vec();
            };
            if let Some(index) = tasks.iter().position(|t| t.id == task.id) {
                let mut out = tasks.to_vec();
                out[index] = task.clone();
                out
            } else {
                let mut out = tasks.to_vec();
                out.push(task.clone());
                out
            }
        }
        ProjectEventType::TaskDeleted => {
            let id = match payload {
                Some(project_event::Payload::TaskDeleted(d)) => Some(d.task_id.clone()),
                Some(project_event::Payload::Task(t)) => Some(t.id.clone()),
                _ => None,
            };
            let Some(id) = id else {
                return tasks.to_vec();
            };
            if let Some(project_event::Payload::Task(task)) = payload {
                if tasks.iter().any(|t| t.id == id) {
                    return tasks
                        .iter()
                        .map(|t| if t.id == id { task.clone() } else { t.clone() })
                        .collect();
                }
            }
            tasks.iter().filter(|t| t.id != id).cloned().collect()
        }
        ProjectEventType::ProjectDeleted => Vec::new(),
        _ => tasks.to_vec(),
    }
}

/// Apply a ProjectEvent to the cached task detail (task + comments).
pub fn apply_project_event_to_detail(
    detail: &TaskDetail,
    event: &ProjectEvent,
) -> Option<TaskDetail> {
    let task_id = detail.task.as_ref()?.id.as_str();
    let payload = event.payload.as_ref();
    match event_type(event) {
        ProjectEventType::TaskUpdated | ProjectEventType::TaskMoved => {
            if let Some(project_event::Payload::Task(task)) = payload {
                if task.id == task_id {
                    let mut next = detail.clone();
                    next.task = Some(task.clone());
                    next.labels = task_labels(task, &detail.labels);
                    return Some(next);
                }
            }
            Some(detail.clone())
        }
        ProjectEventType::TaskDeleted => {
            let id = match payload {
                Some(project_event::Payload::TaskDeleted(d)) => Some(d.task_id.as_str()),
                Some(project_event::Payload::Task(t)) => Some(t.id.as_str()),
                _ => None,
            };
            if id != Some(task_id) {
                return Some(detail.clone());
            }
            if let Some(project_event::Payload::Task(task)) = payload {
                let mut next = detail.clone();
                next.task = Some(task.clone());
                return Some(next);
            }
            None
        }
        ProjectEventType::CommentCreated
        | ProjectEventType::CommentUpdated
        | ProjectEventType::CommentDeleted => {
            let Some(project_event::Payload::Comment(comment)) = payload else {
                return Some(detail.clone());
            };
            if comment.task_id != task_id {
                return Some(detail.clone());
            }
            Some(detail.clone())
        }
        ProjectEventType::LabelUpdated | ProjectEventType::LabelDeleted => Some(detail.clone()),
        _ => Some(detail.clone()),
    }
}

fn task_labels(task: &Task, available: &[chat_core::proto::Label]) -> Vec<chat_core::proto::Label> {
    available
        .iter()
        .filter(|l| task.label_ids.iter().any(|id| id == &l.id))
        .cloned()
        .collect()
}

/// Merge comments by id (higher version wins), chronologically sorted.
pub fn apply_comment_event(comments: &[TaskComment], event: &ProjectEvent) -> Vec<TaskComment> {
    let payload = event.payload.as_ref();
    let Some(project_event::Payload::Comment(comment)) = payload else {
        return comments.to_vec();
    };
    let mut out: Vec<TaskComment> = comments
        .iter()
        .filter(|c| c.id != comment.id)
        .cloned()
        .collect();
    if comment.deleted_at.is_none() || comments.iter().any(|c| c.id == comment.id) {
        out.push(comment.clone());
    }
    sort_comments(&mut out);
    out
}

pub fn sort_comments(comments: &mut [TaskComment]) {
    comments.sort_by(|a, b| {
        timestamp_to_ms(a.created_at.as_ref())
            .cmp(&timestamp_to_ms(b.created_at.as_ref()))
            .then_with(|| a.id.cmp(&b.id))
    });
}

pub fn merge_comment_pages(existing: &[TaskComment], incoming: &[TaskComment]) -> Vec<TaskComment> {
    let mut map: HashMap<String, TaskComment> = HashMap::new();
    for c in existing {
        map.insert(c.id.clone(), c.clone());
    }
    for c in incoming {
        let replace = match map.get(&c.id) {
            None => true,
            Some(prior) => c.version >= prior.version,
        };
        if replace {
            map.insert(c.id.clone(), c.clone());
        }
    }
    let mut out: Vec<TaskComment> = map.into_values().collect();
    sort_comments(&mut out);
    out
}

/// Merge SyncProject snapshot into a ProjectView.
pub fn apply_project_snapshot(
    view: &ProjectView,
    snapshot: chat_core::proto::ProjectSnapshot,
) -> ProjectView {
    let mut next = view.clone();
    if let Some(project) = snapshot.project {
        next.project = Some(project);
    }
    // A full snapshot is authoritative, including legitimately empty lists.
    next.sections = snapshot.sections;
    next.sections
        .sort_by(|a, b| compare_rank(&a.rank, &a.id, &b.rank, &b.id));
    next.labels = snapshot.labels;
    next
}
