use chat_core::proto::{Project, ProjectEvent, Task, project_event};

use crate::events::{
    apply_comment_event, apply_project_event_to_detail, apply_project_event_to_tasks,
    apply_project_event_to_view,
};
use crate::permissions::{CallerPermissions, WorkspaceRole};
use crate::version::{OutboxPayload, entity_key};

use super::moves::{apply_outbox_entry_to_task, replace_task};
use super::types::*;
use super::workspace::compute_permissions;
/// Rebase `base_version` for every queued entry (including ones queued after
/// an in-flight op) against the current local task versions without replaying.
pub(super) fn rebase_pending_entries(ws: &mut ProjectWorkspace, key: &str) {
    let Some(task_id) = key.strip_prefix("task:") else {
        return;
    };
    let Some(task_version) = ws.task(task_id).map(|t| t.version) else {
        return;
    };
    for entry in ws.outbox.iter_mut().filter(|e| e.key == key) {
        entry.base_version = Some(task_version);
    }
}

/// Re-apply all queued operations for `key` from the current base task state,
/// updating every queued entry's `base_version` as it is rebased.
pub(super) fn reapply_key_outbox(ws: &mut ProjectWorkspace, key: &str) {
    let entries: Vec<usize> = ws
        .outbox
        .iter()
        .enumerate()
        .filter(|(_, e)| e.key == key)
        .map(|(i, _)| i)
        .collect();
    if entries.is_empty() {
        return;
    }
    let Some(task_id) = key.strip_prefix("task:") else {
        return;
    };
    let Some(base) = ws.task(task_id).cloned() else {
        return;
    };
    ws.move_snapshots.insert(task_id.to_string(), base);
    for index in entries {
        let version = ws.task(task_id).map(|t| t.version).unwrap_or(0);
        if let Some(entry) = ws.outbox.get_mut(index) {
            entry.base_version = Some(version);
        }
        if let Some(entry) = ws.outbox.get(index).cloned() {
            apply_outbox_entry_to_task(ws, &entry);
        }
    }
}

pub(super) fn restore_then_reapply_key(ws: &mut ProjectWorkspace, key: &str) {
    if let Some(task_id) = key.strip_prefix("task:") {
        if let Some(snapshot) = ws.move_snapshots.remove(task_id) {
            replace_task(&mut ws.tasks, snapshot);
        }
        if ws.outbox.iter().any(|e| e.key == key) {
            reapply_key_outbox(ws, key);
        } else {
            ws.move_snapshots.remove(task_id);
        }
    }
}

pub(super) fn reapply_outbox_task(ws: &mut ProjectWorkspace, task_id: &str) {
    let key = entity_key("task", task_id);
    if !ws.outbox.iter().any(|e| e.key == key) {
        return;
    }
    if let Some(task) = ws.task(task_id).cloned() {
        ws.move_snapshots.insert(task_id.to_string(), task);
    }
    let entries: Vec<usize> = ws
        .outbox
        .iter()
        .enumerate()
        .filter(|(_, e)| e.key == key)
        .map(|(i, _)| i)
        .collect();
    for index in entries {
        let version = ws.task(task_id).map(|t| t.version).unwrap_or(0);
        if let Some(entry) = ws.outbox.get_mut(index) {
            entry.base_version = Some(version);
        }
        if let Some(entry) = ws.outbox.get(index).cloned() {
            apply_outbox_entry_to_task(ws, &entry);
        }
    }
}

pub(super) fn reapply_outbox_tasks(ws: &mut ProjectWorkspace) {
    let keys: Vec<String> = ws
        .outbox
        .iter()
        .filter(|e| e.key.starts_with("task:"))
        .map(|e| e.key.clone())
        .collect();
    let mut task_ids: Vec<String> = Vec::new();
    for key in keys {
        if let Some(task_id) = key.strip_prefix("task:") {
            if !task_ids.iter().any(|id| id == task_id) {
                task_ids.push(task_id.to_string());
            }
        }
    }
    for task_id in task_ids {
        reapply_outbox_task(ws, &task_id);
    }
}

