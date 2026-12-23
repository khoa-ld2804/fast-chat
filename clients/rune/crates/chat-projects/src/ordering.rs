//! Pure ordering/move helpers for board sections and tasks.
//! Mirrors `clients/web/src/core/projects/move.ts`:
//! `MoveTask` takes `target_section_id` + `after_task_id` (empty = first) +
//! `base_version` (docs/13 §5.1).

use std::collections::BTreeMap;

use chat_core::proto::{ProjectSection, SectionKind, Task};
use prost_types::Timestamp;

use crate::rank::{
    RankError, RankedItem, compare_rank, rank_between, rank_for_placement, rebalance_ranks,
};

mod sections;
mod task_moves;

#[cfg(test)]
mod tests;

pub use sections::*;
pub use task_moves::*;
