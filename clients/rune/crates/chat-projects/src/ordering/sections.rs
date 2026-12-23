use super::*;

pub fn initial_section_ranks(section_ids: &[String]) -> BTreeMap<String, String> {
    rebalance_ranks(section_ids).into_iter().collect()
}

/// Plan moving a section after `after_section_id` (empty/None = front).
pub fn plan_section_move(
    sections: &[ProjectSection],
    section_id: &str,
    base_version: i64,
    after_section_id: Option<&str>,
) -> Result<MovePlan, MovePlanError> {
    let section = sections
        .iter()
        .find(|s| s.id == section_id)
        .ok_or(MovePlanError::SectionNotFound)?;
    if section.version != base_version {
        return Err(MovePlanError::VersionConflict {
            current_revision: section.version,
        });
    }
    let after = after_section_id.filter(|s| !s.is_empty());
    let mut ordered: Vec<&ProjectSection> =
        sections.iter().filter(|s| s.id != section_id).collect();
    ordered.sort_by(|a, b| compare_rank(&a.rank, &a.id, &b.rank, &b.id));
    if let Some(after) = after {
        if !ordered.iter().any(|s| s.id == after) {
            return Err(MovePlanError::AnchorNotFound { retryable: true });
        }
        // Moving after itself is a no-op; treat as front-of-self error anchor.
        if after == section_id {
            return Err(MovePlanError::AnchorNotFound { retryable: true });
        }
    }
    let items: Vec<RankedItem> = ordered
        .iter()
        .map(|s| RankedItem {
            id: s.id.clone(),
            rank: s.rank.clone(),
        })
        .collect();
    let (rank, rebalance) = placement_or_rebalance(&items, section_id, after)?;
    let insert_at = match after {
        None => 0,
        Some(a) => items
            .iter()
            .position(|i| i.id == a)
            .map(|i| i + 1)
            .unwrap_or(0),
    };
    let mut seq = items.clone();
    seq.insert(
        insert_at,
        RankedItem {
            id: section_id.to_string(),
            rank: rank.clone(),
        },
    );
    let (rank, rebalance) = if rebalance.is_none()
        && seq.windows(2).any(|w| {
            compare_rank(&w[0].rank, &w[0].id, &w[1].rank, &w[1].id) != std::cmp::Ordering::Less
        }) {
        let rebuilt: BTreeMap<String, String> =
            rebalance_ranks(&seq.iter().map(|i| i.id.clone()).collect::<Vec<_>>())
                .into_iter()
                .collect();
        (
            rebuilt.get(section_id).cloned().unwrap_or(rank),
            Some(rebuilt),
        )
    } else {
        (rank, rebalance)
    };
    Ok(MovePlan {
        rank,
        section_changed: false,
        target_section_kind: section_kind(section),
        rebalance,
        completed_change: None,
    })
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SectionKindChange {
    Ok,
    SectionNotFound,
    LastSectionRequired,
}

/// Each section kind keeps at least one section of that kind.
pub fn check_section_kind_change(
    sections: &[ProjectSection],
    section_id: &str,
    next_kind: SectionKind,
) -> SectionKindChange {
    let Some(section) = sections.iter().find(|s| s.id == section_id) else {
        return SectionKindChange::SectionNotFound;
    };
    let current = section_kind(section);
    if current == next_kind {
        return SectionKindChange::Ok;
    }
    if matches!(
        next_kind,
        SectionKind::Todo | SectionKind::InProgress | SectionKind::Done
    ) {
        let remaining = sections
            .iter()
            .filter(|s| s.id != section_id && section_kind(s) == current)
            .count();
        if remaining == 0 {
            return SectionKindChange::LastSectionRequired;
        }
    }
    SectionKindChange::Ok
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SectionDeleteCheck {
    Ok { needs_target: bool },
    SectionNotFound,
    LastSectionRequired,
    SectionNotEmpty,
    InvalidTargetSection,
}

/// Validate deleting a section: each kind keeps >= 1 section; non-empty
/// sections require a distinct existing `target_section_id` of another section.
pub fn check_section_delete(
    sections: &[ProjectSection],
    tasks: &[Task],
    section_id: &str,
    target_section_id: Option<&str>,
) -> SectionDeleteCheck {
    let Some(section) = sections.iter().find(|s| s.id == section_id) else {
        return SectionDeleteCheck::SectionNotFound;
    };
    let same_kind = sections
        .iter()
        .filter(|s| s.id != section_id && section_kind(s) == section_kind(section))
        .count();
    if same_kind == 0 {
        return SectionDeleteCheck::LastSectionRequired;
    }
    let has_tasks = tasks
        .iter()
        .any(|t| t.section_id == section_id && t.deleted_at.is_none());
    if !has_tasks {
        return SectionDeleteCheck::Ok {
            needs_target: false,
        };
    }
    let Some(target_id) = target_section_id.filter(|s| !s.is_empty()) else {
        return SectionDeleteCheck::SectionNotEmpty;
    };
    if target_id == section_id || !sections.iter().any(|s| s.id == target_id) {
        return SectionDeleteCheck::InvalidTargetSection;
    }
    SectionDeleteCheck::Ok { needs_target: true }
}

pub fn rank_between_for_note() -> Result<String, RankError> {
    rank_between(None, None)
}
