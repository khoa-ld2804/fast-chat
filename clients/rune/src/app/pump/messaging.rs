//! Messaging effect pump.

use super::*;

impl AppState {
    pub(in crate::app) fn pump_messaging(&mut self) -> bool {
        let mut changed = false;
        // Local effects run synchronously; every RPC-backed effect goes through
        // one ordered background queue (`execute_remote_effect`) so `poll`
        // never blocks the UI thread.
        for effect in self.messaging.take_effects() {
            match effect {
                chat_messaging::Effect::UpdateRealtimeChannels { user_id, room_ids } => {
                    if let Some(service) = self.messaging_service.as_mut() {
                        service.set_realtime_channels(user_id, room_ids);
                    }
                    changed = true;
                }
                chat_messaging::Effect::StartUpload { local_id } => {
                    if let Some(item) = self
                        .messaging
                        .uploads
                        .iter()
                        .find(|upload| upload.local_id == local_id)
                        .cloned()
                    {
                        if let Some(service) = self.messaging_service.as_mut() {
                            service.start_upload_item(item);
                        }
                    }
                    changed = true;
                }
                chat_messaging::Effect::CancelUploadTransport { local_id } => {
                    if let Some(service) = self.messaging_service.as_mut() {
                        service.cancel_upload_transport(&local_id);
                    }
                    changed = true;
                }
                other => self.pending_messaging_effects.push_back(other),
            }
        }
        // Background upload tasks post actions into the service channel; drain
        // them synchronously (no I/O) before pumping more work.
        if let Some(service) = self.messaging_service.as_mut() {
            if service.drain_upload_actions(&mut self.messaging) > 0 {
                changed = true;
            }
        }
        if !self.messaging_effect_in_flight && !self.pending_messaging_effects.is_empty() {
            if let (Some(rt), Some(tx), Some(service)) = (
                self.live_runtime.as_ref(),
                self.boot.as_ref().map(|boot| boot.tx.clone()),
                self.messaging_service.take(),
            ) {
                let effect = self
                    .pending_messaging_effects
                    .pop_front()
                    .expect("queue checked non-empty");
                let ctx = match &effect {
                    chat_messaging::Effect::LoadRoom { room_id } => chat_messaging::EffectContext {
                        room: self.messaging.store.room(room_id).cloned(),
                        me_id: self.messaging.me_id().to_owned(),
                        last_seq: 0,
                    },
                    chat_messaging::Effect::CatchUp { room_id } => chat_messaging::EffectContext {
                        room: None,
                        me_id: self.messaging.me_id().to_owned(),
                        last_seq: self.messaging.store.last_seq(room_id),
                    },
                    chat_messaging::Effect::CreateRoom { .. } => chat_messaging::EffectContext {
                        room: None,
                        me_id: self.messaging.me_id().to_owned(),
                        last_seq: 0,
                    },
                    _ => chat_messaging::EffectContext::default(),
                };
                self.messaging_effect_in_flight = true;
                let waker = self.waker.clone();
                rt.spawn(async move {
                    let mut service = service;
                    let outcome = service.execute_remote_effect(effect, &ctx).await;
                    let _ = tx.send(BootEvent::MessagingEffect {
                        outcome,
                        service: Box::new(service),
                    });
                    if let Some(w) = waker {
                        w();
                    }
                });
                changed = true;
            }
        }
        self.connection = match self.messaging.connection {
            chat_messaging::ConnectionPhase::Online => ConnectionState::Online,
            chat_messaging::ConnectionPhase::ConnectingRpc
            | chat_messaging::ConnectionPhase::Reconnecting => ConnectionState::Connecting,
            _ => ConnectionState::Offline,
        };
        changed
    }
}
