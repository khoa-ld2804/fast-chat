use super::*;

impl MessagingState {
    // ---------- Realtime application ----------

    /// Apply an update from the shared Centrifugo worker
    /// (`chat_core::realtime::RealtimeUpdate`).
    pub fn apply_realtime_update(&mut self, update: RealtimeUpdate) {
        match update {
            RealtimeUpdate::Status(status) => {
                self.reduce(Action::RealtimeStatus(status));
            }
            RealtimeUpdate::Connected { .. } => {
                self.connection = ConnectionPhase::Online;
            }
            RealtimeUpdate::Subscribed { channel, .. } => {
                self.reduce(Action::RealtimeSubscribed { channel });
            }
            RealtimeUpdate::Publication { event, .. } => {
                self.reduce(Action::RealtimeEvent(event));
            }
            RealtimeUpdate::PresenceInvalidated { channel } => {
                if let Some(room_id) = channel.strip_prefix("room:") {
                    self.reduce(Action::PresenceInvalidated {
                        room_id: room_id.to_owned(),
                    });
                }
            }
            RealtimeUpdate::Disconnected { will_reconnect, .. } => {
                self.connection = if will_reconnect {
                    ConnectionPhase::Reconnecting
                } else {
                    ConnectionPhase::Offline
                };
            }
            RealtimeUpdate::Error(err) => {
                self.last_error = Some(MessagingError::from_core(&err));
                if self.connection == ConnectionPhase::ConnectingRpc {
                    self.connection = ConnectionPhase::OnlineNoRealtime;
                }
            }
        }
    }

    pub(super) fn apply_realtime_event(&mut self, event: RealtimeEvent) {
        match event {
            RealtimeEvent::Room(room_event) => self.apply_room_event(room_event),
            RealtimeEvent::Typing(typing) => {
                if typing.user_id == self.me_id() {
                    return;
                }
                self.store.apply_event(&RealtimeEvent::Typing(typing));
            }
            RealtimeEvent::Presence(presence) => {
                self.store.apply_event(&RealtimeEvent::Presence(presence));
            }
            RealtimeEvent::User(user_event) => {
                self.store
                    .apply_event(&RealtimeEvent::User(user_event.clone()));
                match &user_event.payload {
                    Some(proto::user_event::Payload::ReadState(rs)) => {
                        self.last_mark_read_sent
                            .insert(rs.room_id.clone(), rs.last_read_seq);
                    }
                    Some(proto::user_event::Payload::MembershipChanged(change)) => {
                        if change.room_event == "left" || change.room_event == "removed" {
                            self.cleanup_room(&change.room_id);
                            self.push_realtime_channels();
                        } else if change.room_event == "joined" || change.room_event == "added" {
                            self.push_effect(Effect::LoadRooms {
                                workspace_id: self.active_workspace_id.clone(),
                            });
                        }
                    }
                    Some(proto::user_event::Payload::SessionRevoked(_)) => {
                        self.last_error = Some(MessagingError::new(
                            "session_revoked",
                            "Session revoked. Sign in again.",
                            false,
                        ));
                    }
                    _ => {}
                }
            }
            RealtimeEvent::Project(project) => {
                self.store.apply_event(&RealtimeEvent::Project(project));
            }
        }
    }

    pub(super) fn apply_room_event(&mut self, event: proto::RoomEvent) {
        let room_id = event.room_id.clone();
        let result = self.store.apply_room_event(&event);
        match result {
            chat_core::store::StoreApply::Applied => {
                self.after_room_event_applied(&event);
            }
            chat_core::store::StoreApply::Duplicate => {}
            chat_core::store::StoreApply::Gap { .. } => {
                self.store.note_room_seq(&room_id, event.room_seq);
                self.buffer_gap_event(event);
                self.queue_catch_up(room_id);
            }
            chat_core::store::StoreApply::Ignored => {}
        }
    }

    pub(super) fn after_room_event_applied(&mut self, event: &proto::RoomEvent) {
        let room_id = event.room_id.clone();
        // Broadcast events are viewer-neutral (mine=false); ignore
        // client_message_id confirmations only through store.
        if let Some(proto::room_event::Payload::Message(message)) = &event.payload {
            if !message.client_message_id.is_empty() {
                if self
                    .store
                    .remove_pending(&message.client_message_id)
                    .is_some()
                {
                    self.sending.remove(&message.client_message_id);
                    self.pending_kinds.remove(&message.client_message_id);
                    self.send_errors.remove(&message.client_message_id);
                }
            }
        }
        if let Some(room) = self.store.room(&room_id).cloned() {
            let mut updated = room;
            updated.last_seq = updated.last_seq.max(event.room_seq);
            if event.committed_at_ms > 0 {
                updated.last_activity_at_ms =
                    updated.last_activity_at_ms.max(event.committed_at_ms);
            }
            self.store.upsert_room(updated);
        }
        if self.is_selected(&room_id) {
            self.queue_mark_read(&room_id);
        }
    }
}
