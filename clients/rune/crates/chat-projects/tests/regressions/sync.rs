use super::*;

// ------------------------------ H14 sync/snapshot ------------------------------

#[test]
fn full_snapshot_can_clear_sections_and_labels() {
    let view = view_for(
        project("p1"),
        vec![section("s1", SectionKind::Todo, "A")],
        vec![Label {
            id: "l1".into(),
            project_id: "p1".into(),
            name: "Bug".into(),
            ..Default::default()
        }],
    );
    let cleared = apply_project_snapshot(
        &view,
        ProjectSnapshot {
            project: Some(project("p1")),
            sections: vec![],
            labels: vec![],
        },
    );
    assert!(cleared.sections.is_empty());
    assert!(cleared.labels.is_empty());
}

#[test]
fn sync_reset_preserves_and_applies_buffered_gap_event() {
    let mut state = state_with(Some("u1"), WorkspaceRole::Member, project("p1"), vec![]);
    let buffered = ProjectEvent {
        version: 1,
        project_id: "p1".into(),
        seq: 3,
        r#type: ProjectEventType::TaskUpdated as i32,
        sent_at_ms: 1,
        payload: Some(project_event::Payload::Task(Task {
            title: "buffered update".into(),
            version: 2,
            ..task("t1", "s1", "A")
        })),
    };
    state.ingest_event(buffered);
    assert!(state.workspace().unwrap().needs_sync);

    state.apply_action(ProjectsAction::ApplySync(Box::new(SyncProjectResponse {
        events: vec![],
        next_seq: 2,
        has_more: false,
        full_snapshot: true,
        snapshot: Some(ProjectSnapshot {
            project: Some(project("p1")),
            sections: vec![],
            labels: vec![],
        }),
    })));
    let ws = state.workspace().unwrap();
    assert!(ws.view.sections.is_empty());
    assert_eq!(ws.task("t1").unwrap().title, "buffered update");
    assert_eq!(ws.sequencer.seq(), 3);
    assert_eq!(ws.sequencer.pending_count(), 0);
    assert!(!ws.needs_sync);
}

#[test]
fn sync_cursor_never_jumps_over_unreceived_events() {
    let mut seq = ProjectEventSequencer::new("p1", 0);
    let e1 = ProjectEvent {
        version: 1,
        project_id: "p1".into(),
        seq: 1,
        r#type: ProjectEventType::TaskCreated as i32,
        sent_at_ms: 1,
        payload: None,
    };
    seq.ingest_sync(vec![e1], false, 9);
    assert_eq!(
        seq.seq(),
        1,
        "next_seq must not advance past received events"
    );

    let mut state = state_with(Some("u1"), WorkspaceRole::Member, project("p1"), vec![]);
    let before = state.workspace().unwrap().sequencer.seq();
    state.apply_action(ProjectsAction::ApplySync(Box::new(SyncProjectResponse {
        events: vec![],
        next_seq: before + 5,
        has_more: false,
        full_snapshot: false,
        snapshot: None,
    })));
    assert_eq!(state.workspace().unwrap().sequencer.seq(), before);
}

#[test]
fn section_deleted_remaps_tasks_to_target_section() {
    let view = view_for(
        project("p1"),
        vec![
            section("s1", SectionKind::Todo, "A"),
            section("s2", SectionKind::InProgress, "B"),
        ],
        vec![],
    );
    let event = ProjectEvent {
        version: 1,
        project_id: "p1".into(),
        seq: 2,
        r#type: ProjectEventType::SectionDeleted as i32,
        sent_at_ms: 1,
        payload: Some(project_event::Payload::SectionDeleted(
            chat_core::proto::SectionDeleted {
                id: "s1".into(),
                project_id: "p1".into(),
                version: 2,
                target_section_id: "s2".into(),
            },
        )),
    };
    let next_view = apply_project_event_to_view(&view, &event);
    assert!(next_view.sections.iter().all(|s| s.id != "s1"));
    let tasks = vec![task("t1", "s1", "A"), task("t2", "s2", "A")];
    let next_tasks = apply_project_event_to_tasks(&tasks, &event);
    assert_eq!(next_tasks[0].section_id, "s2");
    assert_eq!(next_tasks[1].section_id, "s2");
}
