use super::*;

impl MessagingService {
    /// Poll realtime/token health for the UI safety net. Called by the
    /// integration timer (foreground + 60s visible-room tick).
    pub async fn safety_tick(&mut self, state: &mut MessagingState) {
        if let Some(room_id) = state.selected_room_id.clone() {
            if state.history(&room_id).initial_loaded {
                let hist = state.history(&room_id);
                if !hist.catch_up_inflight {
                    let last = state.store.last_seq(&room_id);
                    let room_last = state.store.room(&room_id).map(|r| r.last_seq).unwrap_or(0);
                    if room_last > last {
                        state.dispatch(Action::RealtimeSubscribed {
                            channel: format!("room:{room_id}"),
                        });
                    }
                }
            }
        }
        self.pump(state).await;
    }

    /// Refresh realtime tokens shortly before expiry (call with
    /// `DEFAULT_TOKEN_REFRESH_MARGIN` from a timer or on app foreground).
    pub fn refresh_realtime_tokens(&self) {
        if let Some(handle) = &self.realtime {
            handle.refresh_tokens();
        }
    }

    /// Stop the realtime worker and cancel/abort in-flight uploads.
    pub fn shutdown(&mut self) {
        if let Some(handle) = &self.realtime {
            handle.close();
        }
        self.realtime = None;
        for (_, control) in self.controls.drain() {
            control.cancel();
        }
        for (_, task) in self.upload_tasks.drain() {
            task.abort();
        }
    }
}
