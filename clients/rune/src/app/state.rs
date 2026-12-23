//! AppState construction, navigation and theme state.

use super::*;

impl AppState {
    /// Entry point for `AppSpec::init`: live unless demo mode was requested.
    pub fn init() -> Self {
        if demo_requested() {
            Self::demo()
        } else {
            Self::live()
        }
    }

    pub(super) fn live() -> Self {
        let config = AppConfig::from_env().normalized();
        let live_runtime = tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .thread_name("chat-live")
            .enable_all()
            .build()
            .ok();
        let rpc = live_runtime.as_ref().and_then(|rt| {
            let _guard = rt.enter();
            ChatRpc::connect_lazy(&config).ok()
        });
        let platform = Platform::default_adapters();
        // Dev/bench opt-in: `FASTCHAT_SECRET_FILE=1` uses the user-only file
        // secret store instead of the OS keyring (which may prompt or hang in
        // headless CI sessions). Production keeps the keyring default.
        let secrets: Box<dyn chat_platform::SecretStore> =
            if std::env::var_os("FASTCHAT_SECRET_FILE").is_some_and(|v| v != "0") {
                Box::new(chat_platform::FileSecretStore::new(
                    chat_platform::FileSecretStore::default_location(),
                ))
            } else {
                platform.secrets
            };
        let sessions = Arc::new(SessionManager::new(secrets));
        let auth_backend = match &rpc {
            Some(rpc) => match RpcAuthBackend::new(rpc.clone()) {
                Ok(backend) => Arc::new(backend) as Arc<dyn chat_auth::AuthBackend>,
                Err(_) => Arc::new(OfflineBackend),
            },
            None => Arc::new(OfflineBackend),
        };
        let auth = AuthController::new(
            auth_backend,
            sessions.clone(),
            platform.browser_auth,
            config.core_url.clone(),
        );
        let mut settings = SettingsController::in_memory();
        if let Some(rpc) = &rpc {
            settings.set_rpc(Some(rpc.clone()));
        }
        let search = SearchState::new(Vec::new(), Vec::new());
        let (messaging_service, search_rpc, project_api) = match &rpc {
            Some(rpc) => (
                Some(MessagingService::new(rpc.clone(), config.clone())),
                Some(chat_search::SearchRpc::new(rpc.clone())),
                Some(ProjectApi::new(rpc.clone())),
            ),
            None => (None, None, None),
        };
        Self {
            app_started: Instant::now(),
            first_view_logged: AtomicBool::new(false),
            first_view_ms: AtomicU64::new(0),
            max_poll_us: AtomicU64::new(0),
            mode: RuntimeMode::Live,
            screen: Screen::Chats,
            overlay: OverlayMode::None,
            selected_room_id: None,
            mobile_chat_open: false,
            connection: ConnectionState::Offline,
            config,
            rpc,
            sessions,
            auth,
            messaging: MessagingState::new(),
            search,
            forum_docs: ForumDocsState::new("", ""),
            projects: ProjectsState::new("", None, WorkspaceRole::Member),
            settings,
            cache: None,
            live_runtime,
            messaging_service,
            realtime_handle: None,
            realtime_rx: None,
            forum_controller: None,
            document_controller: None,
            project_api,
            search_worker: None,
            search_rpc,
            waker: None,
            boot: None,
            in_flight_project_commands: 0,
            in_flight_project_command: None,
            boot_retry: 0,
            settings_boot_baseline: None,
            messaging_effect_in_flight: false,
            pending_messaging_effects: VecDeque::new(),
            forum_pump_in_flight: false,
            doc_pump_in_flight: false,
            realtime_status: None,
            live_boot_started: false,
            authenticated_bootstrapped: false,
            last_error: None,
            last_live_event: None,
        }
    }

