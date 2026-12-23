use super::*;

#[test]
fn load_edit_save_happy_path() {
    let mut s = DocumentState::new("doc-1");
    assert!(!s.loaded);
    s.begin_loading();
    assert!(s.loading);
    s.apply_loaded(record("doc-1", "", "hello", 2));
    assert!(!s.loading && s.loaded);
    assert_eq!(s.title_edit.text, "");
    assert_eq!(s.body_edit.text, "hello");
    let view = select_document_view(&s);
    assert_eq!(view.display_title, "Untitled document");
    assert!(!view.dirty);
    assert_eq!(view.revision, 2);
    assert_eq!(document_status_message(&s), "");

    // Read-only viewers cannot enter edit.
    s.can_edit = false;
    assert_eq!(s.enter_edit().unwrap_err().reason, "not_allowed");
    assert_eq!(s.error.as_ref().unwrap().code, ErrorCode::PermissionDenied);
    assert!(s.set_mode(DocumentMode::Preview));
    assert_eq!(s.mode, DocumentMode::Preview);
    assert!(s.set_mode(DocumentMode::Read));
    assert_eq!(s.mode, DocumentMode::Read);
    assert!(s.begin_save(None).is_err());
    s.can_edit = true;
    s.error = None;

    assert!(s.set_mode(DocumentMode::Edit));
    s.title_edit.text = "  Plan v2  ".into();
    s.body_edit.text = "# New".into();
    s.sync_drafts_from_edits();
    let view = select_document_view(&s);
    assert!(view.dirty);
    assert!(view.can_save);
    assert_eq!(document_status_message(&s), "Unsaved changes");

    let request = s.begin_save(None).unwrap();
    assert_eq!(request.room_id, "doc-1");
    assert_eq!(request.base_revision, 2);
    assert_eq!(request.title, "  Plan v2  ");
    assert_eq!(request.body_markdown, "# New");
    assert!(s.saving);
    assert_eq!(s.status, DocumentSaveStatus::Pending);
    assert_eq!(document_status_message(&s), "Saving…");

    let mut server = record("doc-1", "  Plan v2  ", "# New", 3);
    server.updated_at = Some(ts(1_700_000_100));
    s.apply_saved(server);
    assert!(!s.saving);
    assert_eq!(s.revision, 3);
    assert_eq!(s.status, DocumentSaveStatus::Saved);
    assert_eq!(document_status_message(&s), "Saved");
    assert_eq!(s.title_edit.text, "  Plan v2  ");
    assert_eq!(s.body_edit.text, "# New");
    assert!(!select_document_view(&s).dirty);
}

#[test]
fn newer_edits_during_inflight_save_survive() {
    let mut s = loaded(3);
    s.enter_edit().unwrap();
    s.title_edit.text = "First".into();
    s.body_edit.text = "first body".into();
    let req = s.begin_save(None).unwrap();
    assert_eq!(req.base_revision, 3);
    // User keeps typing while the RPC is in flight.
    s.title_edit.text = "Second".into();
    s.body_edit.text = "second body".into();
    s.sync_drafts_from_edits();
    assert!(s.saving);
    // Server ack is for the submitted "First" snapshot.
    s.apply_saved(record("doc-1", "First", "first body", 4));
    assert_eq!(s.title, "First");
    assert_eq!(s.revision, 4);
    assert_eq!(s.body_markdown, "first body");
    // Newer draft preserved and stays dirty; user must save again.
    assert_eq!(s.title_edit.text, "Second");
    assert_eq!(s.body_edit.text, "second body");
    assert_eq!(s.status, DocumentSaveStatus::Idle);
    let view = select_document_view(&s);
    assert!(view.dirty);
    assert!(view.can_save);
    let req2 = s.begin_save(None).unwrap();
    assert_eq!(req2.base_revision, 4);
    assert_eq!(req2.title, "Second");
}

#[test]
fn conflict_is_sticky_and_reload_latest_recovers() {
    let mut s = loaded(4);
    s.enter_edit().unwrap();
    s.body_edit.text = "my draft".into();
    let _req = s.begin_save(None).unwrap();
    let conflict = DomainError::failed_precondition("conflict")
        .with_field("base_revision")
        .with_current_revision(7)
        .with_retryable(false);
    s.fail_save(conflict.clone());
    assert_eq!(s.status, DocumentSaveStatus::Conflict);
    assert!(s.error.as_ref().unwrap().is_conflict());
    assert_eq!(s.error.as_ref().unwrap().current_revision, Some(7));
    // Draft is kept, sticky conflict survives unrelated edits.
    s.title_edit.text = "edited after conflict".into();
    s.sync_drafts_from_edits();
    assert_eq!(s.status, DocumentSaveStatus::Conflict);
    assert_eq!(s.body_edit.text, "my draft");
    let view = select_document_view(&s);
    assert!(view.conflict);
    assert!(!view.can_save);
    assert!(document_status_message(&s).contains("Newer revision 7"));
    assert!(document_error_text(&s).contains("Newer revision 7"));
    // Server validation helper produces the same ErrorInfo shape.
    let err = validate_base_revision(7, 4).unwrap_err();
    assert_eq!(err.code, ErrorCode::FailedPrecondition);
    assert_eq!(err.reason, "conflict");
    assert_eq!(err.field.as_deref(), Some("base_revision"));
    assert_eq!(err.current_revision, Some(7));
    assert!(!err.retryable);

    // Reload latest adopts rev 7, clears error, keeps edit mode.
    assert!(s.reload_latest(record("doc-1", "Server title", "server body", 7)));
    assert_eq!(s.revision, 7);
    assert_eq!(s.mode, DocumentMode::Edit);
    assert_eq!(s.title_edit.text, "Server title");
    assert_eq!(s.body_edit.text, "server body");
    assert_eq!(s.status, DocumentSaveStatus::Idle);
    assert!(s.error.is_none());
    assert!(!select_document_view(&s).dirty);
    // Non-newer reload is rejected.
    assert!(!s.reload_latest(record("doc-1", "Old", "old", 6)));
    assert_eq!(s.revision, 7);
    // Conflict banner dismissal clears error/status.
    s.fail_save(conflict);
    s.dismiss_error();
    assert!(s.error.is_none());
    assert_eq!(s.status, DocumentSaveStatus::Idle);
}
