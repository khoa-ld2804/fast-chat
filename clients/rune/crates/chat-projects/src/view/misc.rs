use super::*;

impl ProjectsState {
    pub fn queue_delete_comment(
        &mut self,
        comment_id: String,
        base_version: i64,
        author_id: String,
    ) {
        let Some(ws) = self.workspace.as_ref() else {
            return;
        };
        let viewer_id = self.viewer_id.as_deref().unwrap_or("");
        if !data_can_delete_comment(&ws.permissions, viewer_id, &author_id) {
            return;
        }
        self.pending_commands
            .push(crate::controller::ProjectsCommand::DeleteComment {
                comment_id,
                base_version,
                client_request_id: crate::version::new_client_request_id(),
            });
    }
}

/// Convenience: does this task show as done (section kind DONE)?
pub fn task_done(task: &Task, ws: &crate::controller::ProjectWorkspace) -> bool {
    is_task_done(task, &ws.view.sections)
}

/// Convenience: priority rank for sorting/labels.
pub fn task_priority_rank(priority: i32) -> u8 {
    priority_order(priority)
}

/// Convenience map: label id → Label for chips.
pub fn label_lookup(labels: &[Label]) -> std::collections::HashMap<&str, &Label> {
    labels.iter().map(|l| (l.id.as_str(), l)).collect()
}

pub(crate) fn stack_key(prefix: &str, id: &str, emit: &mut dyn FnMut(&str)) {
    const CAP: usize = 192;
    let n = prefix.len() + id.len();
    if n <= CAP {
        let mut buf = [0u8; CAP];
        buf[..prefix.len()].copy_from_slice(prefix.as_bytes());
        buf[prefix.len()..n].copy_from_slice(id.as_bytes());
        if let Ok(key) = std::str::from_utf8(&buf[..n]) {
            emit(key);
            return;
        }
    }
    emit(&format!("{prefix}{id}"));
}

pub(crate) fn stack_index_key(prefix: &str, index: usize, emit: &mut dyn FnMut(&str)) {
    let mut digits = [0u8; 20];
    let mut n = 0;
    let mut value = index;
    loop {
        digits[n] = b'0' + (value % 10) as u8;
        n += 1;
        value /= 10;
        if value == 0 {
            break;
        }
    }
    let total = prefix.len() + n;
    let mut buf = [0u8; 64];
    if total <= buf.len() {
        buf[..prefix.len()].copy_from_slice(prefix.as_bytes());
        for i in 0..n {
            buf[prefix.len() + i] = digits[n - 1 - i];
        }
        if let Ok(key) = std::str::from_utf8(&buf[..total]) {
            emit(key);
        }
    }
}
