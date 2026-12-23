use super::*;

impl MessagingBackend {
    // ---------- Attachments ----------

    pub async fn create_upload(
        &self,
        filename: &str,
        content_type: &str,
        size: u64,
        room_id: &str,
        purpose: proto::AttachmentPurpose,
    ) -> MsgResult<proto::CreateUploadResponse> {
        validate_upload(filename, content_type, size).map_err(MessagingError::from_code)?;
        let resp = self
            .rpc
            .attachment()
            .create_upload(proto::CreateUploadRequest {
                filename: filename.to_owned(),
                content_type: content_type.to_owned(),
                size,
                room_id: room_id.to_owned(),
                purpose: purpose as i32,
            })
            .await
            .map_err(map_status)?
            .into_inner();
        Ok(resp)
    }

    /// Run the full upload: CreateUpload -> real HTTP PUT -> CompleteUpload.
    ///
    /// `on_presigned` fires once the CreateUpload response is known so the UI
    /// can store the attachment id and PUT metadata; `on_progress` streams
    /// `(sent, total)`; `control` cancels the PUT.
    pub async fn upload_file(
        &self,
        item: &mut UploadItem,
        control: &crate::upload::UploadControl,
        on_presigned: &mut (dyn FnMut(&proto::CreateUploadResponse) + Send),
        on_progress: &mut (dyn FnMut(u64) + Send),
    ) -> crate::upload::UploadResult<proto::Attachment> {
        use crate::upload::UploadError;

        if item.filename.is_empty() || item.content_type.is_empty() {
            return Err(UploadError::Invalid("invalid_filename"));
        }
        validate_upload(&item.filename, &item.content_type, item.size)
            .map_err(UploadError::Invalid)?;
        if control.is_cancelled() {
            return Err(UploadError::Canceled);
        }
        let created = self
            .create_upload(
                &item.filename,
                &item.content_type,
                item.size,
                &item.room_id,
                proto::AttachmentPurpose::Message,
            )
            .await
            .map_err(|e| map_backend_upload_error(&e))?;
        if created.attachment_id.is_empty() || created.upload_url.is_empty() {
            return Err(UploadError::Protocol(
                "CreateUpload returned no attachment_id/upload_url".into(),
            ));
        }
        on_presigned(&created);
        let headers: BTreeMap<String, String> = created
            .headers
            .iter()
            .map(|(k, v)| (k.clone(), v.clone()))
            .collect();
        let mut send_progress = |sent: u64, _total: u64| on_progress(sent);
        crate::upload::put_upload(
            &created.upload_url,
            &created.method,
            &headers,
            &item.path,
            item.size,
            control,
            Some(&mut send_progress),
        )
        .await?;
        if control.is_cancelled() {
            return Err(UploadError::Canceled);
        }
        let attachment = self
            .complete_upload(&created.attachment_id)
            .await
            .map_err(|e| map_backend_upload_error(&e))?;
        Ok(attachment)
    }

    pub async fn complete_upload(&self, attachment_id: &str) -> MsgResult<proto::Attachment> {
        self.rpc
            .attachment()
            .complete_upload(proto::CompleteUploadRequest {
                attachment_id: attachment_id.to_owned(),
            })
            .await
            .map_err(map_status)
            .map(|r| r.into_inner())
    }

    /// Refresh a short-lived presigned download URL by re-calling the
    /// idempotent `CompleteUpload` (READY attachments return a fresh URL).
    pub async fn refresh_attachment_url(
        &self,
        attachment_id: &str,
    ) -> MsgResult<proto::Attachment> {
        self.complete_upload(attachment_id).await
    }

    /// Fetch the current user (`SessionService.GetMe`) during bootstrap.
    pub async fn get_me(&self) -> MsgResult<proto::User> {
        self.rpc
            .session()
            .get_me(proto::GetMeRequest {})
            .await
            .map_err(map_status)
            .map(|r| r.into_inner())
    }
}

fn map_backend_upload_error(err: &MessagingError) -> crate::upload::UploadError {
    let retryable = err.retryable;
    match err.code.as_str() {
        "invalid_filename" => crate::upload::UploadError::Invalid("invalid_filename"),
        "invalid_content_type" => crate::upload::UploadError::Invalid("invalid_content_type"),
        "attachment_empty" => crate::upload::UploadError::Invalid("attachment_empty"),
        "attachment_too_large" => crate::upload::UploadError::Invalid("attachment_too_large"),
        "upload_expired" => {
            if retryable {
                crate::upload::UploadError::Protocol(err.message.clone())
            } else {
                crate::upload::UploadError::Invalid("upload_expired")
            }
        }
        _ => crate::upload::UploadError::Protocol(format!("{}: {}", err.code, err.message)),
    }
}
