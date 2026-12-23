//! Live boot kickoff and boot-event pumping.

use super::*;

impl AppState {
    /// Kick off all first-load domains off the UI thread. Nothing here blocks
    /// the frame loop: each task posts a `BootEvent` back and wakes Rune.
    pub(in crate::app) fn bootstrap_live(&mut self) {
        if self.authenticated_bootstrapped {
            return;
        }
        self.authenticated_bootstrapped = true;
        self.open_cold_cache();
        let (tx, rx) = tokio_mpsc::unbounded_channel();
        self.boot = Some(BootState {
            tx,
            rx,
            flags: BootFlags {
                auth: BootStatus::Ready,
                ..BootFlags::default()
            },
            ready_reported: false,
            started: Instant::now(),
            realtime_connected: false,
            realtime_subscribed: Vec::new(),
            settings_started: false,
            forum_started: false,
            docs_started: false,
            projects_started: false,
            required_room_channel: None,
            active_room_id: None,
            search_docs: 0,
        });
        let Some(rt) = self.live_runtime.as_ref().map(|rt| rt.handle().clone()) else {
            for domain in BootDomain::ALL {
                if domain != BootDomain::Auth {
                    self.set_boot_status(
                        domain,
                        BootStatus::Failed(BootFailure::new(
                            "unavailable",
                            "Live runtime is unavailable",
                            true,
                        )),
                    );
                }
            }
            return;
        };
        let tx = self.boot.as_ref().map(|b| b.tx.clone());
        let waker = self.waker.clone();
        // Messaging: bootstrap into a temporary state so the live UI state and
        // drafts stay authoritative in `AppState`; merge the loaded data on
        // return and surface failure per domain instead of always marking ready.
        if let (Some(rpc), Some(tx)) = (self.rpc.clone(), tx.clone()) {
            let config = self.config.clone();
            let service = MessagingService::new(rpc, config.clone());
            self.messaging_service = None;
            let waker = waker.clone();
            rt.spawn(async move {
                let mut service = service;
                let mut boot_messaging = MessagingState::new();
                let failure = match tokio::time::timeout(
                    BOOT_DOMAIN_TIMEOUT,
                    service.bootstrap(&mut boot_messaging),
                )
                .await
                {
                    Ok(()) => boot_messaging
                        .last_error
                        .as_ref()
                        .map(BootFailure::from_messaging),
                    Err(_) => Some(BootFailure::new(
                        "timeout",
                        "Messaging bootstrap timed out",
                        true,
                    )),
                };
                let realtime_rx = service.spawn_realtime(&config);
                let realtime_handle = service.realtime_handle().cloned();
                let channels = format!("{:?}", service.desired_channels());
                let _ = tx.send(BootEvent::Messaging(Ok(Box::new(MessagingBoot {
                    messaging: boot_messaging,
                    service,
                    realtime_rx,
                    realtime_handle,
                    channels,
                    failure,
                }))));
                if let Some(w) = waker {
                    w();
                }
            });
        } else {
            self.set_boot_status(
                BootDomain::Messaging,
                BootStatus::Failed(BootFailure::new(
                    "unavailable",
                    "Messaging RPC is unavailable",
                    true,
                )),
            );
        }
        // Settings: load into a fresh controller, merge its state into the live
        // controller (preserving local UI/theme/draft changes), and report the
        // first RPC failure instead of discarding all four errors.
        if let (Some(rpc), Some(tx)) = (self.rpc.clone(), tx.clone()) {
            if let Some(boot) = self.boot.as_mut() {
                boot.settings_started = true;
            }
            self.settings_boot_baseline = Some(self.settings.state().clone());
            let mut settings = SettingsController::in_memory();
            settings.set_rpc(Some(rpc));
            rt.spawn(async move {
                let failure = match tokio::time::timeout(BOOT_DOMAIN_TIMEOUT, async {
                    let mut failure: Option<BootFailure> = None;
                    if let Err(err) = settings.load_profile().await {
                        failure.get_or_insert_with(|| BootFailure::from_settings("profile", &err));
                    }
                    if let Err(err) = settings.load_preferences().await {
                        failure
                            .get_or_insert_with(|| BootFailure::from_settings("preferences", &err));
                    }
                    if let Err(err) = settings.load_workspaces().await {
                        failure
                            .get_or_insert_with(|| BootFailure::from_settings("workspaces", &err));
                    }
                    if let Err(err) = settings.refresh_security().await {
                        failure.get_or_insert_with(|| BootFailure::from_settings("security", &err));
                    }
                    failure
                })
                .await
                {
                    Ok(failure) => failure,
                    Err(_) => Some(BootFailure::new(
                        "timeout",
                        "Settings bootstrap timed out",
                        true,
                    )),
                };
                let state = settings.state().clone();
                let _ = tx.send(BootEvent::Settings(Ok(Box::new(SettingsBoot {
                    state,
                    failure,
                }))));
                if let Some(w) = waker {
                    w();
                }
            });
        } else {
            self.set_boot_status(
                BootDomain::Settings,
                BootStatus::Failed(BootFailure::new(
                    "unavailable",
                    "Settings RPC is unavailable",
                    true,
                )),
            );
        }
    }

    pub(in crate::app) fn poll_boot(&mut self) -> bool {
        let Some(boot) = self.boot.as_mut() else {
            return false;
        };
        let mut events = Vec::new();
        while let Ok(event) = boot.rx.try_recv() {
            events.push(event);
        }
        if events.is_empty() {
            return false;
        }
        for event in events {
            self.handle_boot_event(event);
        }
        true
    }
}
