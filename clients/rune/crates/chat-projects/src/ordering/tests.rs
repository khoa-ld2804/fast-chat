use super::*;

fn section(id: &str, kind: SectionKind, rank: &str) -> ProjectSection {
    ProjectSection {
        id: id.into(),
        project_id: "p1".into(),
        name: id.into(),
        kind: kind as i32,
        rank: rank.into(),
        version: 1,
        ..Default::default()
    }
}

fn task(id: &str, section_id: &str, rank: &str, version: i64) -> Task {
    Task {
        id: id.into(),
        project_id: "p1".into(),
        project_key: "OPS".into(),
        section_id: section_id.into(),
        title: id.into(),
        rank: rank.into(),
        version,
        ..Default::default()
    }
}

fn sections() -> Vec<ProjectSection> {
    vec![
        section("todo", SectionKind::Todo, "A"),
        section("doing", SectionKind::InProgress, "B"),
        section("done", SectionKind::Done, "C"),
    ]
}

#[test]
fn move_requires_matching_base_version() {
    let tasks = vec![task("t1", "todo", "A", 3)];
    let mv = OrderedTaskMove {
        task_id: "t1".into(),
        target_section_id: "doing".into(),
        after_task_id: None,
        base_version: 2,
    };
    assert_eq!(
        plan_task_move(&tasks, &sections(), &mv),
        Err(MovePlanError::VersionConflict {
            current_revision: 3
        })
    );
    let mv = OrderedTaskMove {
        base_version: 3,
        ..mv
    };
    let plan = plan_task_move(&tasks, &sections(), &mv).unwrap();
    assert!(plan.section_changed);
    assert_eq!(plan.completed_change, None);
    assert!(crate::rank::is_valid_rank(&plan.rank));
}

#[test]
fn moving_into_done_completes_and_out_reopens() {
    let tasks = vec![task("t1", "todo", "A", 1)];
    let mv = OrderedTaskMove {
        task_id: "t1".into(),
        target_section_id: "done".into(),
        after_task_id: None,
        base_version: 1,
    };
    let plan = plan_task_move(&tasks, &sections(), &mv).unwrap();
    assert_eq!(plan.completed_change, Some(CompletionChange::Completed));
    let now = Timestamp {
        seconds: 10,
        nanos: 0,
    };
    let next = apply_task_move(&tasks, &mv, &plan, now);
    assert_eq!(next[0].section_id, "done");
    assert_eq!(next[0].version, 2);
    assert_eq!(next[0].completed_at, Some(now));
    let back = OrderedTaskMove {
        task_id: "t1".into(),
        target_section_id: "todo".into(),
        after_task_id: None,
        base_version: 2,
    };
    let plan_back = plan_task_move(&next, &sections(), &back).unwrap();
    assert_eq!(plan_back.completed_change, Some(CompletionChange::Reopened));
    let reopened = apply_task_move(
        &next,
        &back,
        &plan_back,
        Timestamp {
            seconds: 20,
            nanos: 0,
        },
    );
    assert!(reopened[0].completed_at.is_none());
}

#[test]
fn anchor_missing_is_retryable_and_order_is_respected() {
    let tasks = vec![
        task("a", "todo", "A", 1),
        task("b", "todo", "B", 1),
        task("c", "todo", "C", 1),
    ];
    let mv = OrderedTaskMove {
        task_id: "a".into(),
        target_section_id: "todo".into(),
        after_task_id: Some("b".into()),
        base_version: 1,
    };
    let plan = plan_task_move(&tasks, &sections(), &mv).unwrap();
    assert!(plan.rank.as_str() > "B" && plan.rank.as_str() < "C");
    assert!(!plan.section_changed);
    let bad = OrderedTaskMove {
        after_task_id: Some("ghost".into()),
        ..mv
    };
    assert_eq!(
        plan_task_move(&tasks, &sections(), &bad)
            .unwrap_err()
            .reason(),
        "anchor_not_found"
    );
    assert!(
        plan_task_move(&tasks, &sections(), &bad)
            .unwrap_err()
            .is_retryable()
    );
}

