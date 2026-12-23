use super::*;

impl MessagingService {
    /// Execute one RPC-backed effect without holding [`MessagingState`],
    /// returning the reducer actions for the UI thread to dispatch in order.
    /// Local effects (`UpdateRealtimeChannels`, upload start/cancel) are
    /// handled synchronously by the caller and return an empty outcome.
    pub async fn execute_remote_effect(
        &mut self,
        effect: Effect,
        ctx: &EffectContext,
    ) -> RemoteEffectOutcome {
        let mut out = RemoteEffectOutcome::default();
        match effect {
            Effect::LoadWorkspaces => match self.backend.list_workspaces().await {
                Ok((workspaces, active)) => out.actions.push(Action::WorkspacesLoaded {
                    workspaces,
                    active_workspace_id: active,
                }),
                Err(err) => out.actions.push(Action::WorkspacesFailed(err)),
            },
            Effect::SelectWorkspace { workspace_id } => {
                if let Err(err) = self.backend.select_workspace(&workspace_id).await {
                    out.error = Some(err);
                }
            }
            Effect::LoadRooms { workspace_id } => {
                match self.backend.list_all_rooms(workspace_id.as_deref()).await {
                    Ok(discovery) => out.actions.push(Action::RoomsLoaded {
                        workspace_id,
                        rooms: discovery.rooms,
                        read_states: discovery.read_states,
                    }),
                    Err(error) => out.actions.push(Action::RoomsFailed {
                        workspace_id,
                        error,
                    }),
                }
            }
            Effect::LoadRoom { room_id } => match &ctx.room {
                None => out.actions.push(Action::HistoryFailed {
                    room_id,
                    error: MessagingError::from_code("room_not_found"),
                    initial: true,
                }),
                Some(room) => match self.backend.initial_history(room).await {
                    Ok(page) => out.actions.push(Action::HistoryLoaded {
                        room_id,
                        messages: page.messages,
                        has_more: page.has_more,
                        initial: true,
                    }),
                    Err(error) => out.actions.push(Action::HistoryFailed {
                        room_id,
                        error,
                        initial: true,
                    }),
                },
            },
            Effect::LoadOlder {
                room_id,
                before_seq,
            } => match self.backend.older_history(&room_id, before_seq).await {
                Ok(page) => out.actions.push(Action::HistoryLoaded {
                    room_id,
                    messages: page.messages,
                    has_more: page.has_more,
                    initial: false,
                }),
                Err(error) => out.actions.push(Action::HistoryFailed {
                    room_id,
                    error,
                    initial: false,
                }),
            },
            Effect::CatchUp { room_id } => {
                match self.backend.catch_up(&room_id, ctx.last_seq).await {
                    Ok(page) => out.actions.push(Action::CatchUpLoaded {
                        room_id,
                        messages: page.messages,
                        has_more: page.has_more,
                    }),
                    Err(error) => out.actions.push(Action::CatchUpFailed { room_id, error }),
                }
            }
            Effect::Send { pending, kind } => {
                match self.backend.send_message(&pending, kind).await {
                    Ok(message) => out.actions.push(Action::PendingAcked {
                        client_message_id: pending.client_message_id,
                        message,
                    }),
                    Err(error) => out.actions.push(Action::MessageFailed {
                        client_message_id: pending.client_message_id,
                        error,
                    }),
                }
            }
            Effect::Edit { message_id, text } => {
                match self.backend.edit_message(&message_id, &text).await {
                    Ok(message) => out.actions.push(Action::MessageUpserted(message)),
                    Err(error) => out.actions.push(Action::MessageActionFailed(error)),
                }
            }
            Effect::Delete { message_id } => match self.backend.delete_message(&message_id).await {
                Ok(()) => out.actions.push(Action::MessageDeleted { message_id }),
                Err(error) => out.actions.push(Action::MessageActionFailed(error)),
            },
            Effect::ToggleReaction { message_id, emoji } => {
                match self.backend.toggle_reaction(&message_id, &emoji).await {
                    Ok(message) => out.actions.push(Action::MessageUpserted(message)),
                    Err(error) => out.actions.push(Action::MessageActionFailed(error)),
                }
            }
            Effect::Pin { message_id, pinned } => {
                match self.backend.pin_message(&message_id, pinned).await {
                    Ok(message) => out.actions.push(Action::MessageUpserted(message)),
                    Err(error) => out.actions.push(Action::MessageActionFailed(error)),
                }
            }
            Effect::MarkRead { room_id, up_to_seq } => {
                match self.backend.mark_read(&room_id, up_to_seq).await {
                    Ok(read_state) => out.actions.push(Action::ReadState(read_state)),
                    Err(_) => out.actions.push(Action::ReadStateFailed { room_id }),
                }
            }
            Effect::SendTyping { room_id, typing } => {
                let _ = self.backend.send_typing(&room_id, typing).await;
            }
            Effect::GetPresence { room_id } => {
                if let Ok((user_ids, updated_at_ms)) = self.backend.get_presence(&room_id).await {
                    out.actions.push(Action::PresenceLoaded {
                        room_id,
                        user_ids,
                        updated_at_ms,
                    });
                }
            }
            Effect::RefreshAttachment { attachment_id } => {
                match self.backend.refresh_attachment_url(&attachment_id).await {
                    Ok(attachment) => out.actions.push(Action::AttachmentRefreshed {
                        attachment_id,
                        attachment,
                    }),
                    Err(error) => out.actions.push(Action::AttachmentActionFailed(error)),
                }
            }
            Effect::CreateRoom {
                kind,
                name,
                topic,
                member_ids,
                workspace_id,
            } => {
                match self
                    .backend
                    .create_room(
                        kind,
                        &name,
                        &topic,
                        &member_ids,
                        workspace_id.as_deref(),
                        &ctx.me_id,
                    )
                    .await
                {
                    Ok(room) => out.actions.push(Action::RoomCreated(room)),
                    Err(error) => out.actions.push(Action::RoomActionFailed(error)),
                }
            }
            Effect::JoinRoom { room_id } => match self.backend.join_room(&room_id).await {
                Ok(member) => match self.backend.get_room(&room_id).await {
                    Ok(room) => out.actions.push(Action::JoinedRoom { room, member }),
                    Err(error) => out.actions.push(Action::RoomActionFailed(error)),
                },
                Err(error) => out.actions.push(Action::RoomActionFailed(error)),
            },
            Effect::LeaveRoom { room_id } => match self.backend.leave_room(&room_id).await {
                Ok(()) => out.actions.push(Action::RoomLeft { room_id }),
                Err(error) => out.actions.push(Action::RoomActionFailed(error)),
            },
            Effect::UpdateRealtimeChannels { .. }
            | Effect::StartUpload { .. }
            | Effect::CancelUploadTransport { .. } => {}
        }
        out
    }
}
