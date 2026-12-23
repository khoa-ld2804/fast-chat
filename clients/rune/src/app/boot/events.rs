//! Boot event dispatch.

use super::*;

impl AppState {
    pub(in crate::app) fn handle_boot_event(&mut self, event: BootEvent) {
        match event {
            BootEvent::Messaging(result) => self.apply_messaging_boot(result),
            BootEvent::Settings(result) => match result {
                Ok(boot) => {
                    let boot = *boot;
                    let failure = boot.failure;
                    let baseline = self.settings_boot_baseline.take();
                    let merged =
                        merge_settings_state(self.settings.state(), baseline.as_ref(), boot.state);
                    *self.settings.state_mut() = merged;
                    if let Some(failure) = failure {
                        self.set_boot_status(BootDomain::Settings, BootStatus::Failed(failure));
                    } else {
                        self.set_boot_status(BootDomain::Settings, BootStatus::Ready);
                        self.boot_trace(
                            "settings",
                            &format!(
                                "profile={} prefs_v={} workspaces={} sessions={}",
                                self.settings.state().profile.is_some(),
                                self.settings.state().preferences_version,
                                self.settings.state().workspaces.len(),
                                self.settings.state().sessions.len()
                            ),
                        );
                    }
                }
                Err(failure) => {
                    self.set_boot_status(BootDomain::Settings, BootStatus::Failed(failure));
                }
            },
            BootEvent::RoomHistory { room_id, result } => match result {
                Ok((messages, has_more)) => {
                    let count = messages.len();
                    self.messaging.dispatch(MsgAction::HistoryLoaded {
                        room_id: room_id.clone(),
                        messages,
                        has_more,
                        initial: true,
                    });
                    self.set_boot_status(BootDomain::ActiveRoom, BootStatus::Ready);
                    // Rebuild the local search index with the active room's
                    // first page now populated.
                    self.sync_search_corpus();
                    self.boot_trace("room", &format!("room={room_id} messages={count}"));
                }
                Err(failure) => {
                    self.set_boot_status(BootDomain::ActiveRoom, BootStatus::Failed(failure));
                }
            },
            BootEvent::Forum(result) => match result {
                Ok(boot) => {
                    let boot = *boot;
                    self.forum_docs
                        .forum
                        .apply_posts_page_proto(boot.response, true);
                    self.forum_docs.forum.room_id = self.forum_docs.forum.room_id.clone();
                    self.forum_docs.forum.now_ms = chat_auth::now_ms();
                    self.forum_controller = Some(ForumController::with_rpc(
                        boot.rpc,
                        self.forum_docs.forum.clone(),
                    ));
                    let posts = self.forum_docs.forum.posts.len();
                    self.set_boot_status(BootDomain::Forum, BootStatus::Ready);
                    self.boot_trace("forum", &format!("posts={posts}"));
                }
                Err(failure) => {
                    self.set_boot_status(BootDomain::Forum, BootStatus::Failed(failure));
                }
            },
            BootEvent::Documents(result) => match result {
                Ok(boot) => {
                    let boot = *boot;
                    let applied = self.forum_docs.documents.document.apply_loaded(boot.record);
                    self.document_controller = Some(DocumentController::with_state(
                        boot.rpc,
                        self.forum_docs.documents.document.clone(),
                    ));
                    let loaded = self.forum_docs.documents.document.loaded;
                    let chars = self
                        .forum_docs
                        .documents
                        .document
                        .body_markdown
                        .chars()
                        .count();
                    if !applied {
                        // A dirty draft/in-flight save was preserved; mark not
                        // ready so the UI surfaces the conflict/retry instead
                        // of claiming the document loaded.
                        self.set_boot_status(
                            BootDomain::Documents,
                            BootStatus::Failed(BootFailure::new(
                                "dirty_draft",
                                "Document has unsaved local edits; reload after reviewing them",
                                true,
                            )),
                        );
                    } else {
                        self.set_boot_status(BootDomain::Documents, BootStatus::Ready);
                    }
                    self.boot_trace(
                        "documents",
                        &format!(
                            "loaded={loaded} chars={chars} tree_nodes={}",
                            self.forum_docs.documents.tree.nodes().count()
                        ),
                    );
                }
                Err(failure) => {
                    self.set_boot_status(BootDomain::Documents, BootStatus::Failed(failure));
                }
            },
            BootEvent::Projects(result) => match result {
                Ok(data) => self.apply_projects_boot(*data),
                Err(failure) => {
                    self.set_boot_status(BootDomain::Projects, BootStatus::Failed(failure.clone()));
                    self.set_boot_status(BootDomain::Notifications, BootStatus::Failed(failure));
                }
            },
            BootEvent::MessagingEffect { outcome, service } => {
                self.messaging_service = Some(*service);
                self.messaging_effect_in_flight = false;
                if let Some(error) = outcome.error {
                    self.messaging.last_error = Some(error);
                }
                for action in outcome.actions {
                    self.messaging.dispatch(action);
                }
            }
            BootEvent::ForumPump { effect, result } => {
                self.forum_pump_in_flight = false;
                let Some(effect) = effect else {
                    return;
                };
                match result {
                    Some(Ok(outcome)) => {
                        if let Err(err) = chat_forum_docs::forum::controller::apply_remote_outcome(
                            &mut self.forum_docs.forum,
                            &effect,
                            outcome,
                        ) {
                            chat_forum_docs::forum::controller::apply_remote_error(
                                &mut self.forum_docs.forum,
                                &effect,
                                err.clone(),
                            );
                            self.last_live_event = Some(format!("forum error: {err}"));
                        }
                    }
                    Some(Err(err)) => {
                        self.last_live_event = Some(format!("forum error: {err}"));
                        chat_forum_docs::forum::controller::apply_remote_error(
                            &mut self.forum_docs.forum,
                            &effect,
                            err,
                        );
                    }
                    None => {}
                }
                if let Some(controller) = self.forum_controller.as_mut() {
                    controller.state = self.forum_docs.forum.clone();
                }
            }
            BootEvent::DocumentPump {
                effect,
                generation,
                result,
            } => {
                self.doc_pump_in_flight = false;
                let Some(effect) = effect else {
                    return;
                };
                let result = result.unwrap_or_else(|| {
                    Err(chat_forum_docs::DomainError::failed_precondition(
                        "pump_result_missing",
                    ))
                });
                if let Err(err) = chat_forum_docs::documents::controller::apply_remote_outcome(
                    &mut self.forum_docs.documents.document,
                    &effect,
                    generation,
                    result,
                ) {
                    self.last_live_event = Some(format!("document error: {err}"));
                }
                if let Some(controller) = self.document_controller.as_mut() {
                    controller.state = self.forum_docs.documents.document.clone();
                }
            }
            BootEvent::ProjectCommand(task) => {
                self.in_flight_project_commands = 0;
                self.in_flight_project_command = None;
                self.apply_project_command_result(task);
            }
        }
    }
}