    /// Deterministic offline seed used by headless scenes and tests.
    pub fn demo() -> Self {
        let config = AppConfig::default();
        let rpc: Option<ChatRpc> = None;
        let sessions = Arc::new(SessionManager::new(Box::new(
            chat_platform::MemorySecretStore::new(),
        )));
        let backend = Arc::new(OfflineBackend) as Arc<dyn chat_auth::AuthBackend>;
        let auth = AuthController::new(
            backend,
            sessions.clone(),
            Box::new(chat_platform::MemoryBrowserAuth::default()),
            config.core_url.clone(),
        );

        // Workspace + rooms in the messaging store.
        let mut messaging = MessagingState::new();
        let ws = proto::Workspace {
            id: "ws-design".into(),
            name: "Design".into(),
            initials: "D".into(),
            tone: "accent".into(),
            domain: "design.local".into(),
            role: "owner".into(),
            member_count: 12,
            owner_id: "u-alex".into(),
            ..Default::default()
        };
        messaging.workspaces = vec![ws];
        messaging.active_workspace_id = Some("ws-design".into());
        messaging.connection = chat_messaging::ConnectionPhase::Online;
        messaging.rooms_loaded = true;
        messaging.store.set_me(proto::User {
            id: "u-alex".into(),
            handle: "alex".into(),
            display_name: "Alex Kim".into(),
            team: "Design".into(),
            email: "alex@example.com".into(),
            ..Default::default()
        });
        messaging.users.insert(
            "u-alex".into(),
            proto::User {
                id: "u-alex".into(),
                handle: "alex".into(),
                display_name: "Alex Kim".into(),
                team: "Design".into(),
                ..Default::default()
            },
        );
        for (id, name) in [
            ("u-maya", "Maya Chen"),
            ("u-sofia", "Sofia Almeida"),
            ("u-jonas", "Jonas Berg"),
            ("u-theo", "Theo Lindqvist"),
        ] {
            messaging.users.insert(
                id.into(),
                proto::User {
                    id: id.into(),
                    handle: name.split(' ').next().unwrap_or(name).to_lowercase(),
                    display_name: name.into(),
                    ..Default::default()
                },
            );
        }
        let rooms = vec![
            room(
                "r-general",
                proto::RoomKind::Group,
                "general",
                "Company-wide chatter",
                3,
                "u-sofia",
            ),
            room(
                "r-design",
                proto::RoomKind::Group,
                "design",
                "Design system and product critique",
                2,
                "u-maya",
            ),
            room(
                "r-eng",
                proto::RoomKind::Group,
                "engineering",
                "Native client and Go core",
                1,
                "u-jonas",
            ),
            room(
                "r-forum",
                proto::RoomKind::Forum,
                "design-review",
                "Longer threads that stay readable",
                5,
                "u-sofia",
            ),
            room(
                "r-doc",
                proto::RoomKind::Document,
                "design-notes",
                "Living design notes",
                1,
                "u-maya",
            ),
        ];
        messaging.store.set_rooms(rooms.clone());
        messaging.store.set_history(
            "r-general",
            vec![
                demo_message(
                    "m1",
                    "r-general",
                    1,
                    "u-sofia",
                    "Reminder: design review on Friday at 15:00.",
                    1_700_000_060_000,
                ),
                demo_message(
                    "m2",
                    "r-general",
                    2,
                    "u-maya",
                    "Tokens are mapped in `chat-ui::theme` with AA contrast checks.",
                    1_700_000_090_000,
                ),
                demo_message(
                    "m3",
                    "r-general",
                    3,
                    "u-sofia",
                    "Centrifugo stays on binary Protobuf; no JSON fallback.",
                    1_700_000_120_000,
                ),
            ],
        );
        messaging.store.set_last_read_seq("r-general", 2);
        messaging.store.set_history(
            "r-design",
            vec![
                demo_message(
                    "m4",
                    "r-design",
                    1,
                    "u-maya",
                    "Five palettes: Discord, Slack, Linear, Mono, Notebook.",
                    1_699_999_970_000,
                ),
                demo_message(
                    "m5",
                    "r-design",
                    2,
                    "u-alex",
                    "Bricolage headings, Geist body, Geist Mono metadata.",
                    1_700_000_000_000,
                ),
            ],
        );
        messaging.store.set_history(
            "r-eng",
            vec![demo_message(
                "m6",
                "r-eng",
                1,
                "u-jonas",
                "One Rust workspace for proto/core/platform/ui/auth/messaging.",
                1_699_998_900_000,
            )],
        );
        messaging.selected_room_id = Some("r-general".into());

        let mut search = SearchState::new(Vec::new(), Vec::new());
        let docs = documents_from_store(&messaging.store, &[]);
        search.dispatch(SearchAction::SetCorpus {
            documents: docs,
            users: messaging.users.values().cloned().collect(),
        });

        // Forum + document workspace demo seed.
        let mut forum_docs = ForumDocsState::new("r-forum", "r-doc");
        forum_docs.reload_tree(&rooms);
        seed_forum(&mut forum_docs.forum);
        seed_document(&mut forum_docs.documents);

        // Settings controller with a demo profile/workspace and dark Discord.
        let mut settings = SettingsController::in_memory();
        let _ = settings.dispatch(SettingsAction::SetUserProfile(chat_settings::UserProfile {
            id: "u-alex".into(),
            handle: "alex".into(),
            display_name: "Alex Kim".into(),
            avatar_url: String::new(),
            team: "Design".into(),
            email: Some("alex@example.com".into()),
            email_verified: true,
            mfa_enabled: true,
            created_at_ms: 0,
        }));
        let _ = settings.dispatch(SettingsAction::SetWorkspaces {
            workspaces: vec![chat_settings::WorkspaceSettings {
                id: "ws-design".into(),
                name: "Design".into(),
                initials: "D".into(),
                tone: "accent".into(),
                domain: "design.local".into(),
                invite_code: "DESIGN".into(),
                role: "owner".into(),
                member_count: 12,
                owner_id: "u-alex".into(),
            }],
            active_workspace_id: Some("ws-design".into()),
        });

        // Projects demo state.
        let mut projects =
            ProjectsState::new("ws-design", Some("u-alex".into()), WorkspaceRole::Owner);
        projects.set_appearance(Palette::default(), false);
        seed_projects(&mut projects);

        Self {
            app_started: Instant::now(),
            first_view_logged: AtomicBool::new(false),
            first_view_ms: AtomicU64::new(0),
            max_poll_us: AtomicU64::new(0),
            mode: RuntimeMode::Demo,
            screen: Screen::Chats,
            overlay: OverlayMode::None,
            selected_room_id: Some("r-general".into()),
            mobile_chat_open: false,
            connection: ConnectionState::Online,
            config,
            rpc,
            sessions,
            auth,
            messaging,
            search,
            forum_docs,
            projects,
            settings,
            cache: None,
            live_runtime: None,
            messaging_service: None,
            realtime_handle: None,
            realtime_rx: None,
            forum_controller: None,
            document_controller: None,
            project_api: None,
            search_worker: None,
            search_rpc: None,
            waker: None,
            boot: None,
            in_flight_project_commands: 0,
            in_flight_project_command: None,
            boot_retry: 0,
            settings_boot_baseline: None,
            messaging_effect_in_flight: false,
            pending_messaging_effects: VecDeque::new(),
            forum_pump_in_flight: false,
            doc_pump_in_flight: false,
            realtime_status: None,
            live_boot_started: true,
            authenticated_bootstrapped: true,
            last_error: None,
            last_live_event: None,
        }
    }

