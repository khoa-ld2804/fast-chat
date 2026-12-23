use std::collections::BTreeMap;

use chat_core::proto::{ProjectEvent, ProjectEventType};

pub const MAX_SEQUENCER_BUFFER: usize = 256;

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct SequencerIngest {
    /// Events safe to apply now, in seq order.
    pub apply: Vec<ProjectEvent>,
    /// True when a seq gap is pending (caller should SyncProject).
    pub gap: bool,
    /// Duplicate/stale event ignored.
    pub duplicate: bool,
}

#[derive(Debug, Clone)]
pub struct ProjectEventSequencer {
    project_id: String,
    last_seq: i64,
    buffer: BTreeMap<i64, ProjectEvent>,
    gap_detected: bool,
}

impl ProjectEventSequencer {
    pub fn new(project_id: impl Into<String>, initial_seq: i64) -> Self {
        Self {
            project_id: project_id.into(),
            last_seq: initial_seq,
            buffer: BTreeMap::new(),
            gap_detected: false,
        }
    }

    pub fn seq(&self) -> i64 {
        self.last_seq
    }

    pub fn has_gap(&self) -> bool {
        self.gap_detected
    }

    pub fn pending_count(&self) -> usize {
        self.buffer.len()
    }

    pub fn project_id(&self) -> &str {
        &self.project_id
    }

    /// Reset after a full snapshot / SyncProject fill (events before `seq`
    /// are no longer relevant).
    pub fn reset(&mut self, seq: i64) {
        self.last_seq = seq;
        self.buffer.clear();
        self.gap_detected = false;
    }

    /// Reset the cursor to `seq` but retain buffered events newer than the
    /// snapshot so a live gap event is never silently discarded.
    pub fn reset_after(&mut self, seq: i64) {
        self.last_seq = seq;
        self.buffer.retain(|buffered_seq, _| *buffered_seq > seq);
        self.gap_detected = !self.buffer.is_empty();
    }

    pub fn ingest(&mut self, event: ProjectEvent) -> SequencerIngest {
        if event.project_id != self.project_id {
            return SequencerIngest {
                apply: Vec::new(),
                gap: false,
                duplicate: true,
            };
        }
        if event.seq <= self.last_seq {
            return SequencerIngest {
                apply: Vec::new(),
                gap: false,
                duplicate: true,
            };
        }
        if event.seq == self.last_seq + 1 {
            self.last_seq = event.seq;
            let mut apply = vec![event];
            while let Some(next) = self.buffer.remove(&(self.last_seq + 1)) {
                self.last_seq = next.seq;
                apply.push(next);
            }
            if self.buffer.is_empty() {
                self.gap_detected = false;
            }
            return SequencerIngest {
                apply,
                gap: self.gap_detected,
                duplicate: false,
            };
        }
        // Future event: buffer, signal gap.
        if self.buffer.len() >= MAX_SEQUENCER_BUFFER {
            let oldest = *self.buffer.keys().next().unwrap();
            self.buffer.remove(&oldest);
        }
        self.buffer.insert(event.seq, event);
        self.gap_detected = true;
        SequencerIngest {
            apply: Vec::new(),
            gap: true,
            duplicate: false,
        }
    }

    /// Ingest a SyncProject page, applying contiguous events and advancing
    /// the cursor. Returns events to apply.
    pub fn ingest_sync(
        &mut self,
        events: Vec<ProjectEvent>,
        full_snapshot: bool,
        next_seq: i64,
    ) -> Vec<ProjectEvent> {
        if full_snapshot {
            self.reset_after(next_seq);
            return Vec::new();
        }
        let mut apply = Vec::new();
        for event in events {
            let out = self.ingest(event);
            apply.extend(out.apply);
        }
        // Never trust `next_seq` to jump the cursor past a gap: only events
        // actually ingested contiguously advance `last_seq`.
        apply
    }

    /// After a gap-fill page: if no further gap, drain buffered contiguous events.
    pub fn drain_ready(&mut self) -> Vec<ProjectEvent> {
        let mut apply = Vec::new();
        while let Some(next) = self.buffer.remove(&(self.last_seq + 1)) {
            self.last_seq = next.seq;
            apply.push(next);
        }
        if self.buffer.is_empty() {
            self.gap_detected = false;
        }
        apply
    }
}

pub fn event_type(event: &ProjectEvent) -> ProjectEventType {
    ProjectEventType::try_from(event.r#type).unwrap_or(ProjectEventType::Unspecified)
}

pub fn event_touches_task(event: &ProjectEvent) -> bool {
    matches!(
        event_type(event),
        ProjectEventType::TaskCreated
            | ProjectEventType::TaskUpdated
            | ProjectEventType::TaskMoved
            | ProjectEventType::TaskDeleted
    )
}

pub fn event_touches_comment(event: &ProjectEvent) -> bool {
    matches!(
        event_type(event),
        ProjectEventType::CommentCreated
            | ProjectEventType::CommentUpdated
            | ProjectEventType::CommentDeleted
    )
}

pub fn event_touches_structure(event: &ProjectEvent) -> bool {
    matches!(
        event_type(event),
        ProjectEventType::ProjectUpdated
            | ProjectEventType::ProjectDeleted
            | ProjectEventType::SectionCreated
            | ProjectEventType::SectionUpdated
            | ProjectEventType::SectionDeleted
            | ProjectEventType::LabelCreated
            | ProjectEventType::LabelUpdated
            | ProjectEventType::LabelDeleted
    )
}
