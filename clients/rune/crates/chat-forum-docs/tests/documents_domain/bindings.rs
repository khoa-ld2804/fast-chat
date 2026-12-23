use super::*;

#[test]
fn autosave_arms_from_real_edits_and_bindings() {
    let mut s = loaded(2);
    s.edit_clock_ms = 1_000;
    s.enter_edit().unwrap();
    assert!(s.autosave_dirty_since_ms.is_none());
    assert!(s.edit_body("changed"));
    assert_eq!(s.autosave_dirty_since_ms, Some(1_000));
    assert!(s.dirty);
    AutosavePolicy {
        enabled: true,
        delay: std::time::Duration::from_millis(500),
    }
    .apply_to(&mut s);
    assert!(!s.should_autosave(1_499));
    assert!(s.should_autosave(1_500));

    // Bound TextEdit mutation path arms autosave too.
    let mut s = loaded(2);
    s.edit_clock_ms = 2_000;
    s.enter_edit().unwrap();
    s.title_edit_input().text = "Bound title".into();
    assert_eq!(s.autosave_dirty_since_ms, Some(2_000));
    s.sync_drafts_from_edits();
    assert!(s.dirty);
    assert_eq!(s.draft_title, "Bound title");
}

#[test]
fn cancel_and_save_generation_preserve_inflight_save_and_mode() {
    let mut s = loaded(2);
    s.enter_edit().unwrap();
    s.edit_body("draft");
    let _ = s.begin_save(None).unwrap();
    let generation = s.pending_save_generation.unwrap();
    assert!(s.saving);
    assert!(!s.cancel_edit());
    assert!(!s.confirm_cancel_edit());
    assert!(s.saving, "cancel must never clear in-flight save");
    assert!(s.pending.is_some());

    // Stale completion is ignored.
    assert!(!s.apply_saved_generation(record("doc-1", "Stale", "stale", 3), generation + 1));
    assert!(s.saving);
    assert!(s.apply_saved_generation(record("doc-1", "Fresh", "fresh", 3), generation));
    assert!(!s.saving);
    assert_eq!(s.mode, DocumentMode::Edit);

    // Saving while in Read mode keeps Read mode.
    let mut read = loaded(2);
    read.apply_saved(record("doc-1", "New", "new", 3));
    assert_eq!(read.mode, DocumentMode::Read);
}

#[test]
fn dirty_drafts_guard_load_and_reload_confirmation() {
    let mut s = loaded(2);
    s.enter_edit().unwrap();
    s.edit_body("unsaved draft");
    assert!(!s.apply_loaded(record("doc-1", "Server", "server", 3)));
    assert_eq!(s.body_edit.text, "unsaved draft");
    assert!(s.dirty);

    // Dirty reload requires confirmation flag first.
    assert!(s.dispatch(DocumentAction::ReloadLatest).is_none());
    assert!(s.confirm_reload);
    assert!(matches!(
        s.dispatch(DocumentAction::ConfirmReload),
        Some(DocumentEffect::GetDocument { .. })
    ));
    assert!(!s.confirm_reload);
    assert!(s.dispatch(DocumentAction::DismissConfirm).is_none());
}