/// Emit the next queued RPC for `key` only when no operation for that entity
/// is already in flight (per-entity serialization).
pub(super) fn dispatch_next_outbox(
    ws: &mut ProjectWorkspace,
    key: &str,
    commands: &mut Vec<ProjectsCommand>,
) {
    if ws.outbox.iter().any(|e| e.key == key && e.in_flight) {
        return;
    }
    let Some(index) = ws.outbox.iter().position(|e| e.key == key) else {
        return;
    };
    let Some(task_id) = key.strip_prefix("task:") else {
        return;
    };
    let Some(task) = ws.task(task_id).cloned() else {
        return;
    };
    if !matches!(
        ws.outbox[index].payload,
        OutboxPayload::MoveTask { .. } | OutboxPayload::UpdateTask { .. }
    ) {
        return;
    }
    if ws.outbox[index].base_version.is_none() {
        ws.outbox[index].base_version = Some(task.version);
    }
    let request_id = ws.outbox[index].request_id.clone();
    let Some(marked) = crate::version::mark_outbox_in_flight(&mut ws.outbox, key, &request_id)
    else {
        return;
    };
    let entry = ws.outbox[marked].clone();
    let base_version = entry.base_version.unwrap_or(task.version);
    match entry.payload {
        OutboxPayload::MoveTask {
            target_section_id,
            after_task_id,
        } => {
            commands.push(ProjectsCommand::MoveTask {
                task_id: task_id.to_string(),
                base_version,
                client_request_id: entry.request_id,
                target_section_id,
                after_task_id,
            });
        }
        OutboxPayload::UpdateTask {
            title,
            description_markdown,
            assignee_id,
            clear_assignee,
            priority,
            due_date,
            clear_due_date,
            label_ids,
            clear_labels,
        } => {
            commands.push(ProjectsCommand::UpdateTask {
                task_id: task_id.to_string(),
                base_version,
                client_request_id: entry.request_id,
                title,
                description_markdown,
                assignee_id,
                clear_assignee,
                priority,
                due_date,
                clear_due_date,
                label_ids,
                clear_labels,
            });
        }
        _ => {}
    }
}

pub(super) fn ack_task_operation(
    ws: &mut ProjectWorkspace,
    task_id: &str,
    request_id: &str,
    task: Task,
    commands: &mut Vec<ProjectsCommand>,
) {
    let key = entity_key("task", task_id);
    if let Some(index) = ws.outbox.iter().position(|e| {
        e.key == key && (e.request_id == request_id || request_id.is_empty() || e.in_flight)
    }) {
        ws.outbox.remove(index);
    }
    replace_task(&mut ws.tasks, task.clone());
    if ws.selected_task_id.as_deref() == Some(task_id) {
        if let Some(detail) = ws.detail.as_mut() {
            detail.task = Some(task.clone());
        }
    }
    if ws.outbox.iter().any(|e| e.key == key) {
        reapply_key_outbox(ws, &key);
        dispatch_next_outbox(ws, &key, commands);
    } else {
        ws.move_snapshots.remove(task_id);
    }
}

pub(super) fn recompute_permissions(
    ws: &ProjectWorkspace,
    workspace_role: WorkspaceRole,
    projects: &[Project],
    viewer_id: Option<&str>,
) -> CallerPermissions {
    // Prefer the freshest project metadata (archive/visibility changes in the
    // projects list) while keeping the workspace view as source when absent.
    let project_id = ws.project().map(|p| p.id.as_str()).unwrap_or_default();
    let project = projects
        .iter()
        .find(|p| !project_id.is_empty() && p.id == project_id)
        .or_else(|| ws.project());
    let Some(project) = project else {
        return CallerPermissions::none();
    };
    let mut perms = compute_permissions(&ws.view, &ws.members, workspace_role, viewer_id);
    // The freshest project metadata may differ from the view (e.g. archive or
    // visibility changed in the projects list / realtime event).
    let view_project = ws.project();
    if view_project.map(|p| p.id.as_str()) != Some(project.id.as_str())
        || view_project.map(|p| p.status) != Some(project.status)
        || view_project.map(|p| p.visibility) != Some(project.visibility)
    {
        let mut view = ws.view.clone();
        view.project = Some(project.clone());
        perms = compute_permissions(&view, &ws.members, workspace_role, viewer_id);
    }
    perms
}

pub(super) fn apply_event_to_workspace(ws: &mut ProjectWorkspace, event: &ProjectEvent) {
    ws.view = apply_project_event_to_view(&ws.view, event);
    ws.tasks = apply_project_event_to_tasks(&ws.tasks, event);
    if let Some(detail) = ws.detail.take() {
        match apply_project_event_to_detail(&detail, event) {
            Some(next) => {
                if let Some(task) = next.task.as_ref() {
                    if ws.selected_task_id.as_deref() == Some(task.id.as_str())
                        && (event.r#type == chat_core::proto::ProjectEventType::TaskUpdated as i32
                            || event.r#type == chat_core::proto::ProjectEventType::TaskMoved as i32)
                    {
                        ws.detail = Some(next);
                    } else {
                        ws.detail = Some(next);
                    }
                } else {
                    ws.detail = Some(next);
                }
            }
            None => {
                ws.selected_task_id = None;
            }
        }
    }
    if let Some(project_event::Payload::Comment(comment)) = event.payload.as_ref() {
        if ws.selected_task_id.as_deref() == Some(comment.task_id.as_str()) {
            ws.comments = apply_comment_event(&ws.comments, event);
        }
    }
    if let Some(project_event::Payload::Label(label)) = event.payload.as_ref() {
        // Keep task label ids in sync when labels are deleted.
        let _ = label;
    }
    if matches!(event.payload, Some(project_event::Payload::LabelDeleted(_))) {
        if let Some(project_event::Payload::LabelDeleted(deleted)) = event.payload.as_ref() {
            for task in ws.tasks.iter_mut() {
                task.label_ids.retain(|id| id != &deleted.id);
            }
        }
    }
    let role = ws.workspace_role;
    ws.refresh_permissions(role);
}
