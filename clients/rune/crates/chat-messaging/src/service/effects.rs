use super::*;

impl MessagingService {
    pub(super) async fn handle_effect(&mut self, state: &mut MessagingState, effect: Effect) {
        match effect {
            Effect::LoadWorkspaces => match self.backend.list_workspaces().await {
                Ok((workspaces, active)) => {
                    state.dispatch(Action::WorkspacesLoaded {
                        workspaces,
                        active_workspace_id: active,
                    });
                }
                Err(err) => state.dispatch(Action::WorkspacesFailed(err)),
            },
            Effect::SelectWorkspace { workspace_id } => {
                if let Err(err) = self.backend.select_workspace(&workspace_id).await {
                    state.last_error = Some(err);
                }
            }
            Effect::LoadRooms { workspace_id } => {
                match self.backend.list_all_rooms(workspace_id.as_deref()).await {
                    Ok(discovery) => state.dispatch(Action::RoomsLoaded {
                        workspace_id,
                        rooms: discovery.rooms,
                        read_states: discovery.read_states,
                    }),
                    Err(error) => state.dispatch(Action::RoomsFailed {
                        workspace_id,
                        error,
                    }),
                }
            }
            Effect::LoadRoom { room_id } => {
                let Some(room) = state.store.room(&room_id).cloned() else {
                    state.dispatch(Action::HistoryFailed {
                        room_id,
                        error: MessagingError::from_code("room_not_found"),
                        initial: true,
                    });
                    return;
                };
                match self.backend.initial_history(&room).await {
                    Ok(page) => state.dispatch(Action::HistoryLoaded {
                        room_id,
                        messages: page.messages,
                        has_more: page.has_more,
                        initial: true,
                    }),
                    Err(error) => state.dispatch(Action::HistoryFailed {
                        room_id,
                        error,
                        initial: true,
                    }),
                }
            }
            Effect::LoadOlder {
                room_id,
                before_seq,
            } => match self.backend.older_history(&room_id, before_seq).await {
                Ok(page) => state.dispatch(Action::HistoryLoaded {
                    room_id,
                    messages: page.messages,
                    has_more: page.has_more,
                    initial: false,
                }),
                Err(error) => state.dispatch(Action::HistoryFailed {
                    room_id,
                    error,
                    initial: false,
                }),
            },
            Effect::CatchUp { room_id } => {
                let last = state.store.last_seq(&room_id);
                match self.backend.catch_up(&room_id, last).await {
                    Ok(page) => state.dispatch(Action::CatchUpLoaded {
                        room_id,
                        messages: page.messages,
                        has_more: page.has_more,
                    }),
                    Err(error) => state.dispatch(Action::CatchUpFailed { room_id, error }),
                }
            }
            Effect::Send { pending, kind } => {
                match self.backend.send_message(&pending, kind).await {
                    Ok(message) => state.dispatch(Action::PendingAcked {
                        client_message_id: pending.client_message_id,
                        message,
                    }),
                    Err(error) => state.dispatch(Action::MessageFailed {
                        client_message_id: pending.client_message_id,
                        error,
                    }),
                }
            }
            Effect::Edit { message_id, text } => {
                match self.backend.edit_message(&message_id, &text).await {
                    Ok(message) => {
                        state.dispatch(Action::CancelEdit);
                        state.dispatch(Action::MessageUpserted(message));
                    }
                    Err(error) => state.dispatch(Action::MessageActionFailed(error)),
                }
            }
            Effect::Delete { message_id } => match self.backend.delete_message(&message_id).await {
                Ok(()) => state.dispatch(Action::MessageDeleted { message_id }),
                Err(error) => state.dispatch(Action::MessageActionFailed(error)),
            },
            Effect::ToggleReaction { message_id, emoji } => {
                match self.backend.toggle_reaction(&message_id, &emoji).await {
                    Ok(message) => state.dispatch(Action::MessageUpserted(message)),
                    Err(error) => state.dispatch(Action::MessageActionFailed(error)),
                }
            }
            Effect::Pin { message_id, pinned } => {
                match self.backend.pin_message(&message_id, pinned).await {
                    Ok(message) => state.dispatch(Action::MessageUpserted(message)),
                    Err(error) => state.dispatch(Action::MessageActionFailed(error)),
                }
            }
            Effect::MarkRead { room_id, up_to_seq } => {
                match self.backend.mark_read(&room_id, up_to_seq).await {
                    Ok(read_state) => state.dispatch(Action::ReadState(read_state)),
                    Err(_) => state.dispatch(Action::ReadStateFailed { room_id }),
                }
            }
            Effect::SendTyping { room_id, typing } => {
                // Typing is best-effort and rate-limited; failures are ignored.
                let _ = self.backend.send_typing(&room_id, typing).await;
            }
            Effect::GetPresence { room_id } => {
                if let Ok((user_ids, updated_at_ms)) = self.backend.get_presence(&room_id).await {
                    state.dispatch(Action::PresenceLoaded {
                        room_id,
                        user_ids,
                        updated_at_ms,
                    });
                }
            }
            Effect::StartUpload { local_id } => self.start_upload(state, local_id),
            Effect::CancelUploadTransport { local_id } => {
                if let Some(control) = self.controls.get(&local_id) {
                    control.cancel();
                }
                if let Some(task) = self.upload_tasks.remove(&local_id) {
                    task.abort();
                }
            }
            Effect::RefreshAttachment { attachment_id } => {
                match self.backend.refresh_attachment_url(&attachment_id).await {
                    Ok(attachment) => state.dispatch(Action::AttachmentRefreshed {
                        attachment_id,
                        attachment,
                    }),
                    Err(error) => state.dispatch(Action::AttachmentActionFailed(error)),
                }
            }
            Effect::CreateRoom {
                kind,
                name,
                topic,
                member_ids,
                workspace_id,
            } => {
                let me_id = state.me_id().to_owned();
                match self
                    .backend
                    .create_room(
                        kind,
                        &name,
                        &topic,
                        &member_ids,
                        workspace_id.as_deref(),
                        &me_id,
                    )
                    .await
                {
                    Ok(room) => state.dispatch(Action::RoomCreated(room)),
                    Err(error) => state.dispatch(Action::RoomActionFailed(error)),
                }
            }
            Effect::JoinRoom { room_id } => match self.backend.join_room(&room_id).await {
                Ok(member) => match self.backend.get_room(&room_id).await {
                    Ok(room) => state.dispatch(Action::JoinedRoom { room, member }),
                    Err(error) => state.dispatch(Action::RoomActionFailed(error)),
                },
                Err(error) => state.dispatch(Action::RoomActionFailed(error)),
            },
            Effect::LeaveRoom { room_id } => match self.backend.leave_room(&room_id).await {
                Ok(()) => state.dispatch(Action::RoomLeft { room_id }),
                Err(error) => state.dispatch(Action::RoomActionFailed(error)),
            },
            Effect::UpdateRealtimeChannels { user_id, room_ids } => {
                self.desired_channels = RealtimeChannels::new(user_id, room_ids, [] as [&str; 0]);
                if let Some(handle) = &self.realtime {
                    handle.update_channels(self.desired_channels.clone());
                }
            }
        }
    }
}
