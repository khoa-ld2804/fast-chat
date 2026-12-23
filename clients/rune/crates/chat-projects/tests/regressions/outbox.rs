use super::*;

// ------------------------------ H13 outbox ------------------------------

#[test]
fn outbox_keeps_move_and_update_as_ordered_operations() {
    let first = OutboxEntry::new(
        "task:t1",
        "r1",
        OutboxPayload::MoveTask {
            target_section_id: "s2".into(),
            after_task_id: String::new(),
        },
        Some(1),
        0,
    );
    let second = OutboxEntry::new(
        "task:t1",
        "r2",
        OutboxPayload::UpdateTask {
            title: Some("edited".into()),
            description_markdown: None,
            assignee_id: None,
            clear_assignee: false,
            priority: None,
            due_date: None,
            clear_due_date: false,
            label_ids: vec![],
            clear_labels: false,
        },
        Some(1),
        1,
    );
    let out = enqueue_outbox(&enqueue_outbox(&[], first), second);
    assert_eq!(out.len(), 2);
    assert!(matches!(out[0].payload, OutboxPayload::MoveTask { .. }));
    assert!(matches!(out[1].payload, OutboxPayload::UpdateTask { .. }));
}

#[test]
fn ack_of_move_preserves_queued_update_and_rebases_base_version() {
    let mut state = state_with(Some("u1"), WorkspaceRole::Member, project("p1"), vec![]);
    state.optimistic_move_task(move_req("t1", "s2", 1)).unwrap();
    let first = state.drain_commands();
    let (move_req_id, move_task_id) = match &first[0] {
        ProjectsCommand::MoveTask {
            task_id,
            client_request_id,
            ..
        } => (client_request_id.clone(), task_id.clone()),
        other => panic!("expected move, got {other:?}"),
    };
    assert_eq!(move_task_id, "t1");

    // Queue an edit behind the in-flight move.
    let ws = state.workspace_mut().unwrap();
    ws.outbox = enqueue_outbox(
        &ws.outbox,
        OutboxEntry::new(
            "task:t1",
            "update-1",
            OutboxPayload::UpdateTask {
                title: Some("edited".into()),
                description_markdown: None,
                assignee_id: None,
                clear_assignee: false,
                priority: None,
                due_date: None,
                clear_due_date: false,
                label_ids: vec![],
                clear_labels: false,
            },
            Some(1),
            1,
        ),
    );

    // Server acks the move at version 2 in s2.
    let mut acked = task("t1", "s2", "B");
    acked.version = 2;
    acked.title = "Task t1".into();
    state.apply_action(ProjectsAction::AckMove {
        task_id: "t1".into(),
        request_id: move_req_id,
        task: Box::new(acked),
    });
    let ws = state.workspace().unwrap();
    assert_eq!(ws.task("t1").unwrap().title, "edited");
    assert_eq!(ws.task("t1").unwrap().section_id, "s2");
    assert_eq!(ws.outbox.len(), 1);
    assert_eq!(ws.outbox[0].base_version, Some(2));
    let cmds = state.drain_commands();
    assert!(matches!(
        cmds.as_slice(),
        [ProjectsCommand::UpdateTask { base_version: 2, client_request_id, title: Some(title), .. }]
            if client_request_id == "update-1" && title == "edited"
    ));
}

