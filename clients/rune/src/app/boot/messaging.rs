//! Messaging bootstrap application.

use super::*;

impl AppState {
    pub(in crate::app) fn apply_messaging_boot(
        &mut self,
        result: Result<Box<MessagingBoot>, BootFailure>,
    ) {
        let boot_data = match result {
            Ok(boot) => *boot,
            Err(failure) => {
                self.set_boot_status(BootDomain::Messaging, BootStatus::Failed(failure.clone()));
                self.set_boot_status(BootDomain::ActiveRoom, BootStatus::Failed(failure.clone()));
                self.set_boot_status(BootDomain::Forum, BootStatus::Failed(failure.clone()));
                self.set_boot_status(BootDomain::Documents, BootStatus::Failed(failure.clone()));
                self.set_boot_status(BootDomain::Projects, BootStatus::Failed(failure.clone()));
                self.set_boot_status(BootDomain::Notifications, BootStatus::Failed(failure));
                return;
            }
        };
        let MessagingBoot {
            messaging: boot_messaging,
            service,
            realtime_rx,
            realtime_handle,
            channels,
            failure,
        } = boot_data;
        let failed = failure.is_some();
        merge_messaging_state(&mut self.messaging, boot_messaging);
        self.messaging_service = Some(service);
        self.realtime_handle = realtime_handle;
        self.realtime_rx = Some(realtime_rx);
        self.last_live_event = Some(format!("realtime channels: {channels}"));
        if let Some(failure) = failure {
            self.messaging.last_error = Some(chat_messaging::MessagingError::new(
                failure.code.clone(),
                failure.message.clone(),
                failure.retryable,
            ));
            self.set_boot_status(BootDomain::Messaging, BootStatus::Failed(failure));
        } else {
            self.set_boot_status(BootDomain::Messaging, BootStatus::Ready);
        }
        let rooms: Vec<proto::Room> = self.messaging.store.rooms().into_iter().cloned().collect();
        let me = self.messaging.me().cloned();
        // Pick the active room: preserve a live selection, else first regular
        // chat room, else first room.
        let existing_selection = self
            .messaging
            .selected_room_id
            .as_deref()
            .and_then(|id| rooms.iter().find(|r| r.id == id).cloned());
        let active_room = existing_selection
            .or_else(|| {
                rooms
                    .iter()
                    .find(|r| {
                        r.kind != proto::RoomKind::Forum as i32
                            && r.kind != proto::RoomKind::Document as i32
                    })
                    .cloned()
            })
            .or_else(|| rooms.first().cloned());
        self.boot_trace(
            "messaging",
            &format!(
                "me={} workspaces={} rooms={} active_workspace={:?} channels={}",
                me.is_some(),
                self.messaging.workspaces.len(),
                rooms.len(),
                self.messaging.active_workspace_id,
                channels
            ),
        );
        let Some(rt) = self.live_runtime.as_ref().map(|rt| rt.handle().clone()) else {
            let failure = BootFailure::new("unavailable", "Live runtime is unavailable", true);
            self.set_boot_status(BootDomain::ActiveRoom, BootStatus::Failed(failure.clone()));
            self.set_boot_status(BootDomain::Forum, BootStatus::Failed(failure.clone()));
            self.set_boot_status(BootDomain::Documents, BootStatus::Failed(failure.clone()));
            self.set_boot_status(BootDomain::Projects, BootStatus::Failed(failure.clone()));
            self.set_boot_status(BootDomain::Notifications, BootStatus::Failed(failure));
            return;
        };
        let tx = self.boot.as_ref().map(|b| b.tx.clone());
        let waker = self.waker.clone();
        // Active room initial history is fetched off the UI thread with a hard
        // timeout; failure marks only this domain.
        if let (Some(room), Some(backend), Some(tx)) = (
            active_room.clone(),
            self.messaging_service.as_ref().map(|s| s.backend().clone()),
            tx.clone(),
        ) {
            self.selected_room_id = Some(room.id.clone());
            self.messaging.selected_room_id = Some(room.id.clone());
            if let Some(boot) = self.boot.as_mut() {
                boot.required_room_channel = Some(format!("room:{}", room.id));
                boot.active_room_id = Some(room.id.clone());
            }
            let room_id = room.id.clone();
            rt.spawn(async move {
                let result =
                    match tokio::time::timeout(BOOT_DOMAIN_TIMEOUT, backend.initial_history(&room))
                        .await
                    {
                        Ok(Ok(page)) => Ok((page.messages, page.has_more)),
                        Ok(Err(err)) => Err(BootFailure::from_messaging(&err)),
                        Err(_) => Err(BootFailure::new(
                            "timeout",
                            "Initial room history timed out",
                            true,
                        )),
                    };
                let _ = tx.send(BootEvent::RoomHistory { room_id, result });
                if let Some(w) = waker {
                    w();
                }
            });
        } else {
            self.set_boot_status(BootDomain::ActiveRoom, BootStatus::Ready);
        }
        // Forum + documents: preserve existing UI state/drafts and only
        // initialize room identity when empty; boot fetches data, and applying
        // uses merge reducers rather than replacing state wholesale.
        let forum_room = rooms
            .iter()
            .find(|r| r.kind == proto::RoomKind::Forum as i32)
            .map(|r| r.id.clone())
            .unwrap_or_default();
        let doc_room = rooms
            .iter()
            .find(|r| r.kind == proto::RoomKind::Document as i32)
            .map(|r| r.id.clone())
            .unwrap_or_default();
        if self.forum_docs.forum.room_id.is_empty() {
            self.forum_docs.forum.room_id = forum_room.clone();
        }
        if self.forum_docs.documents.document.room_id.is_empty() {
            self.forum_docs.documents.document.room_id = doc_room.clone();
        }
        self.forum_docs.forum.now_ms = chat_auth::now_ms();
        self.forum_docs.reload_tree(&rooms);
        let rpc = self.rpc.clone();
        if forum_room.is_empty() {
            self.set_boot_status(BootDomain::Forum, BootStatus::Ready);
        } else if let (Some(rpc), Some(tx)) = (rpc.clone(), tx.clone()) {
            if let Some(boot) = self.boot.as_mut() {
                boot.forum_started = true;
            }
            let sort = self.forum_docs.forum.sort;
            let waker = self.waker.clone();
            rt.spawn(async move {
                let forum_rpc = chat_forum_docs::forum::ForumRpc::new(rpc);
                let result = match tokio::time::timeout(
                    BOOT_DOMAIN_TIMEOUT,
                    forum_rpc.list_posts(
                        &forum_room,
                        sort,
                        None,
                        chat_forum_docs::forum::FORUM_PAGE_LIMIT,
                    ),
                )
                .await
                {
                    Ok(Ok(response)) => Ok(Box::new(ForumBoot {
                        response,
                        rpc: forum_rpc,
                    })),
                    Ok(Err(err)) => Err(BootFailure::from_domain(&err)),
                    Err(_) => Err(BootFailure::new("timeout", "Forum posts timed out", true)),
                };
                let _ = tx.send(BootEvent::Forum(result));
                if let Some(w) = waker {
                    w();
                }
            });
        } else {
            self.set_boot_status(
                BootDomain::Forum,
                BootStatus::Failed(BootFailure::new(
                    "unavailable",
                    "Forum RPC is unavailable",
                    true,
                )),
            );
        }
        if doc_room.is_empty() {
            self.set_boot_status(BootDomain::Documents, BootStatus::Ready);
        } else if let (Some(rpc), Some(tx)) = (rpc, tx.clone()) {
            if let Some(boot) = self.boot.as_mut() {
                boot.docs_started = true;
            }
            let waker = self.waker.clone();
            rt.spawn(async move {
                let document_rpc = chat_forum_docs::DocumentRpc::new(rpc);
                let result = match tokio::time::timeout(
                    BOOT_DOMAIN_TIMEOUT,
                    document_rpc.get_document(&doc_room),
                )
                .await
                {
                    Ok(Ok(record)) => Ok(Box::new(DocumentBoot {
                        record,
                        rpc: document_rpc,
                    })),
                    Ok(Err(err)) => Err(BootFailure::from_domain(&err)),
                    Err(_) => Err(BootFailure::new(
                        "timeout",
                        "Document bootstrap timed out",
                        true,
                    )),
                };
                let _ = tx.send(BootEvent::Documents(result));
                if let Some(w) = waker {
                    w();
                }
            });
        } else {
            self.set_boot_status(
                BootDomain::Documents,
                BootStatus::Failed(BootFailure::new(
                    "unavailable",
                    "Document RPC is unavailable",
                    true,
                )),
            );
        }
        // Search corpus is built from rooms/users/messages now in the store.
        self.sync_search_corpus();
        self.set_boot_status(BootDomain::Search, BootStatus::Ready);
        self.boot_trace("search", "local corpus built");
        // Projects: fetch data off-thread, apply/meld on the UI thread.
        if let (Some(api), Some(tx)) = (self.project_api.clone(), tx) {
            let ws_id = self
                .messaging
                .active_workspace_id
                .clone()
                .or_else(|| self.messaging.workspaces.first().map(|w| w.id.clone()))
                .unwrap_or_default();
            if ws_id.is_empty() {
                let failure = BootFailure::new(
                    "workspace_unavailable",
                    "No active workspace available for projects",
                    true,
                );
                self.set_boot_status(BootDomain::Projects, BootStatus::Failed(failure.clone()));
                self.set_boot_status(BootDomain::Notifications, BootStatus::Failed(failure));
            } else {
                let viewer = me.as_ref().map(|u| u.id.clone());
                let role = self
                    .messaging
                    .workspaces
                    .iter()
                    .find(|w| w.id == ws_id)
                    .map(|w| match w.role.as_str() {
                        "owner" => WorkspaceRole::Owner,
                        "admin" => WorkspaceRole::Admin,
                        _ => WorkspaceRole::Member,
                    })
                    .unwrap_or(WorkspaceRole::Member);
                if self.projects.workspace_id != ws_id {
                    self.projects = ProjectsState::new(ws_id.clone(), viewer.clone(), role);
                } else {
                    self.projects.viewer_id = viewer.clone();
                    self.projects.workspace_role = role;
                }
                self.projects
                    .set_appearance(self.palette(), self.tokens(false).dark);
                if let Some(boot) = self.boot.as_mut() {
                    boot.projects_started = true;
                }
                let waker = self.waker.clone();
                rt.spawn(async move {
                    let result = match tokio::time::timeout(
                        BOOT_DOMAIN_TIMEOUT,
                        load_projects_boot(&api, &ws_id),
                    )
                    .await
                    {
                        Ok(data) => Ok(Box::new(data)),
                        Err(_) => Err(BootFailure::new(
                            "timeout",
                            "Projects bootstrap timed out",
                            true,
                        )),
                    };
                    let _ = tx.send(BootEvent::Projects(result));
                    if let Some(w) = waker {
                        w();
                    }
                });
            }
        } else {
            let failure = BootFailure::new("unavailable", "Projects RPC is unavailable", true);
            self.set_boot_status(BootDomain::Projects, BootStatus::Failed(failure.clone()));
            self.set_boot_status(BootDomain::Notifications, BootStatus::Failed(failure));
        }
        if failed {
            self.boot_trace("messaging", "partial bootstrap failure; retry available");
        }
    }
}
