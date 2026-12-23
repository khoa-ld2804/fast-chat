use super::*;

impl MessagingState {
    pub(super) fn reduce(&mut self, action: Action) {
        match action {
            Action::SetConnection(phase) => {
                self.connection = phase;
            }
            Action::RealtimeStatus(status) => {
                self.connection = ConnectionPhase::from(status);
            }
            Action::RealtimeEvent(event) => self.apply_realtime_event(event),
            Action::RealtimeSubscribed { channel } => {
                if let Some(room_id) = channel.strip_prefix("room:") {
                    let loaded = self.history(room_id).initial_loaded;
                    if loaded {
                        self.queue_catch_up(room_id.to_owned());
                    }
                    self.push_effect(Effect::GetPresence {
                        room_id: room_id.to_owned(),
                    });
                }
            }
            Action::PresenceInvalidated { room_id } => {
                if self.store.room(&room_id).is_some() {
                    self.push_effect(Effect::GetPresence { room_id });
                }
            }
            Action::Tick { now_ms } => {
                self.now_ms = now_ms;
                if let Some((room_id, sent_at)) = self.local_typing.clone() {
                    if now_ms - sent_at >= TYPING_SEND_INTERVAL_MS {
                        self.push_effect(Effect::SendTyping {
                            room_id,
                            typing: false,
                        });
                        self.local_typing = None;
                    }
                }
            }
            Action::ClearError => {
                self.last_error = None;
                self.notice = None;
            }

            Action::ReloadWorkspaces => {
                self.last_error = None;
                self.push_effect(Effect::LoadWorkspaces);
            }
            Action::WorkspacesLoaded {
                workspaces,
                active_workspace_id,
            } => {
                self.workspaces = workspaces;
                if let Some(me) = self.store.me.clone() {
                    self.users.insert(me.id.clone(), me);
                }
                let active = active_workspace_id
                    .filter(|id| self.workspaces.iter().any(|w| &w.id == id))
                    .or_else(|| self.workspaces.first().map(|w| w.id.clone()));
                self.active_workspace_id = active.clone();
                self.rooms_loaded = false;
                self.push_effect(Effect::LoadRooms {
                    workspace_id: active,
                });
            }
            Action::WorkspacesFailed(error) => {
                self.last_error = Some(error);
            }
            Action::SelectWorkspace { workspace_id } => {
                if self.active_workspace_id == workspace_id {
                    return;
                }
                self.active_workspace_id = workspace_id.clone();
                self.rooms_loaded = false;
                self.store.set_rooms(Vec::<proto::Room>::new());
                self.history.clear();
                self.room_members.clear();
                self.selected_room_id = None;
                self.reply_to = None;
                self.edit_target = None;
                self.uploads.clear();
                self.sending.clear();
                self.send_errors.clear();
                self.pending_kinds.clear();
                if let Some(id) = workspace_id {
                    self.push_effect(Effect::SelectWorkspace { workspace_id: id });
                }
                self.push_effect(Effect::LoadRooms {
                    workspace_id: self.active_workspace_id.clone(),
                });
            }
            Action::RoomsLoaded {
                workspace_id,
                rooms,
                read_states,
            } => {
                if workspace_id != self.active_workspace_id {
                    return;
                }
                let room_ids: HashSet<String> = rooms.iter().map(|r| r.id.clone()).collect();
                self.store.set_rooms(rooms);
                self.rooms_loaded = true;
                self.room_members.clear();
                for room in self.store.rooms() {
                    if !room.owner_id.is_empty() {
                        self.room_members
                            .entry(room.id.clone())
                            .or_default()
                            .insert(
                                room.owner_id.clone(),
                                proto::RoomMember {
                                    room_id: room.id.clone(),
                                    user_id: room.owner_id.clone(),
                                    role: proto::MemberRole::Owner as i32,
                                    joined_at: None,
                                },
                            );
                    }
                }
                for rs in read_states {
                    self.store.set_last_read_seq(&rs.room_id, rs.last_read_seq);
                }
                self.history.retain(|id, _| room_ids.contains(id));
                self.uploads.retain(|u| room_ids.contains(&u.room_id));
                if let Some(selected) = self.selected_room_id.clone() {
                    if !room_ids.contains(&selected) {
                        self.save_draft_for_selected();
                        self.selected_room_id = None;
                        self.reply_to = None;
                        self.edit_target = None;
                    }
                }
                let user_id = self.store.me.as_ref().map(|u| u.id.clone());
                let room_ids: Vec<String> =
                    self.store.rooms().iter().map(|r| r.id.clone()).collect();
                self.push_effect(Effect::UpdateRealtimeChannels { user_id, room_ids });
                if let Some(selected) = self.selected_room_id.clone() {
                    if !self.history(&selected).initial_loaded {
                        self.request_load_room(selected.clone());
                    }
                }
            }
            Action::RoomsFailed {
                workspace_id,
                error,
            } => {
                if workspace_id == self.active_workspace_id {
                    self.last_error = Some(error);
                }
            }
            Action::SelectRoom { room_id } => {
                self.save_draft_for_selected();
                if let Some((room_id, _)) = self.local_typing.take() {
                    self.push_effect(Effect::SendTyping {
                        room_id,
                        typing: false,
                    });
                }
                self.reply_to = None;
                self.edit_target = None;
                self.edit_text = TextEdit::new("");
                self.selected_room_id = room_id.clone();
                let Some(room_id) = room_id else {
                    return;
                };
                let draft = self.drafts.get(&room_id).cloned().unwrap_or_default();
                self.composer = TextEdit::new(draft);
                if self.store.room(&room_id).is_some() {
                    if !self.history(&room_id).initial_loaded {
                        self.request_load_room(room_id.clone());
                    }
                    self.push_effect(Effect::GetPresence {
                        room_id: room_id.clone(),
                    });
                    self.queue_mark_read(&room_id);
                }
            }
            Action::RoomUpserted(room) => {
                if let Some(owner) = Some(room.owner_id.clone()).filter(|s| !s.is_empty()) {
                    self.room_members
                        .entry(room.id.clone())
                        .or_default()
                        .entry(owner.clone())
                        .or_insert(proto::RoomMember {
                            room_id: room.id.clone(),
                            user_id: owner,
                            role: proto::MemberRole::Owner as i32,
                            joined_at: None,
                        });
                }
                self.store.upsert_room(room);
            }
            Action::RoomRemoved { room_id } => {
                self.cleanup_room(&room_id);
                self.push_realtime_channels();
            }
            Action::ToggleCreateRoom => {
                self.show_create_room = !self.show_create_room;
                if !self.show_create_room {
                    self.create_name = TextEdit::new("");
                    self.create_members = TextEdit::new("");
                }
            }
            Action::SetCreateKind(kind) => {
                if matches!(kind, proto::RoomKind::Group | proto::RoomKind::Direct) {
                    self.create_kind = kind;
                }
            }
            Action::CreateRoomFromPanel => {
                let kind = self.create_kind;
                let name = self.create_name.text.clone();
                let members: Vec<String> = self
                    .create_members
                    .text
                    .split(|c: char| c == ',' || c == ';' || c.is_whitespace())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_owned)
                    .collect();
                if kind == proto::RoomKind::Direct && members.is_empty() {
                    self.last_error = Some(MessagingError::from_code("invalid_members"));
                    return;
                }
                self.reduce(Action::CreateRoom {
                    kind,
                    name,
                    topic: String::new(),
                    member_ids: members,
                });
            }
            Action::CreateRoom {
                kind,
                name,
                topic,
                member_ids,
            } => {
                let me = self.me_id().to_owned();
                match validate_create_room(kind, &name, &topic, &member_ids, &me) {
                    Ok((name, topic, others)) => self.push_effect(Effect::CreateRoom {
                        kind,
                        name,
                        topic,
                        member_ids: others,
                        workspace_id: self.active_workspace_id.clone(),
                    }),
                    Err(code) => self.last_error = Some(MessagingError::from_code(code)),
                }
            }
            Action::RoomCreated(room) => {
                self.room_members.insert(
                    room.id.clone(),
                    HashMap::from([(
                        self.me_id().to_owned(),
                        proto::RoomMember {
                            room_id: room.id.clone(),
                            user_id: self.me_id().to_owned(),
                            role: proto::MemberRole::Owner as i32,
                            joined_at: None,
                        },
                    )]),
                );
                let room_id = room.id.clone();
                self.history.insert(
                    room_id.clone(),
                    HistoryState {
                        initial_loaded: true,
                        ..Default::default()
                    },
                );
                self.store.upsert_room(room);
                self.push_realtime_channels();
                self.request_load_room(room_id);
            }
            Action::RoomActionFailed(error) => {
                self.last_error = Some(error);
            }
            Action::JoinRoom { room_id } => {
                if !room_id.is_empty() {
                    self.push_effect(Effect::JoinRoom { room_id });
                }
            }
            Action::JoinedRoom { room, member } => {
                self.room_members
                    .entry(room.id.clone())
                    .or_default()
                    .insert(member.user_id.clone(), member);
                let room_id = room.id.clone();
                self.store.upsert_room(room);
                self.history.entry(room_id.clone()).or_default();
                self.push_realtime_channels();
                self.request_load_room(room_id);
            }
            Action::LeaveRoom { room_id } => {
                if !room_id.is_empty() {
                    self.push_effect(Effect::LeaveRoom { room_id });
                }
            }
            Action::RoomLeft { room_id } => {
                self.cleanup_room(&room_id);
                self.push_realtime_channels();
            }

            Action::LoadRoomRequested { room_id } => {
                self.request_load_room(room_id);
            }
            Action::LoadOlderRequested { room_id } => {
                self.request_load_older(room_id);
            }
            Action::HistoryLoaded {
                room_id,
                messages,
                has_more,
                initial,
            } => {
                if initial {
                    let target = self.store.room_last_seq(&room_id);
                    if self.store.messages(&room_id).is_empty() {
                        self.store.set_history_at(&room_id, messages, target);
                    } else {
                        self.store.fill_gap_until(&room_id, messages, target);
                    }
                    let hist = self.history.entry(room_id.clone()).or_default();
                    hist.initial_loaded = true;
                    hist.loading_initial = false;
                    hist.loading_older = false;
                    hist.has_more = has_more;
                    hist.error = None;
                    hist.stale_gap = false;
                    self.flush_buffered_events(&room_id);
                } else {
                    self.store.fill_gap(&room_id, messages);
                    let hist = self.history.entry(room_id.clone()).or_default();
                    hist.loading_older = false;
                    hist.has_more = has_more;
                    hist.error = None;
                }
                if self.is_selected(&room_id) {
                    self.queue_mark_read(&room_id);
                }
            }
            Action::HistoryFailed {
                room_id,
                error,
                initial,
            } => {
                let hist = self.history.entry(room_id.clone()).or_default();
                if initial {
                    hist.loading_initial = false;
                } else {
                    hist.loading_older = false;
                }
                hist.error = Some(error.clone());
                if self.is_selected(&room_id) {
                    self.last_error = Some(error);
                }
            }
            Action::CatchUpLoaded {
                room_id,
                messages,
                has_more,
            } => {
                let target = self
                    .history
                    .get(&room_id)
                    .map(|h| h.catch_up_target)
                    .unwrap_or(0)
                    .max(self.store.room_last_seq(&room_id));
                self.store
                    .fill_catch_up(&room_id, messages, if has_more { 0 } else { target });
                self.history
                    .entry(room_id.clone())
                    .or_default()
                    .catch_up_inflight = false;
                if has_more {
                    let hist = self.history.entry(room_id.clone()).or_default();
                    hist.stale_gap = true;
                    self.queue_catch_up(room_id);
                } else {
                    self.flush_buffered_events(&room_id);
                    let pending_left = self
                        .history
                        .get(&room_id)
                        .map(|h| !h.pending_events.is_empty())
                        .unwrap_or(false);
                    let caught_up = !pending_left
                        && (self.store.last_seq(&room_id) >= target
                            || self.store.last_seq(&room_id) >= self.store.room_last_seq(&room_id));
                    self.history.entry(room_id.clone()).or_default().stale_gap = !caught_up;
                    if caught_up && self.is_selected(&room_id) {
                        self.queue_mark_read(&room_id);
                    }
                }
            }
            Action::CatchUpFailed { room_id, error } => {
                let hist = self.history.entry(room_id).or_default();
                hist.catch_up_inflight = false;
                hist.stale_gap = true;
                self.last_error = Some(error);
            }
            Action::CatchUpRequested { room_id } => {
                self.history.entry(room_id.clone()).or_default();
                self.queue_catch_up(room_id);
            }

            other => self.reduce_messages(other),
        }
    }
}
