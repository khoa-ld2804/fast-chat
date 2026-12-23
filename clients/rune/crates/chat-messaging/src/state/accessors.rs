use super::*;

impl MessagingState {
    // ---------- Public read helpers for views / integration ----------

    pub fn me(&self) -> Option<&proto::User> {
        self.store.me.as_ref()
    }

    pub fn me_id(&self) -> &str {
        self.store.me.as_ref().map(|u| u.id.as_str()).unwrap_or("")
    }

    pub fn active_room(&self) -> Option<&proto::Room> {
        self.selected_room_id
            .as_deref()
            .and_then(|id| self.store.room(id))
    }

    pub fn history(&self, room_id: &str) -> HistoryState {
        self.history.get(room_id).cloned().unwrap_or_default()
    }

    pub fn is_selected(&self, room_id: &str) -> bool {
        self.selected_room_id.as_deref() == Some(room_id)
    }

    pub fn unread_count(&self, room_id: &str) -> u32 {
        let Some(room) = self.store.room(room_id) else {
            return 0;
        };
        let read = self.store.last_read_seq(room_id);
        let seq = room.last_seq.max(self.store.last_seq(room_id));
        if seq <= read {
            0
        } else {
            (seq - read).min(u32::MAX as i64) as u32
        }
    }

    pub fn role_for(&self, room: &proto::Room, user_id: &str) -> proto::MemberRole {
        if !room.owner_id.is_empty() && room.owner_id == user_id {
            return proto::MemberRole::Owner;
        }
        if let Some(member) = self
            .room_members
            .get(&room.id)
            .and_then(|members| members.get(user_id))
        {
            let role =
                proto::MemberRole::try_from(member.role).unwrap_or(proto::MemberRole::Member);
            if role != proto::MemberRole::Unspecified {
                return role;
            }
        }
        proto::MemberRole::Member
    }

    pub fn can_manage_room(&self, room: &proto::Room, user_id: &str) -> bool {
        matches!(
            self.role_for(room, user_id),
            proto::MemberRole::Owner | proto::MemberRole::Admin
        )
    }

    pub fn can_moderate_message(&self, room: &proto::Room, message: &proto::Message) -> bool {
        message.sender_id == self.me_id() || self.can_manage_room(room, self.me_id())
    }

    pub fn attachment_url<'a>(&'a self, attachment: &'a proto::Attachment) -> &'a str {
        self.attachment_urls
            .get(&attachment.id)
            .map(String::as_str)
            .unwrap_or(attachment.download_url.as_str())
    }

    pub fn room_uploads(&self, room_id: &str) -> Vec<&UploadItem> {
        self.uploads
            .iter()
            .filter(|u| u.room_id == room_id)
            .collect()
    }

    pub fn upload(&self, local_id: &str) -> Option<&UploadItem> {
        self.uploads.iter().find(|u| u.local_id == local_id)
    }

    pub fn ready_attachments(&self, room_id: &str) -> Vec<proto::Attachment> {
        self.uploads
            .iter()
            .filter(|u| u.room_id == room_id && u.stage == UploadStage::Ready)
            .filter_map(|u| u.attachment.clone())
            .collect()
    }

    pub fn is_sending(&self, client_message_id: &str) -> bool {
        self.sending.contains(client_message_id)
    }

    /// Best-effort display label for a user id (display name when known,
    /// otherwise a short id suffix). The messaging proto exposes no user
    /// directory RPC beyond `GetMe`/events; callers may populate `users`.
    pub fn user_label(&self, user_id: &str) -> String {
        if let Some(user) = self.users.get(user_id) {
            if !user.display_name.is_empty() {
                return user.display_name.clone();
            }
            if !user.handle.is_empty() {
                return format!("@{}", user.handle);
            }
        }
        if user_id == self.me_id() {
            return "You".into();
        }
        if user_id.is_empty() {
            return "Unknown".into();
        }
        let short: String = user_id.chars().take(8).collect();
        format!("User {short}")
    }

    // ---------- Integration-friendly controller helpers ----------

    pub fn send_current_composer(&mut self) {
        let text = self.composer.text.clone();
        self.dispatch(Action::SendMessage { text });
    }

    pub fn submit_current_edit(&mut self) {
        let text = self.edit_text.text.clone();
        self.dispatch(Action::SubmitEdit { text });
    }

    pub fn attach_files(&mut self, files: Vec<PickedFile>) {
        self.dispatch(Action::AttachmentsPicked { files });
    }

    pub fn submit_new_room(&mut self) {
        self.dispatch(Action::CreateRoomFromPanel);
    }

    pub fn reload(&mut self) {
        self.dispatch(Action::ReloadWorkspaces);
    }

    pub fn send_error(&self, client_message_id: &str) -> Option<&MessagingError> {
        self.send_errors.get(client_message_id)
    }

    /// Typing user ids for a room (expired entries filtered when `now_ms > 0`).
    pub fn typing_users(&self, room_id: &str) -> Vec<String> {
        let me = self.me_id().to_owned();
        self.store
            .typing(room_id)
            .into_iter()
            .filter(|(uid, _)| *uid != me)
            .filter(|(_, sent_at)| self.now_ms <= 0 || self.now_ms - *sent_at <= TYPING_TTL_MS)
            .map(|(uid, _)| uid.to_owned())
            .collect()
    }

    /// Whether a user id is currently online in this room.
    pub fn is_online(&self, room_id: &str, user_id: &str) -> bool {
        self.store.presence(room_id).iter().any(|id| id == user_id)
    }

    pub fn is_typing_locally(&self) -> bool {
        self.local_typing.is_some()
    }

    /// Selected room's oldest loaded seq (for LoadOlder effect callers).
    pub fn oldest_seq(&self, room_id: &str) -> Option<i64> {
        self.store.messages(room_id).first().map(|m| m.room_seq)
    }

    /// The message currently being replied to.
    pub fn reply_message(&self) -> Option<&proto::Message> {
        let room = self.selected_room_id.as_deref()?;
        let id = self.reply_to.as_deref()?;
        self.store.message(room, id)
    }

    pub fn edit_message(&self) -> Option<&proto::Message> {
        let room = self.selected_room_id.as_deref()?;
        let id = self.edit_target.as_deref()?;
        self.store.message(room, id)
    }

    /// Refresh realtime subscription intent from current state (integration
    /// helper for `RealtimeHandle::update_channels`).
    pub fn realtime_channels(&self) -> chat_core::realtime::RealtimeChannels {
        let user_id = self.store.me.as_ref().map(|u| u.id.clone());
        let room_ids: Vec<String> = self
            .store
            .rooms()
            .into_iter()
            .map(|r| r.id.clone())
            .collect();
        chat_core::realtime::RealtimeChannels::new(user_id, room_ids, [] as [&str; 0])
    }
}
