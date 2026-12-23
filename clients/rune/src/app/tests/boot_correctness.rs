    use super::super::*;
    use chat_core::proto::Project;

    fn failed_boot_state() -> AppState {
        let mut state = AppState::demo();
        state.mode = RuntimeMode::Live;
        let (tx, rx) = tokio_mpsc::unbounded_channel();
        state.boot = Some(BootState {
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
        state
    }

    #[test]
    fn boot_gate_does_not_report_ready_on_partial_failure_and_renders_error() {
        let mut state = failed_boot_state();
        for domain in BootDomain::ALL {
            if domain != BootDomain::Messaging {
                state.set_boot_status(domain, BootStatus::Ready);
            }
        }
        let failure =
            BootFailure::from_project(&ProjectError::from_reason("unavailable", "core offline"));
        state.set_boot_status(BootDomain::Messaging, BootStatus::Failed(failure.clone()));
        state.update_boot_ready();
        assert!(!state.boot_ready(), "failed domain must not report ready");
        assert_eq!(
            state.boot_domain_status(BootDomain::Messaging),
            BootStatus::Failed(failure)
        );
        assert_eq!(
            state.boot_domain_status(BootDomain::Forum),
            BootStatus::Ready,
            "partial failure must not block healthy domains"
        );
        assert!(
            state
                .last_error
                .as_deref()
                .is_some_and(|err| err.contains("core offline") && err.contains("retryable")),
            "last_error must be actionable/loggable: {:?}",
            state.last_error
        );
        let tokens = state.tokens(false);
        assert!(
            boot_error_banner(&state, &tokens).is_some(),
            "failed domain must render an error surface with retry"
        );
        let report = state.boot_report();
        assert!(report.contains("messaging=false"));
        assert!(report.contains("forum=true"));

        // Retry outcome for the domain unblocks the gate; banner disappears.
        state.set_boot_status(BootDomain::Messaging, BootStatus::Ready);
        if let Some(boot) = state.boot.as_mut() {
            boot.realtime_connected = true;
            boot.realtime_subscribed.push("room:r1".into());
        }
        state.update_boot_ready();
        assert!(state.boot_ready());
        assert!(state.boot_failures().is_empty());
        assert!(boot_error_banner(&state, &tokens).is_none());
    }

    #[test]
    fn hung_boot_domains_time_out_instead_of_loading_forever() {
        let mut state = failed_boot_state();
        state.set_boot_status(BootDomain::Messaging, BootStatus::Ready);
        if let Some(boot) = state.boot.as_mut() {
            boot.started = Instant::now() - BOOT_DOMAIN_TIMEOUT - Duration::from_millis(1);
        }
        state.update_boot_ready();
        assert!(!state.boot_ready());
        let failures = state.boot_failures();
        assert!(
            failures
                .iter()
                .any(|(domain, failure)| *domain == BootDomain::Realtime
                    && failure.code == "timeout"),
            "hung domains must surface timeout failures: {failures:?}"
        );
        assert!(
            failures
                .iter()
                .all(|(_, failure)| !failure.message.is_empty()),
            "timeouts are actionable, not silent"
        );
    }

    #[test]
    fn retry_clears_actionable_errors_and_preserves_live_draft_state() {
        let mut state = failed_boot_state();
        state.forum_docs.forum.room_id = "forum-1".into();
        state
            .forum_docs
            .forum
            .dispatch(chat_forum_docs::ForumAction::NewPostTitle(
                "unsent draft".into(),
            ));
        state.projects.workspace_id = "ws-1".into();
        state.last_error = Some("old failure".into());
        state.messaging.last_error = Some(chat_messaging::MessagingError::new(
            "unavailable",
            "offline",
            true,
        ));
        state.retry_boot();
        assert_eq!(state.boot_retry, 1);
        assert_eq!(
            state.forum_docs.forum.new_post_title.text, "unsent draft",
            "retry must not discard live UI state"
        );
        assert_ne!(
            state.last_error.as_deref(),
            Some("old failure"),
            "retry replaces stale error text with fresh status"
        );
    }

    #[test]
    fn settings_boot_merge_preserves_fields_changed_while_loading() {
        let baseline = chat_settings::SettingsState::default();
        let mut live = baseline.clone();
        live.preferences_version = 9;
        live.active_workspace_id = Some("ws-local".into());
        let mut boot = baseline.clone();
        boot.preferences_version = 2;
        boot.active_workspace_id = Some("ws-server".into());
        let merged = merge_settings_state(&live, Some(&baseline), boot.clone());
        assert_eq!(merged.preferences_version, 9);
        assert_eq!(merged.active_workspace_id.as_deref(), Some("ws-local"));
        let mut untouched = baseline.clone();
        untouched.active_workspace_id = Some("ws-server".into());
        let merged = merge_settings_state(&untouched, Some(&baseline), boot);
        assert_eq!(merged.preferences_version, 2);
        assert_eq!(merged.active_workspace_id.as_deref(), Some("ws-server"));
    }

    #[test]
    fn stale_project_command_results_are_ignored_after_newer_selection() {
        let mut state = AppState::demo();
        state.projects = ProjectsState::new("w1", Some("u1".into()), WorkspaceRole::Owner);
        state
            .projects
            .apply_action(ProjectsAction::OpenProject("p1".into()));
        let context = ProjectCommandContext {
            command: ProjectsCommand::LoadProject {
                project_id: "p1".into(),
            },
            workspace_id: "w1".into(),
            selection_epoch: state.projects.selection_epoch(),
            project_id: Some("p1".into()),
            task_id: None,
        };
        state
            .projects
            .apply_action(ProjectsAction::OpenProject("p2".into()));
        assert!(!state.project_context_is_current(&context));

        let stale_view = chat_core::proto::ProjectView {
            project: Some(Project {
                id: "p2".into(),
                workspace_id: "w1".into(),
                ..Default::default()
            }),
            ..Default::default()
        };
        state.apply_project_command_result(ProjectCommandTask {
            context,
            result: Ok(chat_projects::api::CommandOutcome::ProjectWorkspace {
                view: stale_view,
                members: vec![],
                tasks: vec![],
            }),
        });
        assert!(
            state.projects.workspace().is_none(),
            "stale delayed project response must not install workspace"
        );
        assert!(
            state
                .last_live_event
                .as_deref()
                .is_some_and(|event| event.contains("stale project result ignored"))
        );
    }
