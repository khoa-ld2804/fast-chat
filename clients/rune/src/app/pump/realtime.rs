//! Realtime update pump.

use super::*;

impl AppState {
    pub(in crate::app) fn pump_realtime(&mut self) -> bool {
        let mut changed = false;
        if let Some(rx) = self.realtime_rx.as_mut() {
            let mut updates = Vec::new();
            rx.drain_up_to(64, &mut updates);
            for update in updates {
                match &update {
                    RealtimeUpdate::Status(status) => {
                        self.realtime_status = Some(*status);
                        self.messaging.dispatch(MsgAction::RealtimeStatus(*status));
                        if let Some(boot) = self.boot.as_mut() {
                            boot.realtime_connected = *status == RealtimeStatus::Connected;
                        }
                        if matches!(
                            status,
                            RealtimeStatus::Connected | RealtimeStatus::Reconnecting
                        ) {
                            self.last_live_event = Some(format!("realtime status: {status:?}"));
                        }
                    }
                    RealtimeUpdate::Connected { .. } => {
                        if let Some(boot) = self.boot.as_mut() {
                            boot.realtime_connected = true;
                        }
                        self.boot_trace("realtime", "connected");
                    }
                    RealtimeUpdate::Subscribed { channel, .. } => {
                        if let Some(boot) = self.boot.as_mut() {
                            if !boot.realtime_subscribed.contains(channel) {
                                boot.realtime_subscribed.push(channel.clone());
                            }
                        }
                        self.boot_trace("realtime", &format!("subscribed {channel}"));
                    }
                    RealtimeUpdate::Disconnected {
                        reason,
                        will_reconnect,
                        ..
                    } => {
                        if let Some(boot) = self.boot.as_mut() {
                            boot.realtime_connected = false;
                        }
                        self.boot_trace(
                            "realtime",
                            &format!("disconnected {reason:?} reconnect={will_reconnect}"),
                        );
                    }
                    RealtimeUpdate::Publication { channel, event } => {
                        self.last_live_event =
                            Some(format!("realtime publication on {channel}: {event:?}"));
                    }
                    RealtimeUpdate::Error(err) => {
                        let failure = BootFailure::new(
                            "realtime",
                            format!("Realtime connection error: {err}"),
                            true,
                        );
                        self.last_live_event = Some(format!("realtime error: {err}"));
                        self.last_error = Some(failure.actionable());
                        if let Some(boot) = self.boot.as_mut() {
                            if !boot.ready_reported {
                                boot.flags.realtime = BootStatus::Failed(failure);
                            }
                        }
                        self.boot_trace("realtime", &format!("error {err}"));
                    }
                    _ => {}
                }
                self.messaging.apply_realtime_update(update);
                changed = true;
            }
        }
        changed
    }
}
