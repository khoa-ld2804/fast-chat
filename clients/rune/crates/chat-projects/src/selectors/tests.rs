use super::*;
use chat_core::proto::ProjectSection;

fn section(id: &str, kind: SectionKind, rank: &str) -> ProjectSection {
    ProjectSection {
        id: id.into(),
        project_id: "p1".into(),
        name: format!("Section {id}"),
        kind: kind as i32,
        rank: rank.into(),
        version: 1,
        ..Default::default()
    }
}

fn task(id: &str, section: &str, rank: &str) -> Task {
    Task {
        id: id.into(),
        project_id: "p1".into(),
        project_key: "OPS".into(),
        section_id: section.into(),
        title: format!("Task {id}"),
        rank: rank.into(),
        version: 1,
        due_date: String::new(),
        ..Default::default()
    }
}

fn fixture() -> (Vec<ProjectSection>, Vec<Task>) {
    let sections = vec![
        section("todo", SectionKind::Todo, "A"),
        section("doing", SectionKind::InProgress, "B"),
        section("done", SectionKind::Done, "C"),
    ];
    let mut t1 = task("1", "todo", "A");
    t1.title = "Fix login bug".into();
    t1.description_markdown = "Auth flow".into();
    t1.assignee_id = "alex".into();
    t1.priority = TaskPriority::High as i32;
    t1.due_date = "2026-12-20".into();
    t1.label_ids = vec!["bug".into(), "web".into()];
    let mut t2 = task("2", "todo", "B");
    t2.title = "Write docs".into();
    t2.priority = TaskPriority::Low as i32;
    t2.due_date = "2026-12-21".into();
    t2.label_ids = vec!["web".into()];
    let mut t3 = task("3", "done", "C");
    t3.title = "Ship v1".into();
    t3.priority = TaskPriority::Urgent as i32;
    t3.updated_at = Some(prost_types::Timestamp {
        seconds: 1000,
        nanos: 0,
    });
    (sections, vec![t1, t2, t3])
}

#[test]
fn due_states_and_labels() {
    let today = "2026-12-21";
    assert_eq!(due_state("", today), DueState::None);
    assert_eq!(due_state("2026-12-20", today), DueState::Overdue);
    assert_eq!(due_state("2026-12-21", today), DueState::Today);
    assert_eq!(due_state("2026-12-24", today), DueState::Soon);
    assert_eq!(due_state("2027-01-05", today), DueState::Later);
    assert_eq!(format_due_label("2026-12-21", today), "Today");
    assert_eq!(format_due_label("2026-12-20", today), "Yesterday");
    assert_eq!(format_due_label("2026-12-18", today), "3d overdue");
    assert_eq!(format_due_label("2026-12-22", today), "Tomorrow");
    assert_eq!(format_due_label("2026-12-28", today), "12/28");
}

#[test]
fn filters_cover_status_assignee_labels_priority_due_and_query() {
    let (sections, tasks) = fixture();
    let label = Label {
        id: "web".into(),
        name: "Web".into(),
        ..Default::default()
    };
    let labels = vec![label];
    let ctx = TaskFilterContext {
        sections: &sections,
        labels: &labels,
        viewer_id: Some("alex"),
        today: "2026-12-21",
    };
    // Default filter = open tasks.
    assert_eq!(filter_tasks(&tasks, &TaskFilter::default(), &ctx).len(), 2);

    let filter = TaskFilter {
        status: StatusFilter::All,
        ..Default::default()
    };
    assert_eq!(filter_tasks(&tasks, &filter, &ctx).len(), 3);

    let filter = TaskFilter {
        assignee: AssigneeFilter::Me,
        ..Default::default()
    };
    assert_eq!(filter_tasks(&tasks, &filter, &ctx).len(), 1);

    let filter = TaskFilter {
        assignee: AssigneeFilter::Unassigned,
        ..Default::default()
    };
    assert_eq!(filter_tasks(&tasks, &filter, &ctx)[0].id, "2");

    let filter = TaskFilter {
        label_ids: vec!["bug".into(), "web".into()],
        ..Default::default()
    };
    assert_eq!(filter_tasks(&tasks, &filter, &ctx)[0].id, "1");

    let filter = TaskFilter {
        priorities: vec![TaskPriority::Low as i32],
        ..Default::default()
    };
    assert_eq!(filter_tasks(&tasks, &filter, &ctx)[0].id, "2");

    let filter = TaskFilter {
        due: DueWindow::Overdue,
        ..Default::default()
    };
    assert_eq!(filter_tasks(&tasks, &filter, &ctx)[0].id, "1");

    let filter = TaskFilter {
        due: DueWindow::Today,
        ..Default::default()
    };
    assert_eq!(filter_tasks(&tasks, &filter, &ctx)[0].id, "2");

    let filter = TaskFilter {
        due: DueWindow::Week,
        ..Default::default()
    };
    assert_eq!(filter_tasks(&tasks, &filter, &ctx).len(), 1);

    let filter = TaskFilter {
        query: "auth flow".into(),
        ..Default::default()
    };
    assert_eq!(filter_tasks(&tasks, &filter, &ctx)[0].id, "1");

    let filter = TaskFilter {
        query: "web".into(),
        ..Default::default()
    };
    assert_eq!(filter_tasks(&tasks, &filter, &ctx).len(), 2);

    let filter = TaskFilter {
        section_kind: Some(SectionKind::Todo),
        ..Default::default()
    };
    assert_eq!(filter_tasks(&tasks, &filter, &ctx).len(), 2);

    let filter = TaskFilter {
        due: DueWindow::None,
        ..Default::default()
    };
    assert!(filter_tasks(&tasks, &filter, &ctx).is_empty());
    assert!(
        TaskFilter {
            query: "x".into(),
            ..Default::default()
        }
        .is_active()
    );
    assert!(!TaskFilter::default().is_active());
}

