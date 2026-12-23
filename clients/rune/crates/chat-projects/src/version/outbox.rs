use std::collections::BTreeMap;

use super::error::ProjectError;
use super::ids::CLIENT_REQUEST_ID_MAX;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OutboxPayload {
    UpdateProject {
        name: Option<String>,
        description_markdown: Option<String>,
        visibility: Option<i32>,
        lead_id: Option<String>,
    },
    UpdateTask {
        title: Option<String>,
        description_markdown: Option<String>,
        assignee_id: Option<String>,
        clear_assignee: bool,
        priority: Option<i32>,
        due_date: Option<String>,
        clear_due_date: bool,
        label_ids: Vec<String>,
        clear_labels: bool,
    },
    MoveTask {
        target_section_id: String,
        after_task_id: String,
    },
    MoveSection {
        after_section_id: String,
    },
    CreateTaskComment {
        body_markdown: String,
        client_comment_id: String,
    },
    Generic {
        fields: BTreeMap<String, String>,
    },
}

impl OutboxPayload {
    /// Last-wins merge for queued edits to the same entity.
    pub fn merge(self, next: OutboxPayload) -> OutboxPayload {
        match (self, next) {
            (
                OutboxPayload::UpdateTask {
                    mut title,
                    mut description_markdown,
                    mut assignee_id,
                    mut clear_assignee,
                    mut priority,
                    mut due_date,
                    mut clear_due_date,
                    mut label_ids,
                    mut clear_labels,
                },
                OutboxPayload::UpdateTask {
                    title: n_title,
                    description_markdown: n_desc,
                    assignee_id: n_assignee,
                    clear_assignee: n_clear_assignee,
                    priority: n_priority,
                    due_date: n_due,
                    clear_due_date: n_clear_due,
                    label_ids: n_labels,
                    clear_labels: n_clear_labels,
                },
            ) => {
                if n_title.is_some() {
                    title = n_title;
                }
                if n_desc.is_some() {
                    description_markdown = n_desc;
                }
                if n_clear_assignee {
                    assignee_id = None;
                    clear_assignee = true;
                } else if n_assignee.is_some() {
                    assignee_id = n_assignee;
                    clear_assignee = false;
                }
                if n_priority.is_some() {
                    priority = n_priority;
                }
                if n_clear_due {
                    due_date = None;
                    clear_due_date = true;
                } else if n_due.is_some() {
                    due_date = n_due;
                    clear_due_date = false;
                }
                if !n_labels.is_empty() || n_clear_labels {
                    label_ids = n_labels;
                    clear_labels = n_clear_labels;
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
                }
            }
            (
                OutboxPayload::UpdateProject {
                    name: mut a_name,
                    description_markdown: mut a_desc,
                    visibility: mut a_vis,
                    lead_id: mut a_lead,
                },
                OutboxPayload::UpdateProject {
                    name,
                    description_markdown,
                    visibility,
                    lead_id,
                },
            ) => {
                if name.is_some() {
                    a_name = name;
                }
                if description_markdown.is_some() {
                    a_desc = description_markdown;
                }
                if visibility.is_some() {
                    a_vis = visibility;
                }
                if lead_id.is_some() {
                    a_lead = lead_id;
                }
                OutboxPayload::UpdateProject {
                    name: a_name,
                    description_markdown: a_desc,
                    visibility: a_vis,
                    lead_id: a_lead,
                }
            }
            (OutboxPayload::Generic { mut fields }, OutboxPayload::Generic { fields: more }) => {
                fields.extend(more);
                OutboxPayload::Generic { fields }
            }
            (_, next) => next,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OutboxEntry {
    /// Entity key, e.g. `task:t1`.
    pub key: String,
    /// Stable idempotency key (`client_request_id`) — reused on retry.
    pub request_id: String,
    pub payload: OutboxPayload,
    pub base_version: Option<i64>,
    pub created_at_ms: i64,
    pub attempts: u32,
    pub in_flight: bool,
}

impl OutboxEntry {
    pub fn new(
        key: impl Into<String>,
        request_id: impl Into<String>,
        payload: OutboxPayload,
        base_version: Option<i64>,
        created_at_ms: i64,
    ) -> Self {
        Self {
            key: key.into(),
            request_id: request_id.into(),
            payload,
            base_version,
            created_at_ms,
            attempts: 0,
            in_flight: false,
        }
    }

    pub fn next_retry_delay_ms(&self) -> u64 {
        let exp = self.attempts.saturating_sub(1).min(5);
        250u64.saturating_mul(1u64 << exp).min(8_000)
    }

    pub fn is_idempotent_key_valid(&self) -> bool {
        let len = self.request_id.len();
        (1..=CLIENT_REQUEST_ID_MAX).contains(&len)
            && self
                .request_id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    }
}

/// Per-entity operation queue: at most one in-flight mutation per entity key.
/// Same-kind queued task updates may coalesce into the tail entry with last
/// wins for fields; cross-kind operations (move + update) are always kept as
/// distinct ordered operations. A coalesced entry adopts the newer request id
/// and base version.
pub fn enqueue_outbox(entries: &[OutboxEntry], next: OutboxEntry) -> Vec<OutboxEntry> {
    let Some(last_index) = entries.iter().rposition(|e| e.key == next.key) else {
        let mut out = entries.to_vec();
        out.push(next);
        return out;
    };
    let existing = &entries[last_index];
    let can_coalesce = !existing.in_flight
        && matches!(
            (&existing.payload, &next.payload),
            (
                OutboxPayload::UpdateTask { .. },
                OutboxPayload::UpdateTask { .. }
            )
        );
    if !can_coalesce {
        let mut out = entries.to_vec();
        out.push(next);
        return out;
    }
    let merged = OutboxEntry {
        key: next.key,
        request_id: next.request_id,
        payload: existing.payload.clone().merge(next.payload),
        base_version: existing.base_version.or(next.base_version),
        created_at_ms: existing.created_at_ms,
        attempts: existing.attempts,
        in_flight: false,
    };
    let mut out = entries.to_vec();
    out[last_index] = merged;
    out
}

/// Mark the first queued entry for `key` in-flight (assigning a fresh stable
/// request id if empty) and return its index. Operations for one key are
/// serialized: no second entry for the same key may become in-flight.
pub fn mark_outbox_in_flight(
    entries: &mut [OutboxEntry],
    key: &str,
    request_id: &str,
) -> Option<usize> {
    if entries.iter().any(|e| e.key == key && e.in_flight) {
        return None;
    }
    let index = entries.iter().position(|e| e.key == key)?;
    entries[index].in_flight = true;
    entries[index].attempts += 1;
    if entries[index].request_id.is_empty() {
        entries[index].request_id = request_id.to_string();
    }
    Some(index)
}

/// Drop an entry after a successful ack (idempotent replay safe).
pub fn complete_outbox(entries: &mut Vec<OutboxEntry>, index: usize) -> Option<OutboxEntry> {
    if index < entries.len() {
        Some(entries.remove(index))
    } else {
        None
    }
}

/// Handle a failed attempt: non-retryable conflicts drop/rollback, retryable
/// errors keep the same request id and reset in_flight for replay.
pub fn fail_outbox(entries: &mut [OutboxEntry], index: usize, error: &ProjectError) -> FailAction {
    if index >= entries.len() {
        return FailAction::Drop;
    }
    let entry = &mut entries[index];
    entry.in_flight = false;
    if error.is_version_conflict() || error.needs_sync() {
        entry.attempts = entry.attempts.max(1);
        FailAction::Reconcile
    } else if error.is_retryable() {
        FailAction::Retry {
            delay_ms: entry.next_retry_delay_ms(),
        }
    } else {
        FailAction::Drop
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FailAction {
    Retry { delay_ms: u64 },
    Reconcile,
    Drop,
}
