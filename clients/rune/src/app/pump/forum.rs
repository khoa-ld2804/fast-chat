//! Forum and docs pump.

use super::*;

impl AppState {
    pub(in crate::app) fn pump_forum_docs(&mut self) -> bool {
        let Some(rt) = self.live_runtime.as_ref().map(|rt| rt.handle().clone()) else {
            return false;
        };
        let Some(tx) = self.boot.as_ref().map(|boot| boot.tx.clone()) else {
            return false;
        };
        let mut changed = false;
        // Forum: execute one RPC effect off-thread and return its outcome;
        // the live ``ForumState`` is never moved into the task and only the
        // ack/merge reducers run when the result comes back.
        if !self.forum_pump_in_flight {
            let needs_forum =
                self.forum_controller.is_some() && self.forum_docs.forum.pending_effect.is_some();
            if needs_forum {
                let now = chat_auth::now_ms();
                if now > self.forum_docs.forum.now_ms {
                    self.forum_docs.forum.now_ms = now;
                }
                let effect = self.forum_docs.forum.take_pending_effect();
                if let Some(effect) = effect {
                    let rpc = self
                        .forum_controller
                        .as_ref()
                        .map(|controller| controller.rpc.clone());
                    if let Some(rpc) = rpc {
                        self.forum_pump_in_flight = true;
                        let waker = self.waker.clone();
                        let tx = tx.clone();
                        let effect_for_task = effect.clone();
                        rt.spawn(async move {
                            let result = chat_forum_docs::forum::controller::execute_effect_rpc(
                                &rpc,
                                &effect_for_task,
                            )
                            .await;
                            let _ = tx.send(BootEvent::ForumPump {
                                effect: Some(effect_for_task),
                                result: Some(result),
                            });
                            if let Some(w) = waker {
                                w();
                            }
                        });
                        changed = true;
                    }
                }
            }
        }
        // Documents: same outcome pattern; save generation captured at
        // dispatch prevents stale responses overwriting newer saves/drafts.
        if !self.doc_pump_in_flight && self.document_controller.is_some() {
            let needs_doc = self.forum_docs.documents.document.pending_effect.is_some();
            if needs_doc {
                let effect = self.forum_docs.documents.document.take_pending_effect();
                if let Some(effect) = effect {
                    let generation = self
                        .forum_docs
                        .documents
                        .document
                        .pending_save_generation
                        .unwrap_or(0);
                    let rpc = self
                        .document_controller
                        .as_ref()
                        .map(|controller| controller.rpc.clone());
                    if let Some(rpc) = rpc {
                        self.doc_pump_in_flight = true;
                        let waker = self.waker.clone();
                        let tx = tx.clone();
                        let effect_for_task = effect.clone();
                        rt.spawn(async move {
                            let result =
                                chat_forum_docs::documents::controller::execute_effect_rpc(
                                    &rpc,
                                    &effect_for_task,
                                )
                                .await;
                            let _ = tx.send(BootEvent::DocumentPump {
                                effect: Some(effect_for_task),
                                generation,
                                result: Some(result),
                            });
                            if let Some(w) = waker {
                                w();
                            }
                        });
                        changed = true;
                    }
                }
            }
        }
        changed
    }
}
