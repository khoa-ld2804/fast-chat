use super::*;

impl MessagingState {
    pub(super) fn reduce_messages(&mut self, action: Action) {
        match action {
            Action::SendMessage { text } => self.send_message(text),
            Action::PendingAcked {
                client_message_id,
                message,
            } => {
                let room_id = message.room_id.clone();
                self.store.confirm_pending(&client_message_id, message);
                self.pending_kinds.remove(&client_message_id);
                self.sending.remove(&client_message_id);
                self.send_errors.remove(&client_message_id);
                if self.is_selected(&room_id) {
                    self.queue_mark_read(&room_id);
                }
            }
            Action::MessageFailed {
                client_message_id,
                error,
            } => {
                self.sending.remove(&client_message_id);
                self.store
                    .fail_pending(&client_message_id, error.message.clone());
                if self
                    .store
                    .pending()
                    .iter()
                    .any(|p| p.client_message_id == client_message_id)
                {
                    self.send_errors.insert(client_message_id, error.clone());
                }
                self.last_error = Some(error);
            }
            Action::RetryPending { client_message_id } => {
                let Some(pending) = self
                    .store
                    .pending()
                    .into_iter()
                    .find(|p| p.client_message_id == client_message_id)
                    .cloned()
                else {
                    return;
                };
                let kind = self
                    .pending_kinds
                    .get(&client_message_id)
                    .copied()
                    .unwrap_or_else(|| {
                        if pending.attachment_ids.is_empty() {
                            proto::MessageKind::Text
                        } else {
                            proto::MessageKind::File
                        }
                    });
                self.sending.insert(client_message_id.clone());
                self.send_errors.remove(&client_message_id);
                self.push_effect(Effect::Send { pending, kind });
            }
            Action::DismissPending { client_message_id } => {
                self.store.remove_pending(&client_message_id);
                self.pending_kinds.remove(&client_message_id);
                self.sending.remove(&client_message_id);
                self.send_errors.remove(&client_message_id);
            }
            Action::StartEdit { message_id } => {
                let Some(room_id) = self.selected_room_id.clone() else {
                    return;
                };
                let Some(message) = self.store.message(&room_id, &message_id).cloned() else {
                    self.last_error = Some(MessagingError::from_code("message_not_found"));
                    return;
                };
                if message.sender_id != self.me_id()
                    || message.deleted_at.is_some()
                    || proto::MessageKind::try_from(message.kind) == Ok(proto::MessageKind::System)
                {
                    self.last_error = Some(MessagingError::new(
                        "not_allowed",
                        "You can only edit your own text message.",
                        false,
                    ));
                    return;
                }
                self.edit_target = Some(message_id);
                self.edit_text = TextEdit::new(message.text);
                self.reply_to = None;
            }
            Action::SubmitEdit { text } => self.submit_edit(text),
            Action::CancelEdit => {
                self.edit_target = None;
                self.edit_text = TextEdit::new("");
            }
            Action::DeleteMessage { message_id } => {
                let Some(room_id) = self.selected_room_id.clone() else {
                    return;
                };
                let Some(room) = self.store.room(&room_id).cloned() else {
                    return;
                };
                let Some(message) = self.store.message(&room_id, &message_id).cloned() else {
                    self.last_error = Some(MessagingError::from_code("message_not_found"));
                    return;
                };
                if message.deleted_at.is_some() {
                    return;
                }
                if !self.can_moderate_message(&room, &message) {
                    self.last_error = Some(MessagingError::new(
                        "not_allowed",
                        "You cannot delete this message.",
                        false,
                    ));
                    return;
                }
                self.push_effect(Effect::Delete { message_id });
            }
            Action::ToggleReaction { message_id, emoji } => {
                if let Err(code) = validate_emoji(&emoji) {
                    self.last_error = Some(MessagingError::from_code(code));
                    return;
                }
                let exists = self
                    .selected_room_id
                    .as_deref()
                    .and_then(|room| self.store.message(room, &message_id))
                    .is_some();
                if !exists {
                    // Also allow reacting from lists where selected may differ.
                    if !self
                        .store
                        .rooms()
                        .iter()
                        .any(|r| self.store.message(&r.id, &message_id).is_some())
                    {
                        self.last_error = Some(MessagingError::from_code("message_not_found"));
                        return;
                    }
                }
                self.push_effect(Effect::ToggleReaction { message_id, emoji });
            }
            Action::TogglePin { message_id } => {
                let room = self
                    .store
                    .rooms()
                    .into_iter()
                    .find(|r| self.store.message(&r.id, &message_id).is_some())
                    .cloned();
                let Some(room) = room else {
                    self.last_error = Some(MessagingError::from_code("message_not_found"));
                    return;
                };
                let Some(message) = self.store.message(&room.id, &message_id) else {
                    return;
                };
                if message.deleted_at.is_some() {
                    return;
                }
                self.push_effect(Effect::Pin {
                    message_id,
                    pinned: !message.pinned,
                });
            }
            Action::SetReply { message_id } => {
                self.reply_to = message_id;
                if self.reply_to.is_some() {
                    self.edit_target = None;
                }
            }
            Action::MessageUpserted(message) => {
                if let Some(target) = self.edit_target.clone() {
                    if target == message.id {
                        self.edit_target = None;
                        self.edit_text = TextEdit::new("");
                    }
                }
                let room_id = message.room_id.clone();
                self.store.confirm_pending("", message);
                if self.is_selected(&room_id) {
                    self.queue_mark_read(&room_id);
                }
            }
            Action::MessageDeleted { message_id } => {
                let found = self
                    .store
                    .rooms()
                    .into_iter()
                    .find_map(|r| self.store.message(&r.id, &message_id).cloned());
                if let Some(mut msg) = found {
                    msg.text.clear();
                    msg.deleted_at = Some(prost_types::Timestamp {
                        seconds: self.now_ms.div_euclid(1000),
                        nanos: (self.now_ms.rem_euclid(1000) * 1_000_000) as i32,
                    });
                    if self.edit_target.as_deref() == Some(message_id.as_str()) {
                        self.edit_target = None;
                        self.edit_text = TextEdit::new("");
                    }
                    self.store.confirm_pending("", msg);
                }
            }
            Action::MessageActionFailed(error) => {
                self.last_error = Some(error);
            }

            Action::ReadState(rs) => {
                self.store.set_last_read_seq(&rs.room_id, rs.last_read_seq);
                self.last_mark_read_sent
                    .insert(rs.room_id.clone(), rs.last_read_seq);
            }
            Action::ReadStateFailed { room_id } => {
                self.last_mark_read_sent.remove(&room_id);
            }
            Action::TypingActivity { room_id } => {
                let Some(room_id) = room_id.or_else(|| self.selected_room_id.clone()) else {
                    return;
                };
                if self.store.room(&room_id).is_none() {
                    return;
                }
                let last = self
                    .last_typing_sent
                    .get(&room_id)
                    .copied()
                    .unwrap_or(-1_000_000);
                if self.now_ms - last < TYPING_SEND_INTERVAL_MS {
                    return;
                }
                self.last_typing_sent.insert(room_id.clone(), self.now_ms);
                self.local_typing = Some((room_id.clone(), self.now_ms));
                self.push_effect(Effect::SendTyping {
                    room_id,
                    typing: true,
                });
            }
            Action::TypingStopped { room_id } => {
                let room_id = room_id.or_else(|| self.selected_room_id.clone());
                if let Some(room_id) = room_id {
                    if self.local_typing.as_ref().map(|(r, _)| r) == Some(&room_id) {
                        self.local_typing = None;
                        self.push_effect(Effect::SendTyping {
                            room_id,
                            typing: false,
                        });
                    }
                }
            }
            Action::PresenceLoaded {
                room_id,
                user_ids,
                updated_at_ms,
            } => {
                self.store
                    .apply_event(&RealtimeEvent::Presence(proto::PresenceEvent {
                        room_id,
                        user_ids,
                        updated_at_ms,
                    }));
            }

            Action::AttachmentsPicked { files } => self.attachments_picked(files),
            Action::RetryUpload { local_id } => {
                if let Some(item) = self.uploads.iter_mut().find(|u| u.local_id == local_id) {
                    if item.start() {
                        self.push_effect(Effect::StartUpload { local_id });
                    }
                }
            }
            Action::CancelUpload { local_id } => {
                if let Some(item) = self.uploads.iter_mut().find(|u| u.local_id == local_id) {
                    let was_active = item.is_active();
                    item.cancel();
                    if was_active {
                        self.push_effect(Effect::CancelUploadTransport { local_id });
                    }
                }
            }
            Action::RemoveUpload { local_id } => {
                let was_active = self
                    .uploads
                    .iter()
                    .find(|u| u.local_id == local_id)
                    .map(|u| u.is_active())
                    .unwrap_or(false);
                if was_active {
                    self.push_effect(Effect::CancelUploadTransport {
                        local_id: local_id.clone(),
                    });
                }
                self.uploads.retain(|u| u.local_id != local_id);
            }
            Action::UploadPresigned {
                local_id,
                attachment_id,
                upload_url,
                method,
                headers,
                expires_at_ms,
            } => {
                if let Some(item) = self.uploads.iter_mut().find(|u| u.local_id == local_id) {
                    item.set_presigned(attachment_id, upload_url, method, headers, expires_at_ms);
                }
            }
            Action::UploadProgress { local_id, sent } => {
                if let Some(item) = self.uploads.iter_mut().find(|u| u.local_id == local_id) {
                    item.set_progress(sent);
                }
            }
            Action::UploadPutDone { local_id } => {
                if let Some(item) = self.uploads.iter_mut().find(|u| u.local_id == local_id) {
                    item.put_complete();
                }
            }
            Action::UploadCompleted {
                local_id,
                attachment,
            } => {
                if let Some(item) = self.uploads.iter_mut().find(|u| u.local_id == local_id) {
                    if item.complete(attachment.clone()) && !attachment.download_url.is_empty() {
                        self.attachment_urls
                            .insert(attachment.id.clone(), attachment.download_url.clone());
                    }
                }
            }
            Action::UploadFailed { local_id, error } => {
                if let Some(item) = self.uploads.iter_mut().find(|u| u.local_id == local_id) {
                    if item.stage == UploadStage::Canceled {
                        return;
                    }
                    if error == UploadError::Canceled {
                        item.cancel();
                    } else {
                        item.fail(error.code(), error.message(), error.retryable());
                    }
                }
            }
            Action::RefreshAttachment { attachment_id } => {
                if !attachment_id.is_empty() {
                    self.push_effect(Effect::RefreshAttachment { attachment_id });
                }
            }
            Action::AttachmentRefreshed {
                attachment_id,
                attachment,
            } => {
                if !attachment.download_url.is_empty() {
                    self.attachment_urls
                        .insert(attachment_id.clone(), attachment.download_url.clone());
                }
                for item in &mut self.uploads {
                    if item.attachment_id.as_deref() == Some(attachment_id.as_str()) {
                        if let Some(existing) = item.attachment.as_mut() {
                            existing.download_url = attachment.download_url.clone();
                        }
                    }
                }
            }
            Action::AttachmentActionFailed(error) => {
                self.last_error = Some(error);
            }
            _ => {}
        }
    }
}
