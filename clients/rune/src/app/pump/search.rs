//! Search corpus sync and polling.

use super::*;

impl AppState {
    pub(in crate::app) fn sync_search_corpus(&mut self) {
        let docs = documents_from_store(&self.messaging.store, &[]);
        let doc_count = docs.len();
        let users: Vec<proto::User> = self.messaging.users.values().cloned().collect();
        self.search.dispatch(SearchAction::SetCorpus {
            documents: docs,
            users,
        });
        if let Some(boot) = self.boot.as_mut() {
            boot.search_docs = doc_count;
        }
    }

    pub(in crate::app) fn poll_search(&mut self, _tx: &mut Tx) -> bool {
        let mut changed = false;
        if let Some(worker) = self.search_worker.as_ref() {
            if worker.apply_ready(&mut self.search) {
                changed = true;
            }
        }
        let effects = self.search.take_effects();
        if !effects.is_empty() {
            // Build the search runtime on first use instead of at launch.
            if self.search_worker.is_none() && self.search_rpc.is_some() {
                if let Ok(worker) = SearchWorker::new() {
                    if let Some(waker) = self.waker.clone() {
                        worker.set_waker(waker);
                    }
                    self.search_worker = Some(worker);
                }
            }
            if let (Some(worker), Some(rpc)) =
                (self.search_worker.as_ref(), self.search_rpc.as_ref())
            {
                let rest = worker.handle_effects(rpc, effects);
                for effect in rest {
                    if let chat_search::SearchEffect::Jump(target) = effect {
                        if let Some(room_id) = target.room_id.strip_prefix("") {
                            if !room_id.is_empty() {
                                self.select_room(room_id);
                                self.search.dispatch(SearchAction::Close);
                                changed = true;
                            }
                        }
                    }
                }
            }
        }
        changed
    }
}
