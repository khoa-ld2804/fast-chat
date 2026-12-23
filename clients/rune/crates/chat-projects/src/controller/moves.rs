use chat_core::proto::Task;
use prost_types::Timestamp;

use crate::date::now_ms;
use crate::ordering::{MovePlan, MovePlanError, OrderedTaskMove, apply_task_move, plan_task_move};
use crate::version::{
    OutboxEntry, OutboxPayload, ProjectError, enqueue_outbox, entity_key, new_client_request_id,
};

use super::outbox::{dispatch_next_outbox, restore_then_reapply_key};
use super::types::*;

impl ProjectsState {
    /// Plan + optimistically apply a task move and enqueue its outbox entry.
    pub fn optimistic_move_task(&mut self, mv: OrderedTaskMove) -> Result<MovePlan, MovePlanError> {
        let Some(ws) = self.workspace.as_mut() else {
            return Err(MovePlanError::TaskNotFound);
        };
        let plan = plan_task_move(&ws.tasks, &ws.view.sections, &mv)?;
        let key = entity_key("task", &mv.task_id);
        let task_snapshot = ws.task(&mv.task_id).cloned().unwrap_or_default();
        let entry = OutboxEntry::new(
            key.clone(),
            new_client_request_id(),
            OutboxPayload::MoveTask {
                target_section_id: mv.target_section_id.clone(),
                after_task_id: mv.after_task_id.clone().unwrap_or_default(),
            },
            Some(mv.base_version),
            now_ms(),
        );
        ws.outbox = enqueue_outbox(&ws.outbox, entry);
        let now = Timestamp::from(now_timestamp());
        ws.tasks = apply_task_move(&ws.tasks, &mv, &plan, now);
        ws.move_snapshots
            .entry(mv.task_id.clone())
            .or_insert(task_snapshot);
        ws.conflict = None;
        let commands = &mut self.pending_commands;
        if let Some(ws) = self.workspace.as_mut() {
            dispatch_next_outbox(ws, &key, commands);
        }
        Ok(plan)
    }

    /// Rollback an optimistic move whose RPC failed (only that task's state,
    /// then replay any later queued operations for the same entity).
    pub fn reject_move(&mut self, task_id: &str, request_id: &str, error: ProjectError) {
        let commands = &mut self.pending_commands;
        let Some(ws) = self.workspace.as_mut() else {
            return;
        };
        let key = entity_key("task", task_id);
        let before = ws.outbox.len();
        let mut removed = false;
        ws.outbox.retain(|e| {
            let matches = e.key == key
                && (e.request_id == request_id || e.request_id.is_empty() || e.in_flight);
            if matches && !removed {
                removed = true;
                false
            } else {
                true
            }
        });
        if before != ws.outbox.len() || removed {
            restore_then_reapply_key(ws, &key);
            dispatch_next_outbox(ws, &key, commands);
        }
        if error.is_version_conflict() || error.needs_sync() {
            ws.conflict = Some(ConflictNotice {
                message: "This task changed on the server. Reload to see the latest version."
                    .into(),
                error,
                task_id: Some(task_id.to_string()),
                can_reload: true,
            });
            ws.needs_sync = true;
        } else {
            ws.error = Some(error);
        }
    }

    /// First queued in-flight/next outbox entry request id for a key.
    pub fn outbox_request_id(&self, key: &str) -> Option<String> {
        self.workspace.as_ref().and_then(|ws| {
            ws.outbox
                .iter()
                .find(|e| e.key == key)
                .map(|e| e.request_id.clone())
        })
    }

    pub fn outbox_len(&self) -> usize {
        self.workspace
            .as_ref()
            .map(|ws| ws.outbox.len())
            .unwrap_or(0)
    }
}

pub(super) fn now_timestamp() -> Timestamp {
    let ms = now_ms();
    Timestamp {
        seconds: ms / 1000,
        nanos: ((ms % 1000) * 1_000_000) as i32,
    }
}

pub(super) fn replace_task(tasks: &mut Vec<Task>, task: Task) {
    match tasks.iter_mut().find(|t| t.id == task.id) {
        Some(existing) => *existing = task,
        None => tasks.push(task),
    }
}

fn apply_update_fields(
    task: &mut Task,
    title: &Option<String>,
    description_markdown: &Option<String>,
    assignee_id: &Option<String>,
    clear_assignee: bool,
    priority: &Option<i32>,
    due_date: &Option<String>,
    clear_due_date: bool,
    label_ids: &[String],
    clear_labels: bool,
) {
    if let Some(value) = title {
        task.title = value.clone();
    }
    if let Some(value) = description_markdown {
        task.description_markdown = value.clone();
    }
    if clear_assignee {
        task.assignee_id.clear();
    } else if let Some(value) = assignee_id {
        task.assignee_id = value.clone();
    }
    if let Some(value) = priority {
        task.priority = *value;
    }
    if clear_due_date {
        task.due_date.clear();
    } else if let Some(value) = due_date {
        task.due_date = value.clone();
    }
    if clear_labels {
        task.label_ids.clear();
    }
    if !label_ids.is_empty() {
        task.label_ids = label_ids.to_vec();
    }
}

pub(super) fn apply_outbox_entry_to_task(ws: &mut ProjectWorkspace, entry: &OutboxEntry) -> bool {
    let Some(task_id) = entry.key.strip_prefix("task:") else {
        return false;
    };
    let Some(task) = ws.task(task_id).cloned() else {
        return false;
    };
    match &entry.payload {
        OutboxPayload::MoveTask {
            target_section_id,
            after_task_id,
        } => {
            let mv = OrderedTaskMove {
                task_id: task_id.to_string(),
                target_section_id: target_section_id.clone(),
                after_task_id: if after_task_id.is_empty() {
                    None
                } else {
                    Some(after_task_id.clone())
                },
                base_version: task.version,
            };
            let Ok(plan) = plan_task_move(&ws.tasks, &ws.view.sections, &mv) else {
                return false;
            };
            let now = Timestamp::from(now_timestamp());
            ws.tasks = apply_task_move(&ws.tasks, &mv, &plan, now);
            true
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
            let Some(existing) = ws.tasks.iter_mut().find(|t| t.id == task_id) else {
                return false;
            };
            apply_update_fields(
                existing,
                title,
                description_markdown,
                assignee_id,
                *clear_assignee,
                priority,
                due_date,
                *clear_due_date,
                label_ids,
                *clear_labels,
            );
            existing.version = existing.version.saturating_add(1);
            existing.updated_at = Some(Timestamp::from(now_timestamp()));
            true
        }
        _ => false,
    }
}
