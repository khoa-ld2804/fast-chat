use super::*;

impl MessagingState {
    pub(super) fn push_realtime_channels(&mut self) {
        let user_id = self.store.me.as_ref().map(|u| u.id.clone());
        let room_ids: Vec<String> = self.store.rooms().iter().map(|r| r.id.clone()).collect();
        self.push_effect(Effect::UpdateRealtimeChannels { user_id, room_ids });
    }

    pub(super) fn save_draft_for_selected(&mut self) {
        if let Some(room_id) = self.selected_room_id.clone() {
            let text = self.composer.text.clone();
            if text.trim().is_empty() {
                self.drafts.remove(&room_id);
            } else {
                self.drafts.insert(room_id, text);
            }
        }
    }

    pub(super) fn cleanup_room(&mut self, room_id: &str) {
        self.store.remove_room(room_id);
        self.history.remove(room_id);
        self.room_members.remove(room_id);
        self.uploads.retain(|u| u.room_id != room_id);
        self.last_mark_read_sent.remove(room_id);
        self.last_typing_sent.remove(room_id);
        if self.selected_room_id.as_deref() == Some(room_id) {
            self.selected_room_id = None;
            self.reply_to = None;
            self.edit_target = None;
            self.edit_text = TextEdit::new("");
            self.composer = TextEdit::new("");
        }
    }

    pub(super) fn request_load_room(&mut self, room_id: String) {
        let hist = self.history.entry(room_id.clone()).or_default();
        if hist.initial_loaded || hist.loading_initial {
            return;
        }
        hist.loading_initial = true;
        hist.error = None;
        self.push_effect(Effect::LoadRoom { room_id });
    }

    pub(super) fn request_load_older(&mut self, room_id: String) {
        let Some(before_seq) = self.oldest_seq(&room_id) else {
            return;
        };
        let hist = self.history.entry(room_id.clone()).or_default();
        if !hist.initial_loaded || hist.loading_older || !hist.has_more || hist.loading_initial {
            return;
        }
        if before_seq <= 1 {
            hist.has_more = false;
            return;
        }
        hist.loading_older = true;
        self.push_effect(Effect::LoadOlder {
            room_id,
            before_seq,
        });
    }

    pub(super) fn queue_catch_up(&mut self, room_id: String) {
        let target = self
            .store
            .room_last_seq(&room_id)
            .max(self.store.last_seq(&room_id));
        let hist = self.history.entry(room_id.clone()).or_default();
        hist.catch_up_target = hist.catch_up_target.max(target);
        if hist.catch_up_inflight {
            return;
        }
        hist.catch_up_inflight = true;
        hist.stale_gap = true;
        self.push_effect(Effect::CatchUp { room_id });
    }

    /// Replay buffered out-of-order events now that history/catch-up has
    /// advanced the contiguous watermark: snapshots at or below the watermark
    /// apply idempotently; events exactly at `last_seq + 1` apply through the
    /// sequence gate; anything further ahead triggers another catch-up.
    pub(super) fn flush_buffered_events(&mut self, room_id: &str) {
        loop {
            let Some(hist) = self.history.get_mut(room_id) else {
                return;
            };
            if hist.pending_events.is_empty() {
                return;
            }
            hist.pending_events.sort_by_key(|e| e.room_seq);
            let last = self.store.last_seq(room_id);
            let next_seq = hist.pending_events[0].room_seq;
            if next_seq <= last {
                let event = hist.pending_events.remove(0);
                self.store.apply_broadcast_snapshot(&event);
                self.after_room_event_applied(&event);
            } else if next_seq == last + 1 {
                let event = hist.pending_events.remove(0);
                match self.store.apply_room_event(&event) {
                    chat_core::store::StoreApply::Applied => {
                        self.after_room_event_applied(&event);
                    }
                    chat_core::store::StoreApply::Duplicate
                    | chat_core::store::StoreApply::Ignored => {}
                    chat_core::store::StoreApply::Gap { .. } => {
                        self.history
                            .entry(room_id.to_owned())
                            .or_default()
                            .pending_events
                            .insert(0, event);
                        self.history
                            .entry(room_id.to_owned())
                            .or_default()
                            .stale_gap = true;
                        self.queue_catch_up(room_id.to_owned());
                        return;
                    }
                }
            } else {
                let hist = self.history.entry(room_id.to_owned()).or_default();
                hist.stale_gap = true;
                self.queue_catch_up(room_id.to_owned());
                return;
            }
        }
    }

    pub(super) fn buffer_gap_event(&mut self, event: proto::RoomEvent) {
        const MAX_PENDING_EVENTS: usize = 1024;
        let hist = self.history.entry(event.room_id.clone()).or_default();
        hist.pending_events.push(event);
        if hist.pending_events.len() > MAX_PENDING_EVENTS {
            hist.pending_events.remove(0);
        }
    }

    pub(super) fn queue_mark_read(&mut self, room_id: &str) {
        let Some(room) = self.store.room(room_id) else {
            return;
        };
        let up_to = room.last_seq.max(self.store.last_seq(room_id));
        let read = self.store.last_read_seq(room_id);
        let sent = self
            .last_mark_read_sent
            .get(room_id)
            .copied()
            .unwrap_or(read);
        if up_to <= read || up_to <= sent {
            return;
        }
        self.last_mark_read_sent.insert(room_id.to_owned(), up_to);
        self.push_effect(Effect::MarkRead {
            room_id: room_id.to_owned(),
            up_to_seq: up_to,
        });
    }

