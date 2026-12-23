use super::*;

use chat_core::proto::{
    LabelDeleted, NotificationSummary, Project, ProjectEvent, ProjectEventType, ProjectSection,
    ProjectView, SectionDeleted, Task, TaskComment, TaskDeleted, TaskDetail, project_event,
};
use prost_types::Timestamp;

fn view(seq: i64) -> ProjectView {
    ProjectView {
        project: Some(Project {
            id: "p1".into(),
            workspace_id: "w1".into(),
            key: "OPS".into(),
            name: "Ops".into(),
            activity_seq: seq,
            version: 1,
            caller_permissions: 7,
            open_task_count: 0,
            member_count: 1,
            ..Default::default()
        }),
        caller_permissions: 7,
        activity_seq: seq,
        ..Default::default()
    }
}

fn event(
    seq: i64,
    kind: ProjectEventType,
    payload: Option<project_event::Payload>,
) -> ProjectEvent {
    ProjectEvent {
        version: 1,
        project_id: "p1".into(),
        seq,
        r#type: kind as i32,
        sent_at_ms: 1000,
        payload,
    }
}

fn task(id: &str, section: &str, version: i64) -> Task {
    Task {
        id: id.into(),
        project_id: "p1".into(),
        section_id: section.into(),
        title: id.into(),
        version,
        ..Default::default()
    }
}

#[test]
fn sequencer_applies_contiguous_ignores_dupes_and_buffers_gaps() {
    let mut seq = ProjectEventSequencer::new("p1", 0);
    let e1 = seq.ingest(event(1, ProjectEventType::TaskCreated, None));
    assert_eq!(e1.apply.len(), 1);
    assert_eq!(seq.seq(), 1);
    let dup = seq.ingest(event(1, ProjectEventType::TaskCreated, None));
    assert!(dup.duplicate && dup.apply.is_empty());
    let future = seq.ingest(event(3, ProjectEventType::TaskCreated, None));
    assert!(future.gap && future.apply.is_empty());
    assert_eq!(seq.pending_count(), 1);
    assert!(seq.has_gap());
    let fill = seq.ingest(event(2, ProjectEventType::TaskCreated, None));
    assert!(!fill.gap);
    assert_eq!(
        fill.apply.iter().map(|e| e.seq).collect::<Vec<_>>(),
        vec![2, 3]
    );
    assert_eq!(seq.seq(), 3);
    assert_eq!(seq.pending_count(), 0);
    // Other project ignored.
    let mut other = event(4, ProjectEventType::TaskCreated, None);
    other.project_id = "p2".into();
    assert!(seq.ingest(other).duplicate);
    // Reset clears buffer and cursor.
    seq.ingest(event(10, ProjectEventType::TaskCreated, None));
    seq.reset(10);
    assert!(!seq.has_gap() && seq.seq() == 10);
}

#[test]
fn view_reducer_updates_sections_labels_and_project() {
    let v = view(0);
    let section = ProjectSection {
        id: "s1".into(),
        project_id: "p1".into(),
        name: "Todo".into(),
        kind: 1,
        rank: "A".into(),
        version: 1,
        ..Default::default()
    };
    let after = apply_project_event_to_view(
        &v,
        &event(
            1,
            ProjectEventType::SectionCreated,
            Some(project_event::Payload::Section(section.clone())),
        ),
    );
    assert_eq!(after.sections.len(), 1);
    assert_eq!(after.activity_seq, 1);

    let label = chat_core::proto::Label {
        id: "l1".into(),
        name: "Bug".into(),
        ..Default::default()
    };
    let after = apply_project_event_to_view(
        &after,
        &event(
            2,
            ProjectEventType::LabelCreated,
            Some(project_event::Payload::Label(label)),
        ),
    );
    assert_eq!(after.labels.len(), 1);

    let after = apply_project_event_to_view(
        &after,
        &event(
            3,
            ProjectEventType::LabelDeleted,
            Some(project_event::Payload::LabelDeleted(LabelDeleted {
                id: "l1".into(),
                project_id: "p1".into(),
                version: 2,
            })),
        ),
    );
    assert!(after.labels.is_empty());
    assert_eq!(after.activity_seq, 3);

    let after = apply_project_event_to_view(
        &after,
        &event(
            4,
            ProjectEventType::SectionDeleted,
            Some(project_event::Payload::SectionDeleted(SectionDeleted {
                id: "s1".into(),
                project_id: "p1".into(),
                version: 2,
                target_section_id: String::new(),
            })),
        ),
    );
    assert!(after.sections.is_empty());

    let updated_project = Project {
        id: "p1".into(),
        name: "Renamed".into(),
        activity_seq: 5,
        open_task_count: 4,
        ..v.project.clone().unwrap()
    };
    let after = apply_project_event_to_view(
        &after,
        &event(
            5,
            ProjectEventType::ProjectUpdated,
            Some(project_event::Payload::Project(updated_project)),
        ),
    );
    {
        let p = after.project.as_ref().unwrap();
        assert_eq!(p.name, "Renamed");
        assert_eq!(p.open_task_count, 4);
        assert_eq!(p.caller_permissions, 7);
        assert_eq!(after.activity_seq, 5);
    }

    // Deleted project marks deleted_at.
    let after =
        apply_project_event_to_view(&after, &event(6, ProjectEventType::ProjectDeleted, None));
    assert!(after.project.unwrap().deleted_at.is_some());
}