    /// Force demo data and a specific shell screen (used by tests and scenes).
    pub fn for_screen(screen: Screen) -> Self {
        let mut state = Self::demo();
        state.screen = screen;
        state
    }

    // ---------------------------------------------------------------- theme

    pub fn palette(&self) -> Palette {
        Palette::from_id(self.settings.state().appearance.palette.id())
    }

    pub fn theme_mode(&self) -> ThemeMode {
        match self.settings.state().appearance.theme_mode {
            chat_settings::theme::ThemeMode::Light => ThemeMode::Light,
            chat_settings::theme::ThemeMode::Dark => ThemeMode::Dark,
            chat_settings::theme::ThemeMode::System => ThemeMode::System,
        }
    }

    pub fn tokens(&self, system_dark: bool) -> ChatTokens {
        chat_settings::theme::resolve_tokens(
            self.settings.state().appearance.palette,
            self.settings.state().appearance.theme_mode,
            system_dark,
        )
    }

    /// Attach the Rune waker to async workers (called from `AppSpec::setup`).
    pub fn set_waker(&mut self, waker: rune::Waker) {
        self.auth.set_waker(waker.clone());
        if let Some(worker) = self.search_worker.as_ref() {
            worker.set_waker(waker.clone());
        }
        self.waker = Some(waker);
    }

    /// Programmatic appearance update used by scenes and tests.
    pub fn set_theme(&mut self, palette: Palette, mode: ThemeMode) {
        let _ = self.settings.dispatch(SettingsAction::SetPalette(
            chat_settings::theme::PaletteId::from_ui(palette),
        ));
        let _ = self
            .settings
            .dispatch(SettingsAction::SetThemeMode(match mode {
                ThemeMode::Light => chat_settings::theme::ThemeMode::Light,
                ThemeMode::Dark => chat_settings::theme::ThemeMode::Dark,
                ThemeMode::System => chat_settings::theme::ThemeMode::System,
            }));
    }

    // ----------------------------------------------------------- navigation

    pub fn select_screen(&mut self, screen: Screen) {
        self.screen = screen;
        if screen != Screen::Chats {
            self.mobile_chat_open = false;
        }
    }

    pub fn open_search(&mut self) {
        self.search.dispatch(SearchAction::Open);
    }

    pub fn close_search(&mut self) {
        self.search.dispatch(SearchAction::Close);
    }

    pub fn select_room(&mut self, room_id: &str) {
        let previous = self
            .selected_room_id
            .clone()
            .filter(|previous| previous != room_id);
        self.messaging.selected_room_id = Some(room_id.to_owned());
        self.selected_room_id = Some(room_id.to_owned());
        self.mobile_chat_open = true;
        self.messaging.dispatch(MsgAction::SelectRoom {
            room_id: Some(room_id.to_owned()),
        });
        if let Some(previous) = previous.as_deref() {
            self.spill_cold_room(previous);
        }
        if self.messaging.store.messages(room_id).is_empty() {
            self.load_cold_room(room_id);
        }
    }
}
