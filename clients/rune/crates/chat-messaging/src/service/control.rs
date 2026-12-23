use super::*;

impl MessagingService {
    pub fn new(rpc: ChatRpc, config: AppConfig) -> Self {
        let (upload_tx, upload_rx) = mpsc::unbounded_channel();
        Self {
            backend: MessagingBackend::new(rpc, config),
            controls: HashMap::new(),
            upload_tasks: HashMap::new(),
            upload_tx,
            upload_rx,
            desired_channels: RealtimeChannels::default(),
            realtime: None,
        }
    }

    pub fn backend(&self) -> &MessagingBackend {
        &self.backend
    }

    pub fn config(&self) -> &AppConfig {
        self.backend.config()
    }

    pub fn desired_channels(&self) -> &RealtimeChannels {
        &self.desired_channels
    }

    /// Attach the shared realtime handle so channel-intent updates reach it.
    pub fn attach_realtime(&mut self, handle: RealtimeHandle) {
        handle.update_channels(self.desired_channels.clone());
        self.realtime = Some(handle);
    }

    /// Spawn the shared Centrifugo worker using the current channel intent.
    /// Returns the update receiver; feed every update into
    /// [`MessagingState::apply_realtime_update`] then call [`Self::pump`].
    pub fn spawn_realtime(&mut self, config: &AppConfig) -> RealtimeUpdateReceiver {
        let rpc = self.backend.rpc().clone();
        let channels = self.desired_channels.clone();
        let (handle, rx) = spawn_realtime(
            config.realtime.clone(),
            channels,
            move |room_ids, project_ids| {
                let rpc = rpc.clone();
                async move { fetch_realtime_grant(&rpc, &room_ids, &project_ids).await }
            },
        );
        self.realtime = Some(handle);
        rx
    }

    pub fn realtime_handle(&self) -> Option<&RealtimeHandle> {
        self.realtime.as_ref()
    }

    /// Update channel intent from the UI thread (`UpdateRealtimeChannels`).
    pub fn set_realtime_channels(&mut self, user_id: Option<String>, room_ids: Vec<String>) {
        self.desired_channels = RealtimeChannels::new(user_id, room_ids, [] as [&str; 0]);
        if let Some(handle) = &self.realtime {
            handle.update_channels(self.desired_channels.clone());
        }
    }
}
