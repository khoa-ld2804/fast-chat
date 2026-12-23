use super::*;

impl MessagingBackend {
    // ---------- Messages ----------

    /// Fetch an initial history page: latest messages below `room.last_seq + 1`
    /// (backend `before_seq` returns the newest page below the cursor).
    pub async fn initial_history(&self, room: &proto::Room) -> MsgResult<HistoryPage> {
        if room.last_seq <= 0 {
            return Ok(HistoryPage::default());
        }
        self.history(
            &room.id,
            0,
            room.last_seq.saturating_add(1),
            DEFAULT_HISTORY_LIMIT,
        )
        .await
    }

    pub async fn history(
        &self,
        room_id: &str,
        after_seq: i64,
        before_seq: i64,
        limit: u32,
    ) -> MsgResult<HistoryPage> {
        if room_id.is_empty() {
            return Err(MessagingError::new(
                "invalid_id",
                "room_id is required",
                false,
            ));
        }
        validate_history_range(after_seq, before_seq).map_err(MessagingError::from_code)?;
        let limit = normalize_history_limit(limit).map_err(MessagingError::from_code)?;
        let resp = self
            .rpc
            .message()
            .get_history(proto::GetHistoryRequest {
                room_id: room_id.to_owned(),
                after_seq,
                before_seq,
                limit,
            })
            .await
            .map_err(map_status)?
            .into_inner();
        let mut messages = resp.messages;
        messages.sort_by_key(|m| m.room_seq);
        Ok(HistoryPage {
            messages,
            has_more: resp.has_more,
            first_seq: resp.first_seq,
            last_seq: resp.last_seq,
        })
    }

    pub async fn older_history(&self, room_id: &str, before_seq: i64) -> MsgResult<HistoryPage> {
        if before_seq <= 1 {
            return Ok(HistoryPage::default());
        }
        self.history(&room_id.to_owned(), 0, before_seq, DEFAULT_HISTORY_LIMIT)
            .await
    }

    /// Catch-up after subscribe/reconnect/gap: loop `GetHistory(after_seq=...)`
    /// up to 5 pages (docs/04), returning `has_more` so the caller can re-queue.
    pub async fn catch_up(&self, room_id: &str, after_seq: i64) -> MsgResult<HistoryPage> {
        let mut out = HistoryPage::default();
        let mut cursor = after_seq.max(0);
        let mut has_more = false;
        for page in 0..5 {
            let resp = self.history(room_id, cursor, 0, MAX_HISTORY_LIMIT).await?;
            if resp.messages.is_empty() {
                has_more = false;
                break;
            }
            let next = resp.messages.last().map(|m| m.room_seq).unwrap_or(cursor);
            cursor = cursor.max(next);
            has_more = resp.has_more;
            out.messages.extend(resp.messages);
            out.last_seq = cursor;
            if page == 0 {
                out.first_seq = resp.first_seq;
            }
            if !has_more {
                break;
            }
        }
        out.has_more = has_more;
        out.messages.sort_by_key(|m| m.room_seq);
        Ok(out)
    }

    pub async fn send_message(
        &self,
        pending: &chat_core::store::PendingSend,
        kind: proto::MessageKind,
    ) -> MsgResult<proto::Message> {
        let resp = self
            .rpc
            .message()
            .send_message(proto::SendMessageRequest {
                room_id: pending.room_id.clone(),
                client_message_id: pending.client_message_id.clone(),
                kind: kind as i32,
                text: pending.text.clone(),
                attachment_ids: pending.attachment_ids.clone(),
                reply_to_message_id: pending.reply_to_message_id.clone(),
                task_refs: Vec::new(),
            })
            .await
            .map_err(map_status)?
            .into_inner();
        Ok(resp)
    }

    pub async fn edit_message(&self, message_id: &str, text: &str) -> MsgResult<proto::Message> {
        let request_id = uuid::Uuid::new_v4().to_string();
        self.rpc
            .message()
            .edit_message(proto::EditMessageRequest {
                message_id: message_id.to_owned(),
                text: text.to_owned(),
                client_request_id: request_id,
            })
            .await
            .map_err(map_status)
            .map(|r| r.into_inner())
    }

    pub async fn delete_message(&self, message_id: &str) -> MsgResult<()> {
        let request_id = uuid::Uuid::new_v4().to_string();
        validate_client_request_id(&request_id).map_err(MessagingError::from_code)?;
        self.rpc
            .message()
            .delete_message(proto::DeleteMessageRequest {
                message_id: message_id.to_owned(),
                client_request_id: request_id,
            })
            .await
            .map_err(map_status)?;
        Ok(())
    }

    pub async fn toggle_reaction(
        &self,
        message_id: &str,
        emoji: &str,
    ) -> MsgResult<proto::Message> {
        validate_emoji(emoji).map_err(MessagingError::from_code)?;
        self.rpc
            .message()
            .toggle_message_reaction(proto::ToggleMessageReactionRequest {
                message_id: message_id.to_owned(),
                emoji: emoji.to_owned(),
            })
            .await
            .map_err(map_status)
            .map(|r| r.into_inner())
    }

    pub async fn pin_message(&self, message_id: &str, pinned: bool) -> MsgResult<proto::Message> {
        self.rpc
            .message()
            .pin_message(proto::PinMessageRequest {
                message_id: message_id.to_owned(),
                pinned,
            })
            .await
            .map_err(map_status)
            .map(|r| r.into_inner())
    }
}