    pub(super) fn send_message(&mut self, text: String) {
        let Some(room_id) = self.selected_room_id.clone() else {
            self.last_error = Some(MessagingError::new(
                "room_not_found",
                "Select a room first.",
                false,
            ));
            return;
        };
        if self.store.room(&room_id).is_none() {
            self.last_error = Some(MessagingError::from_code("room_not_found"));
            return;
        }
        // Block leaving attachments in-flight; failed/canceled chips can be
        // removed or retried without blocking text sends.
        if self
            .uploads
            .iter()
            .any(|u| u.room_id == room_id && u.is_active())
        {
            self.last_error = Some(MessagingError::from_code("upload_in_progress"));
            return;
        }
        let ready: Vec<proto::Attachment> = self
            .uploads
            .iter()
            .filter(|u| u.room_id == room_id && u.stage == UploadStage::Ready)
            .filter_map(|u| u.attachment.clone())
            .collect();
        let kinds: Vec<&str> = ready.iter().map(|a| a.content_type.as_str()).collect();
        let kind = infer_message_kind(&kinds);
        // Contract: message text is never mutated (no trim/NFC).
        let body = text;
        if let Err(code) = validate_message_body(kind, &body, ready.len()) {
            self.last_error = Some(MessagingError::from_code(code));
            return;
        }
        let client_message_id = uuid::Uuid::new_v4().to_string();
        let attachment_ids: Vec<String> = ready.iter().map(|a| a.id.clone()).collect();
        let reply_to = self.reply_to.clone().unwrap_or_default();
        let pending = PendingSend {
            client_message_id: client_message_id.clone(),
            room_id: room_id.clone(),
            text: body,
            reply_to_message_id: reply_to,
            attachment_ids,
            attempts: 0,
            last_error: None,
        };
        self.store.queue_pending(pending.clone());
        self.pending_kinds.insert(client_message_id.clone(), kind);
        self.sending.insert(client_message_id.clone());
        self.send_errors.remove(&client_message_id);
        self.reply_to = None;
        self.composer = TextEdit::new("");
        self.drafts.remove(&room_id);
        self.uploads
            .retain(|u| !(u.room_id == room_id && u.stage == UploadStage::Ready));
        self.last_error = None;
        self.push_effect(Effect::Send { pending, kind });
    }

    pub(super) fn submit_edit(&mut self, text: String) {
        let Some(room_id) = self.selected_room_id.clone() else {
            return;
        };
        let Some(message_id) = self.edit_target.clone() else {
            return;
        };
        let Some(message) = self.store.message(&room_id, &message_id).cloned() else {
            self.edit_target = None;
            self.last_error = Some(MessagingError::from_code("message_not_found"));
            return;
        };
        if message.sender_id != self.me_id() {
            self.last_error = Some(MessagingError::new(
                "not_allowed",
                "You can only edit your own messages.",
                false,
            ));
            return;
        }
        // Contract: message text is never mutated (no trim/NFC). Compare the
        // raw text for the no-op edit; validate the raw text as-is.
        let body = text;
        if body == message.text {
            // Web parity: no-op edit closes the editor without an RPC.
            self.edit_target = None;
            self.edit_text = TextEdit::new("");
            return;
        }
        if body.trim().is_empty() {
            self.last_error = Some(MessagingError::from_code("text_empty"));
            return;
        }
        if let Err(code) = crate::limits::validate_message_text(&body) {
            self.last_error = Some(MessagingError::from_code(code));
            return;
        }
        self.last_error = None;
        self.push_effect(Effect::Edit {
            message_id,
            text: body,
        });
    }

    pub(super) fn attachments_picked(&mut self, files: Vec<PickedFile>) {
        let Some(room_id) = self.selected_room_id.clone() else {
            self.notice = Some("Open a room before attaching files.".into());
            return;
        };
        if files.is_empty() {
            return;
        }
        let mut existing = self
            .uploads
            .iter()
            .filter(|u| {
                u.room_id == room_id
                    && u.stage != UploadStage::Failed
                    && u.stage != UploadStage::Canceled
            })
            .count();
        let mut rejected: Vec<String> = Vec::new();
        let mut started: Vec<String> = Vec::new();
        for file in files {
            if existing >= MAX_ATTACHMENTS_PER_MESSAGE {
                rejected.push(format!("{}: attachments_invalid", file.display_name));
                continue;
            }
            let local_id = self.next_local_id();
            match UploadItem::from_picked(local_id.clone(), room_id.clone(), &file) {
                Ok(mut item) => {
                    if item.start() {
                        existing += 1;
                        started.push(local_id.clone());
                        self.uploads.push(item);
                    }
                }
                Err(code) => rejected.push(format!("{}: {code}", file.display_name)),
            }
        }
        if !rejected.is_empty() {
            self.notice = Some(format!("Rejected: {}", rejected.join(", ")));
        } else {
            self.notice = None;
        }
        for local_id in started {
            self.push_effect(Effect::StartUpload { local_id });
        }
    }

    pub(super) fn next_local_id(&mut self) -> String {
        let id = format!("local-upload-{}", self.next_local_seq);
        self.next_local_seq = self.next_local_seq.saturating_add(1);
        id
    }
}
