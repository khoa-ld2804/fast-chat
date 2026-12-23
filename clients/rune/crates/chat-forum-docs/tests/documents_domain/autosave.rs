use super::*;

#[test]
fn autosave_policy_triggers_only_when_dirty_and_due() {
    let mut s = loaded(2);
    assert!(!s.autosave_enabled);
    s.enter_edit().unwrap();
    s.edit_body("changed");
    s.note_edit(1_000);
    assert!(!s.should_autosave(10_000));

    AutosavePolicy {
        enabled: true,
        delay: std::time::Duration::from_millis(1_500),
    }
    .apply_to(&mut s);
    s.note_edit(1_000);
    assert!(!s.should_autosave(2_499));
    assert!(s.should_autosave(2_500));

    // Dispatch tick emits UpdateDocument with current base revision.
    let effect = s
        .dispatch(DocumentAction::AutosaveTick { now_ms: 2_500 })
        .unwrap();
    assert!(matches!(
        effect,
        DocumentEffect::UpdateDocument {
            base_revision: 2,
            ref title,
            ref body_markdown,
            ..
        } if title == "Plan" && body_markdown == "changed"
    ));
    assert!(s.take_pending_effect().is_some());
    // While saving, autosave won't double-fire.
    assert!(!s.should_autosave(9_000));
    // On conflict autosave stays suppressed until reload.
    s.fail_save(DomainError::failed_precondition("conflict").with_current_revision(3));
    s.edit_body("changed again");
    s.note_edit(9_000);
    assert!(!s.should_autosave(20_000));

    // After recovery, autosave works again.
    s.reload_latest(record("doc-1", "Plan", "fresh", 3));
    s.enter_edit().unwrap();
    s.edit_body("fresh edit");
    s.note_edit(1_000);
    assert!(s.should_autosave(2_500));
}

#[test]
fn external_snapshots_respect_revision_and_dirty_guards() {
    let mut s = loaded(3);
    assert!(!s.apply_external_document(record("doc-1", "Old", "old", 3)));
    assert!(!s.apply_external_document(record("doc-1", "Older", "old", 2)));
    // Clean state accepts newer snapshot.
    assert!(s.apply_external_document(record("doc-1", "Live", "live body", 4)));
    assert_eq!(s.revision, 4);
    assert_eq!(s.title_edit.text, "Live");
    assert_eq!(s.body_edit.text, "live body");
    assert!(!s.dirty);

    // Dirty edit ignores external newer snapshot (draft preserved).
    s.enter_edit().unwrap();
    s.body_edit.text = "draft".into();
    s.sync_drafts_from_edits();
    assert!(!s.apply_external_document(record("doc-1", "Server", "server", 5)));
    assert_eq!(s.body_edit.text, "draft");
    assert_eq!(s.revision, 4);

    // Saving also rejects external snapshots.
    s.title_edit.text = "Plan".into();
    s.begin_save(None).unwrap();
    assert!(!s.apply_external_document(record("doc-1", "Server", "server", 6)));
    assert!(s.saving);
    s.apply_saved(record("doc-1", "Plan", "draft", 5));
    assert_eq!(s.revision, 5);
    // Clean again accepts next.
    assert!(s.apply_external_document(record("doc-1", "Final", "final", 6)));
    assert_eq!(s.body_edit.text, "final");
}
