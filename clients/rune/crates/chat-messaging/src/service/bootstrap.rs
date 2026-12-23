use super::*;

impl MessagingService {
    /// Initial load: current user -> workspaces -> rooms -> active room.
    pub async fn bootstrap(&mut self, state: &mut MessagingState) {
        state.connection = crate::state::ConnectionPhase::ConnectingRpc;
        match self.backend.get_me().await {
            Ok(me) => {
                state.store.set_me(me);
                state.connection = crate::state::ConnectionPhase::OnlineNoRealtime;
            }
            Err(err) => {
                state.last_error = Some(err);
                state.connection = crate::state::ConnectionPhase::Offline;
                return;
            }
        }
        let effect = Effect::LoadWorkspaces;
        self.handle_effect(state, effect).await;
        self.pump(state).await;
    }

    /// Apply actions emitted by background upload tasks, then run all queued
    /// effects until the queue drains (bounded against pathological loops).
    pub async fn pump(&mut self, state: &mut MessagingState) {
        self.drain_upload_actions(state);
        for _round in 0..64 {
            let effects = state.take_effects();
            if effects.is_empty() {
                break;
            }
            for effect in effects {
                self.handle_effect(state, effect).await;
            }
            self.drain_upload_actions(state);
        }
    }

    pub fn drain_upload_actions(&mut self, state: &mut MessagingState) -> usize {
        let mut applied = 0;
        while let Ok(action) = self.upload_rx.try_recv() {
            if let Action::UploadCompleted { local_id, .. }
            | Action::UploadFailed { local_id, .. } = &action
            {
                self.upload_tasks.remove(local_id);
                self.controls.remove(local_id);
            }
            state.dispatch(action);
            applied += 1;
        }
        applied
    }

    /// Run the realtime loop until the update channel closes.
    pub async fn run_realtime_loop(
        &mut self,
        state: &mut MessagingState,
        mut updates: RealtimeUpdateReceiver,
    ) {
        while let Some(update) = updates.recv().await {
            state.apply_realtime_update(update);
            self.pump(state).await;
        }
    }
}
