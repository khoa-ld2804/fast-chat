use super::helpers::*;

fn picked(path: &std::path::Path, name: &str, ct: &str, size: u64) -> PickedFile {
    PickedFile {
        path: path.to_path_buf(),
        display_name: name.into(),
        size_bytes: Some(size),
        content_type: Some(ct.into()),
    }
}

#[test]
fn upload_actions_state_machine_and_composer_gating() {
    let mut state = ready_state("");
    state.dispatch(Action::SelectRoom {
        room_id: Some("r1".into()),
    });
    let _ = state.take_effects();
    let dir = std::env::temp_dir().join(format!("chat-msg-test-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    let png = dir.join("a.png");
    let big = dir.join("big.png");
    let bad = dir.join("script.svg");
    std::fs::write(&png, vec![0u8; 10]).unwrap();
    std::fs::write(&big, vec![0u8; 16]).unwrap();
    std::fs::write(&bad, vec![0u8; 4]).unwrap();

    state.dispatch(Action::AttachmentsPicked {
        files: vec![
            picked(&png, "a.png", "image/png", 10),
            picked(&big, "big.png", "image/png", MAX_UPLOAD_BYTES + 1),
            picked(&bad, "script.svg", "image/svg+xml", 4),
        ],
    });
    let effects = state.take_effects();
    assert_eq!(effects.len(), 1);
    let local_id = match &effects[0] {
        Effect::StartUpload { local_id } => local_id.clone(),
        other => panic!("unexpected {other:?}"),
    };
    assert_eq!(state.uploads.len(), 1);
    assert!(
        state
            .notice
            .as_ref()
            .unwrap()
            .contains("attachment_too_large")
    );
    assert!(
        state
            .notice
            .as_ref()
            .unwrap()
            .contains("invalid_content_type")
    );

    // Active upload blocks send.
    state.composer = rune::TextEdit::new("caption");
    state.dispatch(Action::SendMessage {
        text: "caption".into(),
    });
    assert_eq!(
        state.last_error.as_ref().unwrap().code,
        "upload_in_progress"
    );
    assert!(state.take_effects().is_empty());

    // Presign -> progress -> put done -> complete makes attachment ready.
    state.dispatch(Action::UploadPresigned {
        local_id: local_id.clone(),
        attachment_id: "att1".into(),
        upload_url: "http://127.0.0.1:59000/bucket/att1".into(),
        method: "PUT".into(),
        headers: std::collections::BTreeMap::new(),
        expires_at_ms: 0,
    });
    state.dispatch(Action::UploadProgress {
        local_id: local_id.clone(),
        sent: 5,
    });
    assert!((state.upload(&local_id).unwrap().progress() - 0.5).abs() < 0.01);
    state.dispatch(Action::UploadPutDone {
        local_id: local_id.clone(),
    });
    assert_eq!(
        state.upload(&local_id).unwrap().stage,
        UploadStage::Completing
    );
    state.dispatch(Action::UploadCompleted {
        local_id: local_id.clone(),
        attachment: proto::Attachment {
            id: "att1".into(),
            filename: "a.png".into(),
            content_type: "image/png".into(),
            size: 10,
            status: proto::AttachmentStatus::Ready as i32,
            download_url: "http://127.0.0.1:59000/get/att1".into(),
            ..Default::default()
        },
    });
    assert_eq!(state.upload(&local_id).unwrap().stage, UploadStage::Ready);
    assert_eq!(
        state.attachment_urls.get("att1").map(String::as_str),
        Some("http://127.0.0.1:59000/get/att1")
    );

    // Refresh URL updates override map.
    state.dispatch(Action::RefreshAttachment {
        attachment_id: "att1".into(),
    });
    assert!(matches!(
        state.take_effects().as_slice(),
        [Effect::RefreshAttachment { .. }]
    ));
    state.dispatch(Action::AttachmentRefreshed {
        attachment_id: "att1".into(),
        attachment: proto::Attachment {
            id: "att1".into(),
            download_url: "http://127.0.0.1:59000/get/att1?fresh=1".into(),
            ..Default::default()
        },
    });
    assert!(
        state
            .attachment_url(state.uploads[0].attachment.as_ref().unwrap())
            .contains("fresh=1")
    );

    // Sending with ready image infers IMAGE kind, moves attachment id, clears chip.
    state.dispatch(Action::SendMessage {
        text: "caption".into(),
    });
    let effects = state.take_effects();
    match effects.as_slice() {
        [Effect::Send { pending, kind }] => {
            assert_eq!(*kind, proto::MessageKind::Image);
            assert_eq!(pending.text, "caption");
            assert_eq!(pending.attachment_ids, vec!["att1".to_owned()]);
        }
        other => panic!("unexpected {other:?}"),
    }
    assert!(state.uploads.is_empty());

    // Cancel / failed / retry / remove transitions.
    let png2 = dir.join("b.png");
    std::fs::write(&png2, vec![0u8; 3]).unwrap();
    state.dispatch(Action::AttachmentsPicked {
        files: vec![picked(&png2, "b.png", "image/png", 3)],
    });
    let effects = state.take_effects();
    let id2 = match &effects[0] {
        Effect::StartUpload { local_id } => local_id.clone(),
        other => panic!("unexpected {other:?}"),
    };
    state.dispatch(Action::UploadFailed {
        local_id: id2.clone(),
        error: UploadError::Http {
            status: 503,
            body: String::new(),
        },
    });
    assert_eq!(state.upload(&id2).unwrap().stage, UploadStage::Failed);
    assert!(state.upload(&id2).unwrap().can_retry());
    state.dispatch(Action::RetryUpload {
        local_id: id2.clone(),
    });
    assert!(matches!(
        state.take_effects().as_slice(),
        [Effect::StartUpload { .. }]
    ));
    state.dispatch(Action::CancelUpload {
        local_id: id2.clone(),
    });
    assert_eq!(state.upload(&id2).unwrap().stage, UploadStage::Canceled);
    assert!(matches!(
        state.take_effects().as_slice(),
        [Effect::CancelUploadTransport { .. }]
    ));
    state.dispatch(Action::RemoveUpload {
        local_id: id2.clone(),
    });
    assert!(state.upload(&id2).is_none());

    // Non-retryable failure cannot be retried from the upload chip.
    state.dispatch(Action::AttachmentsPicked {
        files: vec![picked(&png2, "b.png", "image/png", 3)],
    });
    let id3 = match state.take_effects().as_slice() {
        [Effect::StartUpload { local_id }] => local_id.clone(),
        _ => panic!("expected upload start"),
    };
    state.dispatch(Action::UploadFailed {
        local_id: id3.clone(),
        error: UploadError::Invalid("invalid_content_type"),
    });
    state.dispatch(Action::RetryUpload {
        local_id: id3.clone(),
    });
    assert!(state.take_effects().is_empty());
    let _ = std::fs::remove_dir_all(&dir);
}
