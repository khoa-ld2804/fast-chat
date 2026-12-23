use super::*;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OrderedTaskMove {
    pub task_id: String,
    pub target_section_id: String,
    /// `None` = front of target section.
    pub after_task_id: Option<String>,
    pub base_version: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MovePlanError {
    TaskNotFound,
    SectionNotFound,
    AnchorNotFound { retryable: bool },
    VersionConflict { current_revision: i64 },
    RankOverflow,
}

impl MovePlanError {
    pub fn reason(&self) -> &'static str {
        match self {
            MovePlanError::TaskNotFound => "task_not_found",
            MovePlanError::SectionNotFound => "section_not_found",
            MovePlanError::AnchorNotFound { .. } => "anchor_not_found",
            MovePlanError::VersionConflict { .. } => "version_conflict",
            MovePlanError::RankOverflow => "rank_overflow",
        }
    }

    pub fn is_retryable(&self) -> bool {
        matches!(self, MovePlanError::AnchorNotFound { retryable: true })
    }

    pub fn current_revision(&self) -> Option<i64> {
        match self {
            MovePlanError::VersionConflict { current_revision } => Some(*current_revision),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CompletionChange {
    Completed,
    Reopened,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MovePlan {
    pub rank: String,
    pub section_changed: bool,
    pub target_section_kind: SectionKind,
    /// Present when dense rank strings forced a deterministic rewrite.
    pub rebalance: Option<BTreeMap<String, String>>,
    pub completed_change: Option<CompletionChange>,
}

pub fn section_kind(section: &ProjectSection) -> SectionKind {
    SectionKind::try_from(section.kind).unwrap_or(SectionKind::Unspecified)
}

pub fn completion_change(
    previous_section_id: &str,
    target: &ProjectSection,
    sections: &[ProjectSection],
) -> Option<CompletionChange> {
    let previous = sections.iter().find(|s| s.id == previous_section_id);
    let was_done = previous
        .map(|s| section_kind(s) == SectionKind::Done)
        .unwrap_or(false);
    let is_done = section_kind(target) == SectionKind::Done;
    match (was_done, is_done) {
        (false, true) => Some(CompletionChange::Completed),
        (true, false) => Some(CompletionChange::Reopened),
        _ => None,
    }
}

pub(super) fn placement_or_rebalance(
    ordered: &[RankedItem],
    task_id: &str,
    after_task_id: Option<&str>,
) -> Result<(String, Option<BTreeMap<String, String>>), MovePlanError> {
    match rank_for_placement(ordered, task_id, after_task_id) {
        Ok(Some(rank)) => Ok((rank, None)),
        Ok(None) => Err(MovePlanError::AnchorNotFound { retryable: true }),
        Err(RankError::TooLong) => {
            // Deterministic rewrite of the target section order including the
            // moved task at its requested position.
            let mut ids: Vec<String> = ordered
                .iter()
                .filter(|i| i.id != task_id)
                .map(|i| i.id.clone())
                .collect();
            let insert_at = match after_task_id {
                None => 0,
                Some(after) => ids
                    .iter()
                    .position(|id| id == after)
                    .map(|i| i + 1)
                    .ok_or(MovePlanError::AnchorNotFound { retryable: true })?,
            };
            ids.insert(insert_at, task_id.to_string());
            let ranks = rebalance_ranks(&ids);
            let rebalance: BTreeMap<String, String> = ranks.iter().cloned().collect();
            let rank = rebalance
                .get(task_id)
                .cloned()
                .ok_or(MovePlanError::RankOverflow)?;
            Ok((rank, Some(rebalance)))
        }
        Err(_) => Err(MovePlanError::RankOverflow),
    }
}

pub fn plan_task_move(
    tasks: &[Task],
    sections: &[ProjectSection],
    mv: &OrderedTaskMove,
) -> Result<MovePlan, MovePlanError> {
    let task = tasks
        .iter()
        .find(|t| t.id == mv.task_id && t.deleted_at.is_none())
        .ok_or(MovePlanError::TaskNotFound)?;
    let target = sections
        .iter()
        .find(|s| s.id == mv.target_section_id)
        .ok_or(MovePlanError::SectionNotFound)?;
    if task.version != mv.base_version {
        return Err(MovePlanError::VersionConflict {
            current_revision: task.version,
        });
    }
    let mut section_tasks: Vec<&Task> = tasks
        .iter()
        .filter(|t| t.section_id == target.id && t.deleted_at.is_none() && t.id != task.id)
        .collect();
    section_tasks.sort_by(|a, b| compare_rank(&a.rank, &a.id, &b.rank, &b.id));
    if let Some(after) = mv.after_task_id.as_deref() {
        if !after.is_empty() && !section_tasks.iter().any(|t| t.id == after) {
            return Err(MovePlanError::AnchorNotFound { retryable: true });
        }
    }
    let ordered: Vec<RankedItem> = section_tasks
        .iter()
        .map(|t| RankedItem {
            id: t.id.clone(),
            rank: t.rank.clone(),
        })
        .collect();
    let after = mv.after_task_id.as_deref().filter(|s| !s.is_empty());
    let (rank, rebalance) = placement_or_rebalance(&ordered, &mv.task_id, after)?;
    // Check that the new rank fits between its neighbors if no rebalance happened.
    if rebalance.is_none() {
        let mut seq = ordered.clone();
        let pos = match after {
            None => 0,
            Some(a) => seq
                .iter()
                .position(|i| i.id == a)
                .map(|i| i + 1)
                .unwrap_or(0),
        };
        seq.insert(
            pos,
            RankedItem {
                id: mv.task_id.clone(),
                rank: rank.clone(),
            },
        );
        if seq.windows(2).any(|w| {
            compare_rank(&w[0].rank, &w[0].id, &w[1].rank, &w[1].id) != std::cmp::Ordering::Less
        }) {
            let ranks = rebalance_ranks(&seq.iter().map(|i| i.id.clone()).collect::<Vec<_>>());
            let rebalance: BTreeMap<String, String> = ranks.iter().cloned().collect();
            let new_rank = rebalance.get(&mv.task_id).cloned().unwrap_or(rank);
            return Ok(MovePlan {
                rank: new_rank,
                section_changed: task.section_id != target.id,
                target_section_kind: section_kind(target),
                rebalance: Some(rebalance),
                completed_change: completion_change(&task.section_id, target, sections),
            });
        }
    }
    Ok(MovePlan {
        rank,
        section_changed: task.section_id != target.id,
        target_section_kind: section_kind(target),
        rebalance,
        completed_change: completion_change(&task.section_id, target, sections),
    })
}

/// Apply a move plan optimistically to a task list.
pub fn apply_task_move(
    tasks: &[Task],
    mv: &OrderedTaskMove,
    plan: &MovePlan,
    now: Timestamp,
) -> Vec<Task> {
    tasks
        .iter()
        .map(|task| {
            if task.id == mv.task_id {
                let mut next = task.clone();
                next.section_id = mv.target_section_id.clone();
                next.rank = plan.rank.clone();
                next.version = task.version + 1;
                next.updated_at = Some(now);
                next.completed_at = match plan.completed_change {
                    Some(CompletionChange::Completed) => Some(now),
                    Some(CompletionChange::Reopened) => None,
                    None => task.completed_at,
                };
                next
            } else if let Some(rank) = plan.rebalance.as_ref().and_then(|r| r.get(&task.id)) {
                let mut next = task.clone();
                next.rank = rank.clone();
                next
            } else {
                task.clone()
            }
        })
        .collect()
}