#[test]
fn dense_ranks_trigger_rebalance() {
    // Two valid 255-byte ranks sharing a 254-byte prefix: inserting
    // between them would need 256 bytes, so the planner must rebalance.
    let prefix = "V".repeat(254);
    let dense_a = format!("{prefix}1");
    let dense_b = format!("{prefix}2");
    assert_eq!(dense_a.len(), 255);
    let mut tasks = vec![
        task("a", "todo", &dense_a, 1),
        task("b", "todo", &dense_b, 1),
        task("m", "doing", "B", 1),
    ];
    tasks[2].rank = "B".into();
    let mv = OrderedTaskMove {
        task_id: "m".into(),
        target_section_id: "todo".into(),
        after_task_id: Some("a".into()),
        base_version: 1,
    };
    let plan = plan_task_move(&tasks, &sections(), &mv).unwrap();
    let rebalance = plan.rebalance.expect("dense ranks should rebalance");
    assert_eq!(rebalance.len(), 3);
    let mut ranks: Vec<&String> = rebalance.values().collect();
    ranks.sort();
    assert!(crate::rank::ranks_are_ordered(
        &ranks.iter().map(|s| s.to_string()).collect::<Vec<_>>()
    ));
    assert_eq!(
        rebalance.get("m").map(String::as_str),
        Some(plan.rank.as_str())
    );
    assert!(rebalance["a"] < rebalance["m"] && rebalance["m"] < rebalance["b"]);
}

#[test]
fn section_kind_and_delete_invariants() {
    let secs = sections();
    assert_eq!(
        check_section_kind_change(&secs, "done", SectionKind::Todo),
        SectionKindChange::LastSectionRequired
    );
    assert_eq!(
        check_section_kind_change(&secs, "doing", SectionKind::Todo),
        SectionKindChange::LastSectionRequired
    );
    let mut two = secs.clone();
    two.push(section("doing2", SectionKind::InProgress, "D"));
    assert_eq!(
        check_section_kind_change(&two, "doing", SectionKind::Todo),
        SectionKindChange::Ok
    );
    let tasks = vec![task("t", "todo", "A", 1)];
    let mut with_second_todo = secs.clone();
    with_second_todo.push(section("todo2", SectionKind::Todo, "D"));
    assert_eq!(
        check_section_delete(&secs, &tasks, "todo", None),
        SectionDeleteCheck::LastSectionRequired
    );
    assert_eq!(
        check_section_delete(&with_second_todo, &tasks, "todo", None),
        SectionDeleteCheck::SectionNotEmpty
    );
    assert_eq!(
        check_section_delete(&with_second_todo, &tasks, "todo", Some("doing")),
        SectionDeleteCheck::Ok { needs_target: true }
    );
    assert_eq!(
        check_section_delete(&with_second_todo, &tasks, "todo", Some("todo")),
        SectionDeleteCheck::InvalidTargetSection
    );
    assert_eq!(
        check_section_delete(&secs, &tasks, "done", None),
        SectionDeleteCheck::LastSectionRequired
    );
    assert_eq!(
        check_section_delete(&secs, &tasks, "doing", None),
        SectionDeleteCheck::LastSectionRequired
    );
    assert_eq!(
        check_section_delete(&two, &tasks, "doing", None),
        SectionDeleteCheck::Ok {
            needs_target: false
        }
    );
}

#[test]
fn section_move_orders_and_checks_version() {
    let secs = sections();
    let plan = plan_section_move(&secs, "done", 1, None).unwrap();
    assert!(plan.rank.as_str() < "A");
    assert!(plan_section_move(&secs, "done", 9, None).is_err());
    let plan = plan_section_move(&secs, "todo", 1, Some("doing")).unwrap();
    assert!(plan.rank.as_str() > "B" && plan.rank.as_str() < "C");
}