#[test]
fn task_and_detail_reducers() {
    let tasks = vec![task("t1", "s1", 1)];
    let moved = Task {
        section_id: "s2".into(),
        version: 2,
        ..task("t1", "s2", 2)
    };
    let after = apply_project_event_to_tasks(
        &tasks,
        &event(
            1,
            ProjectEventType::TaskMoved,
            Some(project_event::Payload::Task(moved.clone())),
        ),
    );
    assert_eq!(after[0].section_id, "s2");
    assert_eq!(after[0].version, 2);

    let created = task("t2", "s1", 1);
    let after = apply_project_event_to_tasks(
        &after,
        &event(
            2,
            ProjectEventType::TaskCreated,
            Some(project_event::Payload::Task(created)),
        ),
    );
    assert_eq!(after.len(), 2);

    let after = apply_project_event_to_tasks(
        &after,
        &event(
            3,
            ProjectEventType::TaskDeleted,
            Some(project_event::Payload::TaskDeleted(TaskDeleted {
                task_id: "t1".into(),
                project_id: "p1".into(),
                version: 3,
                deleted_at_ms: 123,
            })),
        ),
    );
    assert_eq!(after.len(), 1);
    assert_eq!(after[0].id, "t2");

    let deleted_task = Task {
        deleted_at: Some(Timestamp::default()),
        version: 4,
        ..task("t1", "s1", 4)
    };
    let after = apply_project_event_to_tasks(
        &vec![task("t1", "s1", 1), task("t2", "s1", 1)],
        &event(
            4,
            ProjectEventType::TaskDeleted,
            Some(project_event::Payload::Task(deleted_task)),
        ),
    );
    assert_eq!(after.len(), 2);
    assert!(after[0].deleted_at.is_some());

    let detail = TaskDetail {
        task: Some(task("t1", "s1", 1)),
        comment_count: 0,
        ..Default::default()
    };
    let updated = apply_project_event_to_detail(
        &detail,
        &event(
            5,
            ProjectEventType::TaskUpdated,
            Some(project_event::Payload::Task(task("t1", "s1", 2))),
        ),
    )
    .unwrap();
    assert_eq!(updated.task.unwrap().version, 2);
    let gone = apply_project_event_to_detail(
        &detail,
        &event(
            6,
            ProjectEventType::TaskDeleted,
            Some(project_event::Payload::TaskDeleted(TaskDeleted {
                task_id: "t1".into(),
                project_id: "p1".into(),
                version: 3,
                deleted_at_ms: 1,
            })),
        ),
    );
    assert!(gone.is_none());
}

#[test]
fn comments_merge_and_sort() {
    let make = |id: &str, sec: i64, version: i64, deleted: bool| TaskComment {
        id: id.into(),
        task_id: "t1".into(),
        body_markdown: format!("body {id}"),
        version,
        created_at: Some(Timestamp {
            seconds: sec,
            nanos: 0,
        }),
        deleted_at: if deleted {
            Some(Timestamp::default())
        } else {
            None
        },
        ..Default::default()
    };
    let merged = merge_comment_pages(&[make("b", 2, 1, false)], &[make("a", 1, 1, false)]);
    assert_eq!(
        merged.iter().map(|c| c.id.as_str()).collect::<Vec<_>>(),
        vec!["a", "b"]
    );
    let merged = merge_comment_pages(&merged, &[make("a", 1, 2, true)]);
    assert_eq!(merged.len(), 2);
    assert!(merged[0].deleted_at.is_some());

    let from_event = apply_comment_event(
        &merged,
        &event(
            1,
            ProjectEventType::CommentUpdated,
            Some(project_event::Payload::Comment(make("a", 1, 3, false))),
        ),
    );
    assert_eq!(from_event.len(), 2);
    assert_eq!(from_event[0].version, 3);
}

#[test]
fn notification_summary_and_channel_helpers() {
    let summary = NotificationSummary {
        unread_count: 2,
        latest_notification: None,
    };
    let next = notification_summary_reducer(summary, Some(5), None);
    assert_eq!(next.unread_count, 5);
    assert_eq!(project_event_channel("p1"), "project:p1");
    assert!(is_project_event_channel("project:p1"));
    assert!(!is_project_event_channel("project:"));
    assert!(!is_project_event_channel("room:r1"));
    assert!(event_touches_task(&event(
        1,
        ProjectEventType::TaskMoved,
        None
    )));
    assert!(event_touches_comment(&event(
        1,
        ProjectEventType::CommentCreated,
        None
    )));
    assert!(event_touches_structure(&event(
        1,
        ProjectEventType::LabelUpdated,
        None
    )));
}
