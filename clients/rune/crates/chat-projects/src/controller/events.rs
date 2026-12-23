use chat_core::proto::{ProjectEvent, SyncProjectResponse, UserEvent, project_event};

use crate::events::{SequencerIngest, apply_project_snapshot};

use super::outbox::{apply_event_to_workspace, reapply_outbox_task};
use super::types::*;

impl ProjectsState {
    fn active_workspace_for_project(&mut self, project_id: &str) -> Option<&mut ProjectWorkspace> {
        let ws = self.workspace.as_mut()?;
        if ws.project_id() == project_id {
            Some(ws)
        } else {
            None
        }
    }

    /// Ingest a live ProjectEvent via the per-project sequencer.
    pub fn ingest_event(&mut self, event: ProjectEvent) -> SequencerIngest {
        let Some(ws) = self.active_workspace_for_project(&event.project_id) else {
            return SequencerIngest::default();
        };
        let out = ws.sequencer.ingest(event);
        if out.gap || ws.sequencer.has_gap() {
            ws.needs_sync = true;
        }
        for ev in &out.apply {
            apply_event_to_workspace(ws, ev);
        }
        out
    }

    pub fn apply_sync(&mut self, resp: SyncProjectResponse) {
        let Some(ws) = self.workspace.as_mut() else {
            return;
        };
        if resp.full_snapshot {
            if let Some(snapshot) = resp.snapshot {
                ws.view = apply_project_snapshot(&ws.view, snapshot);
                let role = ws.workspace_role;
                ws.refresh_permissions(role);
            }
            ws.sequencer.reset_after(resp.next_seq);
            for ev in &ws.sequencer.drain_ready() {
                apply_event_to_workspace(ws, ev);
            }
            ws.needs_sync = ws.sequencer.has_gap() || resp.has_more;
            return;
        }
        let mut apply = ws.sequencer.ingest_sync(resp.events, false, resp.next_seq);
        if !resp.has_more {
            apply.extend(ws.sequencer.drain_ready());
            ws.needs_sync = ws.sequencer.has_gap();
        } else {
            ws.needs_sync = true;
        }
        for ev in &apply {
            apply_event_to_workspace(ws, ev);
            // Only tasks actually replaced by server events need their pending
            // optimistic operations replayed; untouched tasks already include
            // their optimistic state.
            let task_id = match ev.payload.as_ref() {
                Some(project_event::Payload::Task(task)) => Some(task.id.clone()),
                Some(project_event::Payload::TaskDeleted(deleted)) => Some(deleted.task_id.clone()),
                _ => None,
            };
            if let Some(task_id) = task_id {
                reapply_outbox_task(ws, &task_id);
            }
        }
    }

    pub fn apply_user_event(&mut self, event: UserEvent) {
        use chat_core::proto::user_event::Payload;
        match event.payload {
            Some(Payload::NotificationSummary(summary)) => {
                self.unread_notifications = summary.unread_count;
                if let Some(latest) = summary.latest_notification {
                    if !self.notifications.iter().any(|n| n.id == latest.id) {
                        self.notifications.insert(0, latest);
                    }
                }
            }
            Some(Payload::ProjectAccessChanged(change)) => {
                if change.access == chat_core::proto::ProjectAccessValue::Revoked as i32 {
                    self.projects.retain(|p| p.id != change.project_id);
                    if let ProjectsRoute::Project(id) = &self.route {
                        if id == &change.project_id {
                            self.route = ProjectsRoute::Home;
                            self.workspace = None;
                        }
                    }
                    if let Some(ws) = self.workspace.as_mut() {
                        if ws.project_id() == change.project_id {
                            self.workspace = None;
                        }
                    }
                    self.announcement = Some("Project access changed".into());
                }
            }
            _ => {}
        }
    }
}
