//! Projects bootstrap application and readiness updates.

use super::*;

impl AppState {
    pub(in crate::app) fn apply_projects_boot(&mut self, data: ProjectsBootData) {
        let ProjectsBootData {
            workspace_id,
            list,
            my_tasks,
            notifications,
            active,
            active_error,
        } = data;
        if workspace_id != self.projects.workspace_id {
            let failure = BootFailure::new(
                "stale_workspace",
                "Projects bootstrap finished after the workspace changed",
                true,
            );
            self.set_boot_status(BootDomain::Projects, BootStatus::Failed(failure.clone()));
            self.set_boot_status(BootDomain::Notifications, BootStatus::Failed(failure));
            return;
        }
        let mut projects_failure: Option<BootFailure> = None;
        match list {
            Ok(projects) => {
                self.projects
                    .apply_action(ProjectsAction::ApplyProjects(projects));
            }
            Err(err) => {
                projects_failure = Some(BootFailure::from_project(&err));
                self.projects.projects_error = Some(err);
            }
        }
        match my_tasks {
            Ok(tasks) => {
                self.projects
                    .apply_action(ProjectsAction::ApplyMyTasks(tasks));
            }
            Err(err) => {
                projects_failure.get_or_insert_with(|| BootFailure::from_project(&err));
                self.projects.projects_error = Some(err);
            }
        }
        let notifications_result = match notifications {
            Ok((notifications, unread_count)) => {
                self.projects
                    .apply_action(ProjectsAction::ApplyNotifications {
                        notifications,
                        unread_count,
                    });
                None
            }
            Err(err) => Some(BootFailure::from_project(&err)),
        };
        if let Some(err) = active_error {
            projects_failure.get_or_insert_with(|| BootFailure::from_project(&err));
            self.projects.projects_error = Some(err);
        }
        if let Some((view, members, tasks)) = active {
            let project_id = view
                .project
                .as_ref()
                .map(|p| p.id.as_str())
                .unwrap_or_default();
            let still_selected = match &self.projects.route {
                ProjectsRoute::Project(selected) => selected == project_id,
                ProjectsRoute::Home | ProjectsRoute::MyTasks => true,
            };
            if still_selected {
                self.projects
                    .apply_action(ProjectsAction::ApplyProjectView {
                        view: Box::new(view),
                        members,
                        tasks,
                    });
            }
        }
        if let Some(failure) = projects_failure {
            self.set_boot_status(BootDomain::Projects, BootStatus::Failed(failure));
        } else {
            self.set_boot_status(BootDomain::Projects, BootStatus::Ready);
        }
        match notifications_result {
            Some(failure) => {
                self.set_boot_status(BootDomain::Notifications, BootStatus::Failed(failure));
            }
            None => {
                self.set_boot_status(BootDomain::Notifications, BootStatus::Ready);
            }
        }
        self.boot_trace(
            "projects",
            &format!(
                "projects={} my_tasks={} notifications={} active_tasks={}",
                self.projects.projects.len(),
                self.projects.my_tasks.len(),
                self.projects.notifications.len(),
                self.projects
                    .workspace
                    .as_ref()
                    .map(|ws| ws.tasks.len())
                    .unwrap_or(0)
            ),
        );
    }

    pub(in crate::app) fn update_boot_ready(&mut self) {
        let (
            ready_reported,
            elapsed,
            realtime_ok,
            realtime_failed,
            realtime_connected,
            required_channel,
            subscribed,
            flags_snapshot,
        ) = {
            let Some(boot) = self.boot.as_ref() else {
                return;
            };
            let realtime_ok = boot.realtime_connected
                && !boot.realtime_subscribed.is_empty()
                && boot
                    .required_room_channel
                    .as_ref()
                    .is_none_or(|channel| boot.realtime_subscribed.contains(channel));
            (
                boot.ready_reported,
                boot.started.elapsed(),
                realtime_ok,
                matches!(boot.flags.realtime, BootStatus::Failed(_)),
                boot.realtime_connected,
                boot.required_room_channel.clone(),
                boot.realtime_subscribed.clone(),
                BootDomain::ALL.map(|domain| boot.flags.get(domain)),
            )
        };
        if ready_reported {
            return;
        }
        let _ = (required_channel, subscribed);
        if !realtime_ok && !realtime_failed && elapsed >= REALTIME_BOOT_TIMEOUT {
            self.set_boot_status(
                BootDomain::Realtime,
                BootStatus::Failed(BootFailure::new(
                    "timeout",
                    "Realtime connection timed out; live updates are unavailable",
                    true,
                )),
            );
        } else if realtime_ok
            && !flags_snapshot[BootDomain::ALL
                .iter()
                .position(|domain| *domain == BootDomain::Realtime)
                .unwrap()]
            .is_ready()
        {
            self.set_boot_status(BootDomain::Realtime, BootStatus::Ready);
        }
        // Settle any domain whose worker never reported (bounded loading:
        // never show an infinite spinner after the boot budget elapses).
        if elapsed >= BOOT_DOMAIN_TIMEOUT {
            let mut pending = Vec::new();
            if let Some(boot) = self.boot.as_ref() {
                for domain in BootDomain::ALL {
                    if matches!(boot.flags.get(domain), BootStatus::Pending)
                        && !(domain == BootDomain::Realtime && realtime_ok && realtime_connected)
                    {
                        pending.push(domain);
                    }
                }
            }
            for domain in pending {
                self.set_boot_status(
                    domain,
                    BootStatus::Failed(BootFailure::new(
                        "timeout",
                        format!("{} load timed out", domain.label()),
                        true,
                    )),
                );
            }
        }
        let ready = self.boot.as_ref().is_some_and(|boot| {
            BootDomain::ALL
                .into_iter()
                .all(|domain| boot.flags.get(domain).is_ready())
                && boot.realtime_connected
        });
        if !ready {
            return;
        }
        if let Some(boot) = self.boot.as_mut() {
            boot.ready_reported = true;
        }
        self.last_error = None;
        let report = self.boot_report();
        eprintln!("fastchat-boot: READY {report}");
    }
}