#[test]
fn rapid_moves_serialize_per_entity_and_ack_advances_version() {
    let mut state = state_with(Some("u1"), WorkspaceRole::Member, project("p1"), vec![]);
    state.optimistic_move_task(move_req("t1", "s2", 1)).unwrap();
    let first_cmds = state.drain_commands();
    assert_eq!(first_cmds.len(), 1);
    // Optimistic task version bumped to 2; second move stays queued.
    state.optimistic_move_task(move_req("t1", "s3", 2)).unwrap();
    assert!(
        state.drain_commands().is_empty(),
        "second op must wait for first ack"
    );
    assert_eq!(state.workspace().unwrap().outbox.len(), 2);
    assert_eq!(
        state.workspace().unwrap().task("t1").unwrap().section_id,
        "s3"
    );

    let (req1, _) = match &first_cmds[0] {
        ProjectsCommand::MoveTask {
            client_request_id, ..
        } => (client_request_id.clone(), ()),
        _ => panic!(),
    };
    let mut ack1 = task("t1", "s2", "B");
    ack1.version = 2;
    state.apply_action(ProjectsAction::AckMove {
        task_id: "t1".into(),
        request_id: req1,
        task: Box::new(ack1),
    });
    assert_eq!(
        state.workspace().unwrap().task("t1").unwrap().section_id,
        "s3"
    );
    let second_cmds = state.drain_commands();
    let req2 = match second_cmds.as_slice() {
        [
            ProjectsCommand::MoveTask {
                base_version: 2,
                client_request_id,
                target_section_id,
                ..
            },
        ] => {
            assert_eq!(target_section_id, "s3");
            client_request_id.clone()
        }
        other => panic!("expected queued second move, got {other:?}"),
    };
    let mut ack2 = task("t1", "s3", "C");
    ack2.version = 3;
    state.apply_action(ProjectsAction::AckMove {
        task_id: "t1".into(),
        request_id: req2,
        task: Box::new(ack2),
    });
    assert_eq!(state.outbox_len(), 0);
    assert_eq!(state.workspace().unwrap().task("t1").unwrap().version, 3);
}

#[test]
fn reject_move_restores_only_that_task_and_preserves_other_moves() {
    let mut state = state_with(Some("u1"), WorkspaceRole::Member, project("p1"), vec![]);
    state.optimistic_move_task(move_req("t1", "s2", 1)).unwrap();
    let cmds1 = state.drain_commands();
    let req1 = match cmds1.as_slice() {
        [
            ProjectsCommand::MoveTask {
                client_request_id, ..
            },
        ] => client_request_id.clone(),
        _ => panic!(),
    };
    state.optimistic_move_task(move_req("t2", "s2", 1)).unwrap();
    let cmds2 = state.drain_commands();
    assert_eq!(cmds2.len(), 1, "different task keys progress independently");
    // Edit t2 locally (or via move) after t1 snapshot was captured.
    for task in state.workspace_mut().unwrap().tasks.iter_mut() {
        if task.id == "t2" {
            task.title = "newer t2".into();
        }
    }

    let err = ProjectError::from_reason("version_conflict", "conflict");
    state.apply_action(ProjectsAction::RejectMove {
        task_id: "t1".into(),
        request_id: req1,
        error: err,
    });
    let ws = state.workspace().unwrap();
    assert_eq!(ws.task("t1").unwrap().section_id, "s1");
    assert_eq!(ws.task("t1").unwrap().version, 1);
    assert_eq!(ws.task("t2").unwrap().section_id, "s2");
    assert_eq!(ws.task("t2").unwrap().title, "newer t2");
    assert!(ws.conflict.is_some());
    assert_eq!(ws.outbox.len(), 1);
    assert_eq!(ws.outbox[0].key, "task:t2");
}

#[test]
fn reconcile_refetch_reapplies_remaining_outbox_and_rebases() {
    let mut state = state_with(Some("u1"), WorkspaceRole::Member, project("p1"), vec![]);
    state.optimistic_move_task(move_req("t1", "s2", 1)).unwrap();
    state.drain_commands();
    let mut fresh = task("t1", "s1", "A");
    fresh.version = 7;
    state.apply_action(ProjectsAction::ApplyTasks(vec![
        fresh,
        task("t2", "s1", "B"),
    ]));
    let ws = state.workspace().unwrap();
    assert_eq!(ws.task("t1").unwrap().section_id, "s2");
    assert_eq!(ws.task("t1").unwrap().version, 8);
    assert_eq!(ws.outbox[0].base_version, Some(7));
}