#[test]
fn sorting_and_board_columns() {
    let (sections, tasks) = fixture();
    let cols = build_board_columns(&sections, &tasks);
    assert_eq!(cols.len(), 3);
    assert_eq!(
        cols[0]
            .tasks
            .iter()
            .map(|t| t.id.as_str())
            .collect::<Vec<_>>(),
        vec!["1", "2"]
    );
    assert_eq!(cols[2].done_count, 1);
    assert_eq!(cols[2].open_count, 0);

    let due = sort_tasks(&tasks, TaskSort::Due as i32);
    assert_eq!(
        due.iter().map(|t| t.id.as_str()).collect::<Vec<_>>(),
        vec!["1", "2", "3"]
    );
    let prio = sort_tasks(&tasks, TaskSort::Priority as i32);
    assert_eq!(
        prio.iter().map(|t| t.id.as_str()).collect::<Vec<_>>(),
        vec!["3", "1", "2"]
    );
    let updated = sort_tasks(&tasks, TaskSort::Updated as i32);
    assert_eq!(updated[0].id, "3");

    let groups = build_list_groups(&sections, &tasks, TaskSort::Board as i32);
    assert_eq!(groups.len(), 2);
    assert_eq!(groups[0].tasks.len(), 2);
    assert_eq!(groups[1].tasks[0].id, "3");
}

#[test]
fn my_tasks_and_project_home_sorting() {
    let (_, mut tasks) = fixture();
    tasks[2].completed_at = Some(prost_types::Timestamp {
        seconds: 5,
        nanos: 0,
    });
    let open = filter_my_tasks(&tasks, StatusFilter::Open);
    assert_eq!(open.len(), 2);
    let completed = filter_my_tasks(&tasks, StatusFilter::Completed);
    assert_eq!(completed.len(), 1);
    assert_eq!(filter_my_tasks(&tasks, StatusFilter::All).len(), 3);

    let projects = vec![
        Project {
            id: "a".into(),
            name: "Archived".into(),
            status: chat_core::proto::ProjectStatus::Archived as i32,
            updated_at: Some(prost_types::Timestamp {
                seconds: 9999,
                nanos: 0,
            }),
            ..Default::default()
        },
        Project {
            id: "b".into(),
            name: "Older".into(),
            status: chat_core::proto::ProjectStatus::Active as i32,
            updated_at: Some(prost_types::Timestamp {
                seconds: 10,
                nanos: 0,
            }),
            ..Default::default()
        },
        Project {
            id: "c".into(),
            name: "Newer".into(),
            status: chat_core::proto::ProjectStatus::Active as i32,
            updated_at: Some(prost_types::Timestamp {
                seconds: 20,
                nanos: 0,
            }),
            ..Default::default()
        },
    ];
    let sorted = sort_projects_for_home(&projects);
    assert_eq!(
        sorted.iter().map(|p| p.id.as_str()).collect::<Vec<_>>(),
        vec!["c", "b", "a"]
    );
}

#[test]
fn query_round_trip() {
    let parsed = parse_project_query(
        "?view=list&task=task%201&q=fix+bug&assignee=me&label=bug,web&priority=high,urgent&kind=in_progress&due=week&status=all&sort=due",
    );
    assert_eq!(parsed.view, ProjectViewKind::List);
    assert_eq!(parsed.task_id.as_deref(), Some("task 1"));
    assert_eq!(parsed.filter.query, "fix bug");
    assert_eq!(parsed.filter.assignee, AssigneeFilter::Me);
    assert_eq!(parsed.filter.label_ids, vec!["bug", "web"]);
    assert_eq!(
        parsed.filter.priorities,
        vec![TaskPriority::High as i32, TaskPriority::Urgent as i32]
    );
    assert_eq!(parsed.filter.section_kind, Some(SectionKind::InProgress));
    assert_eq!(parsed.filter.due, DueWindow::Week);
    assert_eq!(parsed.filter.status, StatusFilter::All);
    assert_eq!(task_sort(parsed.sort), TaskSort::Due);
    let encoded = build_project_query(&parsed);
    let again = parse_project_query(&encoded);
    assert_eq!(again, parsed);
    // Unknown view falls back to board.
    assert_eq!(
        parse_project_query("?view=nope").view,
        ProjectViewKind::Board
    );
}

#[test]
fn notification_grouping_and_unread() {
    let today = "2026-12-21";
    let make = |id: &str, day: i64, read: bool| Notification {
        id: id.into(),
        created_at: Some(prost_types::Timestamp {
            seconds: day * 86_400,
            nanos: 0,
        }),
        read_at: if read {
            Some(prost_types::Timestamp::default())
        } else {
            None
        },
        ..Default::default()
    };
    // 2026-12-21 is 19043 days from epoch; 2026-12-20 is 19042.
    let base = days_from_civil(2026, 12, 21);
    let items = vec![make("a", base, false), make("b", base - 1, true)];
    assert_eq!(unread_count(&items), 1);
    let groups = group_notifications_by_day(&items, today);
    assert_eq!(groups.len(), 2);
    assert_eq!(groups[0].label, "Today");
    assert_eq!(groups[1].label, "Yesterday");
}

#[test]
fn merge_tasks_prefers_higher_version_and_dedupes() {
    let (_, tasks) = fixture();
    let mut newer = tasks[0].clone();
    newer.version = 5;
    newer.title = "New title".into();
    let merged = merge_tasks(&tasks, &[newer.clone(), tasks[0].clone()]);
    assert_eq!(merged.len(), 3);
    let found = merged.iter().find(|t| t.id == "1").unwrap();
    assert_eq!(found.version, 5);
    assert_eq!(found.title, "New title");
}
