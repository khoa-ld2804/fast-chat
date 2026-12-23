use super::*;

impl MessagingService {
    /// Start uploading a queued item captured from the UI state.
    pub fn start_upload_item(&mut self, item: crate::upload::UploadItem) {
        self.start_upload_with_item(item);
    }

    /// Cancel an in-flight upload transport (local effect).
    pub fn cancel_upload_transport(&mut self, local_id: &str) {
        if let Some(control) = self.controls.get(local_id) {
            control.cancel();
        }
        if let Some(task) = self.upload_tasks.remove(local_id) {
            task.abort();
        }
    }

    pub(super) fn start_upload(&mut self, state: &mut MessagingState, local_id: String) {
        let Some(item) = state
            .uploads
            .iter()
            .find(|u| u.local_id == local_id)
            .cloned()
        else {
            return;
        };
        self.start_upload_with_item(item);
    }

    fn start_upload_with_item(&mut self, item: crate::upload::UploadItem) {
        let local_id = item.local_id.clone();
        if let Some(previous) = self.upload_tasks.remove(&local_id) {
            previous.abort();
        }
        let control = UploadControl::new();
        self.controls.insert(local_id.clone(), control.clone());
        let backend = self.backend.clone();
        let tx = self.upload_tx.clone();
        let task_local = local_id.clone();
        let handle = tokio::spawn(async move {
            let mut send_progress = {
                let tx = tx.clone();
                let local_id = task_local.clone();
                move |sent: u64, _total: u64| {
                    let _ = tx.send(Action::UploadProgress {
                        local_id: local_id.clone(),
                        sent,
                    });
                }
            };
            let upload_control = control.clone();
            let result = tokio::select! {
                biased;
                _ = upload_control.wait_cancelled() => Err(UploadError::Canceled),
                res = async {
                    let created = backend
                        .create_upload(
                            &item.filename,
                            &item.content_type,
                            item.size,
                            &item.room_id,
                            proto::AttachmentPurpose::Message,
                        )
                        .await
                        .map_err(upload_error_from_messaging)?;
                    let _ = tx.send(Action::UploadPresigned {
                        local_id: task_local.clone(),
                        attachment_id: created.attachment_id.clone(),
                        upload_url: created.upload_url.clone(),
                        method: created.method.clone(),
                        headers: created
                            .headers
                            .iter()
                            .map(|(k, v)| (k.clone(), v.clone()))
                            .collect::<BTreeMap<_, _>>(),
                        expires_at_ms: upload_expires_at_ms(&created),
                    });
                    if created.attachment_id.is_empty() || created.upload_url.is_empty() {
                        return Err(UploadError::Protocol(
                            "CreateUpload returned no attachment_id/upload_url".into(),
                        ));
                    }
                    let headers: BTreeMap<String, String> = created
                        .headers
                        .iter()
                        .map(|(k, v)| (k.clone(), v.clone()))
                        .collect();
                    put_upload(
                        &created.upload_url,
                        &created.method,
                        &headers,
                        &item.path,
                        item.size,
                        &upload_control,
                        Some(&mut send_progress),
                    )
                    .await?;
                    if upload_control.is_cancelled() {
                        return Err(UploadError::Canceled);
                    }
                    let _ = tx.send(Action::UploadPutDone {
                        local_id: task_local.clone(),
                    });
                    backend
                        .complete_upload(&created.attachment_id)
                        .await
                        .map_err(upload_error_from_messaging)
                } => res,
            };
            match result {
                Ok(attachment) => {
                    let _ = tx.send(Action::UploadCompleted {
                        local_id: task_local,
                        attachment,
                    });
                }
                Err(error) => {
                    let _ = tx.send(Action::UploadFailed {
                        local_id: task_local,
                        error,
                    });
                }
            }
        });
        self.upload_tasks.insert(local_id, handle);
    }
}

fn upload_error_from_messaging(err: MessagingError) -> UploadError {
    match err.code.as_str() {
        "invalid_filename" => UploadError::Invalid("invalid_filename"),
        "invalid_content_type" => UploadError::Invalid("invalid_content_type"),
        "attachment_empty" => UploadError::Invalid("attachment_empty"),
        "attachment_too_large" => UploadError::Invalid("attachment_too_large"),
        "upload_expired" => UploadError::Invalid("upload_expired"),
        _ => UploadError::Protocol(format!("{}: {}", err.code, err.message)),
    }
}
