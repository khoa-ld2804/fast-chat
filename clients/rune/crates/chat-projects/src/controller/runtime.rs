use chat_core::realtime::RealtimeEvent;

use crate::version::FailAction;

use super::moves::replace_task;
use super::outbox::*;
use super::types::*;

impl ProjectsState {
    pub(super) fn apply_runtime_action(&mut self, action: ProjectsAction) {
        match action {
            ProjectsAction::ApplyMembers(members) => {
                if let Some(ws) = self.workspace.as_mut() {
                    ws.members = members;
                }
            }
            ProjectsAction::ApplyNotifications {
                notifications,
                unread_count,
            } => {
                self.notifications = notifications;
                self.unread_notifications = unread_count;
            }
            ProjectsAction::ApplyMyTasks(tasks) => {
                self.my_tasks = tasks;
            }
            ProjectsAction::ApplyEvent(event) => {
                self.ingest_event(*event);
            }
            ProjectsAction::ApplySync(resp) => {
                self.apply_sync(*resp);
            }
            ProjectsAction::ApplyRealtimeEvent(ev) => match *ev {
                RealtimeEvent::Project(event) => {
                    self.ingest_event(event);
                }
                RealtimeEvent::User(event) => {
                    self.apply_user_event(event);
                }
                _ => {}
            },
            ProjectsAction::ApplyUserEvent(event) => {
                self.apply_user_event(*event);
            }
            ProjectsAction::OptimisticMove(mv) => {
                let _ = self.optimistic_move_task(mv);
            }
            ProjectsAction::RejectMove {
                task_id,
                request_id,
                error,
            } => {
                self.reject_move(&task_id, &request_id, error);
            }
            ProjectsAction::AckMove {
                task_id,
                request_id,
                task,
            } => {
                let commands = &mut self.pending_commands;
                if let Some(ws) = self.workspace.as_mut() {
                    ack_task_operation(ws, &task_id, &request_id, *task, commands);
                }
            }
            ProjectsAction::UpdateTaskLocal(task) => {
                if let Some(ws) = self.workspace.as_mut() {
                    let task = *task;
                    let task_id = task.id.clone();
                    match ws.tasks.iter_mut().find(|t| t.id == task_id) {
                        Some(existing) => *existing = task.clone(),
                        None => ws.tasks.push(task.clone()),
                    }
                    if ws.selected_task_id.as_deref() == Some(task_id.as_str()) {
                        if let Some(detail) = ws.detail.as_mut() {
                            detail.task = Some(task);
                        }
                    }
                }
            }
            ProjectsAction::DeleteTaskLocal(task_id) => {
                if let Some(ws) = self.workspace.as_mut() {
                    ws.tasks.retain(|t| t.id != task_id);
                    if ws.selected_task_id.as_deref() == Some(task_id.as_str()) {
                        ws.selected_task_id = None;
                        ws.detail = None;
                    }
                }
            }
            ProjectsAction::CompleteOutbox { key } => {
                let commands = &mut self.pending_commands;
                if let Some(ws) = self.workspace.as_mut() {
                    if let Some(index) = ws.outbox.iter().position(|e| e.key == key) {
                        ws.outbox.remove(index);
                        if let Some(task_id) = key.strip_prefix("task:") {
                            if ws.outbox.iter().any(|e| e.key == key) {
                                if let Some(task) = ws.task(task_id).cloned() {
                                    ws.move_snapshots.insert(task_id.to_string(), task);
                                    rebase_pending_entries(ws, &key);
                                }
                            } else {
                                ws.move_snapshots.remove(task_id);
                            }
                        }
                        dispatch_next_outbox(ws, &key, commands);
                    }
                }
            }
            ProjectsAction::FailOutbox { key, error } => {
                let commands = &mut self.pending_commands;
                if let Some(ws) = self.workspace.as_mut() {
                    if let Some(index) = ws.outbox.iter().position(|e| e.key == key) {
                        match crate::version::fail_outbox(&mut ws.outbox, index, &error) {
                            FailAction::Retry { .. } => {
                                dispatch_next_outbox(ws, &key, commands);
                            }
                            FailAction::Reconcile => {
                                // Drop the whole entity queue and restore only
                                // this task's pre-operation snapshot; unrelated
                                // tasks keep their latest optimistic state.
                                ws.outbox.retain(|e| e.key != key);
                                if let Some(task_id) = key.strip_prefix("task:") {
                                    if let Some(snapshot) = ws.move_snapshots.remove(task_id) {
                                        replace_task(&mut ws.tasks, snapshot);
                                    }
                                }
                                ws.conflict = Some(ConflictNotice {
                                    message: format!(
                                        "{} changed on the server. Reload the latest version.",
                                        key
                                    ),
                                    error,
                                    task_id: key.strip_prefix("task:").map(str::to_string),
                                    can_reload: true,
                                });
                                ws.needs_sync = true;
                            }
                            FailAction::Drop => {
                                ws.outbox.remove(index);
                                if key.starts_with("task:") {
                                    restore_then_reapply_key(ws, &key);
                                }
                                ws.error = Some(error);
                                dispatch_next_outbox(ws, &key, commands);
                            }
                        }
                    }
                }
            }
            ProjectsAction::SetOutbox(entries) => {
                if let Some(ws) = self.workspace.as_mut() {
                    ws.outbox = entries;
                }
            }
            ProjectsAction::SetPermissions(perms) => {
                if let Some(ws) = self.workspace.as_mut() {
                    ws.permissions = perms;
                }
            }
            ProjectsAction::SetProjectsError(err) => {
                self.projects_error = err;
                self.projects_loading = false;
            }
            ProjectsAction::SetLoading {
                projects,
                project,
                tasks,
                detail,
            } => {
                self.projects_loading = projects;
                if let Some(ws) = self.workspace.as_mut() {
                    if project {
                        ws.loading = true;
                    }
                    if tasks {
                        ws.tasks_loading = true;
                    }
                    if detail {
                        ws.detail_loading = true;
                    }
                }
            }
            _ => {}
        }
    }
}
