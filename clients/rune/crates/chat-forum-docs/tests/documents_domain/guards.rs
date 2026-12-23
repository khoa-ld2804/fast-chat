use super::*;

#[test]
fn validation_and_mode_guards() {
    assert!(validate_document_title("").is_ok());
    assert!(validate_document_title(&"é".repeat(160)).is_ok());
    let err = validate_document_title(&"a".repeat(161)).unwrap_err();
    assert_eq!(err.reason, "document_title_too_long");
    assert_eq!(err.limit, Some(160));
    assert_eq!(
        validate_document_title("bad\nline").unwrap_err().reason,
        "document_title_invalid"
    );
    assert_eq!(
        validate_document_body(&"x".repeat(100_001))
            .unwrap_err()
            .reason,
        "document_body_too_long"
    );
    assert!(validate_document_body("line\n\ttab").is_ok());
    assert!(validate_document_update("doc-1", 1, "Plan", "body").is_ok());
    assert!(validate_base_revision(1, 1).is_ok());
    assert_eq!(validate_base_revision(2, 1).unwrap_err().reason, "conflict");

    let mut s = loaded(2);
    // Read mode save returns not_editing and doesn't set saving.
    assert!(s.begin_save(None).is_err());
    assert!(!s.saving);
    // Save in edit with invalid title/body is rejected before RPC.
    s.enter_edit().unwrap();
    s.title_edit.text = "x".repeat(161);
    let err = s.begin_save(None).unwrap_err();
    assert_eq!(err.reason, "document_title_too_long");
    assert_eq!(s.status, DocumentSaveStatus::Error);
    s.title_edit.text = "Plan".into();
    s.body_edit.text = "bad\u{0}".into();
    let err = s.begin_save(None).unwrap_err();
    assert_eq!(err.reason, "document_body_invalid");
    s.body_edit.text = "ok".into();
    let err = s.begin_save(Some(0)).unwrap_err();
    assert_eq!(err.reason, "invalid_revision");
    assert_eq!(err.field.as_deref(), Some("base_revision"));

    // Preview never mutates saved source; read requires clean draft.
    s.body_edit.text = "dirty".into();
    s.sync_drafts_from_edits();
    assert!(!s.set_mode(DocumentMode::Read));
    assert!(s.set_mode(DocumentMode::Preview));
    assert_eq!(s.body_markdown, "# Heading\n\nBody");
    assert!(s.set_mode(DocumentMode::Edit));

    // Cancel restores saved snapshot and clears dirty; dirty drafts require
    // explicit confirmation first.
    s.body_edit.text = "dirty again".into();
    s.sync_drafts_from_edits();
    assert!(s.dirty);
    assert!(!s.cancel_edit());
    assert!(s.confirm_cancel);
    assert!(s.confirm_cancel_edit());
    assert!(!s.confirm_cancel);
    assert_eq!(s.mode, DocumentMode::Read);
    assert_eq!(s.body_edit.text, "# Heading\n\nBody");
    assert!(!s.dirty);

    // dispatch Save maps effect and takes it.
    s.enter_edit().unwrap();
    s.edit_body("via dispatch");
    let effect = s.dispatch(DocumentAction::Save).unwrap();
    match effect {
        DocumentEffect::UpdateDocument {
            room_id,
            base_revision,
            title,
            body_markdown,
        } => {
            assert_eq!(room_id, "doc-1");
            assert_eq!(base_revision, 2);
            assert_eq!(title, "Plan");
            assert_eq!(body_markdown, "via dispatch");
        }
        other => panic!("unexpected effect: {other:?}"),
    }
    assert!(s.take_pending_effect().is_some());
    // While a save is in flight, reload is suppressed.
    assert!(s.dispatch(DocumentAction::ReloadLatest).is_none());
    s.fail_save(DomainError::failed_precondition("save_failed"));
    // Dirty reload asks for confirmation; confirming emits GetDocument.
    assert!(s.dispatch(DocumentAction::ReloadLatest).is_none());
    assert!(s.confirm_reload);
    let reload = s.dispatch(DocumentAction::ConfirmReload).unwrap();
    assert!(matches!(reload, DocumentEffect::GetDocument { room_id } if room_id == "doc-1"));
}
