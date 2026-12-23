use super::*;

#[test]
fn maps_version_conflict_and_retryability() {
    let conflict = ProjectError::from_reason("version_conflict", "Task changed");
    assert_eq!(conflict.code, "failed_precondition");
    assert!(conflict.is_version_conflict());
    assert!(!conflict.is_retryable());
    assert!(conflict.needs_sync());

    let not_found = ProjectError::from_reason("task_not_found", "gone");
    assert_eq!(not_found.code, "not_found");
    assert!(not_found.is_not_found());

    let limit = ProjectError::from_reason("task_limit_reached", "too many");
    assert_eq!(limit.code, "resource_exhausted");

    let unavailable = ProjectError::from_reason("unavailable", "offline");
    assert_eq!(unavailable.code, "unavailable");
    assert!(unavailable.is_retryable());
}

#[test]
fn stale_write_check_and_reconcile() {
    let entity = 4i64;
    assert_eq!(
        check_base_version(Some(&entity), |v| *v, 4),
        VersionCheck::Ok
    );
    assert!(matches!(
        check_base_version(Some(&entity), |v| *v, 3),
        VersionCheck::Stale {
            current_version: 4,
            ..
        }
    ));
    assert_eq!(
        check_base_version::<i64>(None, |v| *v, 1),
        VersionCheck::Missing
    );
    // Server moved forward -> server wins.
    let server = "server-v5";
    let optimistic = "optimistic";
    assert_eq!(reconcile_versioned(server, 5, 4, Some(optimistic)), server);
    // Server unchanged at base while pending -> optimistic copy kept.
    assert_eq!(
        reconcile_versioned(server, 4, 4, Some(optimistic)),
        optimistic
    );
    assert_eq!(reconcile_versioned(server, 4, 4, None::<&str>), server);
}

#[test]
fn outbox_coalesces_edits_and_preserves_idempotency_key() {
    let first = OutboxEntry::new(
        "task:t1",
        "req-1",
        OutboxPayload::UpdateTask {
            title: Some("new".into()),
            description_markdown: None,
            assignee_id: Some("u1".into()),
            clear_assignee: false,
            priority: None,
            due_date: None,
            clear_due_date: false,
            label_ids: vec![],
            clear_labels: false,
        },
        Some(4),
        100,
    );
    let out = enqueue_outbox(&[], first);
    let second = OutboxEntry::new(
        "task:t1",
        "req-2",
        OutboxPayload::UpdateTask {
            title: Some("newer".into()),
            description_markdown: Some("desc".into()),
            assignee_id: None,
            clear_assignee: true,
            priority: Some(3),
            due_date: None,
            clear_due_date: false,
            label_ids: vec![],
            clear_labels: false,
        },
        Some(5),
        200,
    );
    let merged = enqueue_outbox(&out, second);
    assert_eq!(merged.len(), 1);
    let entry = &merged[0];
    assert_eq!(entry.request_id, "req-2");
    assert_eq!(entry.base_version, Some(4));
    assert_eq!(entry.created_at_ms, 100);
    match &entry.payload {
        OutboxPayload::UpdateTask {
            title,
            description_markdown,
            assignee_id,
            clear_assignee,
            priority,
            ..
        } => {
            assert_eq!(title.as_deref(), Some("newer"));
            assert_eq!(description_markdown.as_deref(), Some("desc"));
            assert!(assignee_id.is_none() && *clear_assignee);
            assert_eq!(*priority, Some(3));
        }
        _ => panic!("wrong payload"),
    }
}

#[test]
fn outbox_retry_reuses_request_id_and_conflict_reconciles() {
    let mut entries = vec![OutboxEntry::new(
        "task:t1",
        "",
        OutboxPayload::MoveTask {
            target_section_id: "s2".into(),
            after_task_id: String::new(),
        },
        Some(1),
        0,
    )];
    let idx = mark_outbox_in_flight(&mut entries, "task:t1", "req-stable").unwrap();
    assert_eq!(entries[idx].request_id, "req-stable");
    assert_eq!(entries[idx].attempts, 1);
    let err = ProjectError::from_reason("unavailable", "offline");
    match fail_outbox(&mut entries, idx, &err) {
        FailAction::Retry { delay_ms } => assert!(delay_ms >= 250),
        other => panic!("expected retry, got {other:?}"),
    }
    assert!(!entries[idx].in_flight);
    assert_eq!(entries[idx].request_id, "req-stable");
    // Retry marks in-flight again with same id.
    mark_outbox_in_flight(&mut entries, "task:t1", "ignored").unwrap();
    assert_eq!(entries[idx].request_id, "req-stable");
    assert_eq!(entries[idx].attempts, 2);
    let conflict = ProjectError::from_reason("version_conflict", "stale");
    assert_eq!(
        fail_outbox(&mut entries, idx, &conflict),
        FailAction::Reconcile
    );
    assert!(complete_outbox(&mut entries, idx).is_some());
    assert!(entries.is_empty());
}

#[test]
fn in_flight_entry_does_not_coalesce_followup() {
    let mut first = OutboxEntry::new(
        "task:t1",
        "r1",
        OutboxPayload::MoveTask {
            target_section_id: "s2".into(),
            after_task_id: String::new(),
        },
        Some(1),
        0,
    );
    first.in_flight = true;
    let next = OutboxEntry::new(
        "task:t1",
        "r2",
        OutboxPayload::MoveTask {
            target_section_id: "s3".into(),
            after_task_id: String::new(),
        },
        None,
        1,
    );
    let out = enqueue_outbox(&[first], next);
    assert_eq!(out.len(), 2);
    assert_eq!(out[1].request_id, "r2");
}
