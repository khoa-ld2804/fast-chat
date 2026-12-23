//! ProjectEvent sequencing, reducers and notification helpers.
//! Mirrors `clients/web/src/core/projects/events.ts` and docs/13 §3.6/§7.1-7.3.
//! Events carry strictly contiguous per-project `seq`; gaps buffer until
//! `SyncProject` fills them.

mod notifications;
mod reducers;
mod sequencer;
#[cfg(test)]
mod tests;

pub use notifications::{
    event_sent_ms, is_project_event_channel, notification_summary_reducer, project_event_channel,
};
pub use reducers::{
    apply_comment_event, apply_project_event_to_detail, apply_project_event_to_tasks,
    apply_project_event_to_view, apply_project_snapshot, merge_comment_pages, sort_comments,
};
pub use sequencer::{
    MAX_SEQUENCER_BUFFER, ProjectEventSequencer, SequencerIngest, event_touches_comment,
    event_touches_structure, event_touches_task, event_type,
};
