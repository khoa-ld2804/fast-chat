//! Boot status, readiness reports and polling helpers.

use super::*;

impl AppState {
    /// Per-frame poll: drains auth/search results, pumps sync effects, and
    /// boots domain data after sign-in.
    pub fn poll(&mut self, tx: &mut Tx) -> bool {
        let poll_started = Instant::now();
        if self.authenticated_bootstrapped
            && self.auth.state().is_signed_out()
            && self.cache.is_some()
        {
            self.clear_cold_cache();
        }
        if self.messaging.store.session_revoked().is_some() {
            self.clear_cold_cache();
        }
        let mut changed = self.bench_cycle(tx);
        if self.auth.poll() {
            changed = true;
            if let Some(rpc) = &self.rpc {
                rpc.sync_session(&self.sessions);
            }
            if self.auth.state().is_authenticated()
                && !self.authenticated_bootstrapped
                && self.mode == RuntimeMode::Live
            {
                self.boot_trace("auth", "session authenticated");
                self.bootstrap_live();
                changed = true;
            }
        }
        if self.mode == RuntimeMode::Live {
            changed |= self.poll_boot();
            changed |= self.poll_search(tx);
            changed |= self.pump_messaging();
            changed |= self.pump_realtime();
            changed |= self.pump_forum_docs();
            changed |= self.pump_projects();
            self.update_boot_ready();
        }
        self.max_poll_us
            .fetch_max(poll_started.elapsed().as_micros() as u64, Ordering::Relaxed);
        changed
    }

    /// Longest single `poll` pass observed on this state (ms).
    pub fn max_poll_ms(&self) -> f64 {
        self.max_poll_us.load(Ordering::Relaxed) as f64 / 1000.0
    }

    /// True when no messaging effect/RPC is queued or in flight.
    pub fn messaging_idle(&self) -> bool {
        !self.messaging_effect_in_flight
            && self.pending_messaging_effects.is_empty()
            && !self.messaging.has_pending_effects()
    }

    /// True when no forum mutation is queued or in flight.
    pub fn forum_idle(&self) -> bool {
        !self.forum_pump_in_flight
            && self.forum_docs.forum.pending_effect.is_none()
            && self.forum_docs.forum.pending_posts.is_empty()
            && self.forum_docs.forum.pending_comments.is_empty()
            && self.forum_docs.forum.pending_votes.is_empty()
    }

    /// True once auth + every initial live dataset + realtime are loaded.
    /// A failed domain stays failed (not ready) until explicitly retried.
    pub fn boot_ready(&self) -> bool {
        self.boot.as_ref().is_some_and(|boot| boot.ready_reported)
    }

    /// Inspect one live boot domain's state (Pending/Ready/Failed).
    pub fn boot_domain_status(&self, domain: BootDomain) -> BootStatus {
        self.boot
            .as_ref()
            .map(|boot| boot.flags.get(domain))
            .unwrap_or(BootStatus::Pending)
    }

    /// Failed boot domains with actionable typed failures, in stable order.
    pub fn boot_failures(&self) -> Vec<(BootDomain, BootFailure)> {
        let Some(boot) = self.boot.as_ref() else {
            return Vec::new();
        };
        BootDomain::ALL
            .into_iter()
            .filter_map(|domain| match boot.flags.get(domain) {
                BootStatus::Failed(failure) => Some((domain, failure)),
                _ => None,
            })
            .collect()
    }

    /// Set one boot domain outcome and keep the global `last_error` mirror
    /// actionable/loggable (the per-domain status remains authoritative).
    pub(in crate::app) fn set_boot_status(&mut self, domain: BootDomain, status: BootStatus) {
        if let Some(failure) = status.failure() {
            self.last_error = Some(format!("{}: {}", domain.label(), failure.actionable()));
            self.boot_trace(domain.label(), &format!("FAILED {}", failure.actionable()));
        }
        if let Some(boot) = self.boot.as_mut() {
            boot.flags.set(domain, status);
        }
    }

    /// Retry first-load domains without discarding live/authoritative state.
    pub fn retry_boot(&mut self) {
        if self.mode != RuntimeMode::Live {
            return;
        }
        self.boot_retry = self.boot_retry.saturating_add(1);
        self.last_error = None;
        self.messaging.last_error = None;
        self.forum_docs.forum.error = None;
        self.forum_docs.documents.document.error = None;
        self.projects.projects_error = None;
        self.messaging_effect_in_flight = false;
        self.in_flight_project_commands = 0;
        self.in_flight_project_command = None;
        self.forum_pump_in_flight = false;
        self.doc_pump_in_flight = false;
        self.live_boot_started = true;
        self.authenticated_bootstrapped = false;
        if self.auth.state().is_authenticated() {
            self.bootstrap_live();
        } else {
            self.auth.dispatch(AuthAction::Start);
        }
    }

    /// Readiness evidence for benchmarks/tests.
    pub fn boot_report(&self) -> String {
        let Some(boot) = self.boot.as_ref() else {
            return "boot=not-started".to_owned();
        };
        let f = &boot.flags;
        format!(
            "total_ms={:.1} first_view_ms={:.1} flags[auth={} messaging={} room={} search={} forum={} docs={} projects={} settings={} notifications={} realtime={}] rooms={} room_messages={} workspaces={} projects={} project_tasks={} my_tasks={} notifications={} forum_posts={} doc_chars={} search_docs={} realtime_status={:?} subscribed={:?}",
            self.app_started.elapsed().as_secs_f64() * 1000.0,
            self.first_view_ms.load(Ordering::Relaxed) as f64 / 1000.0,
            f.auth.is_ready(),
            f.messaging.is_ready(),
            f.active_room.is_ready(),
            f.search.is_ready(),
            f.forum.is_ready(),
            f.documents.is_ready(),
            f.projects.is_ready(),
            f.settings.is_ready(),
            f.notifications.is_ready(),
            f.realtime.is_ready(),
            self.messaging.store.rooms().len(),
            self.selected_room_id
                .as_deref()
                .map(|id| self.messaging.store.messages(id).len())
                .unwrap_or(0),
            self.messaging.workspaces.len(),
            self.projects.projects.len(),
            self.projects
                .workspace
                .as_ref()
                .map(|ws| ws.tasks.len())
                .unwrap_or(0),
            self.projects.my_tasks.len(),
            self.projects.notifications.len(),
            self.forum_docs.forum.posts.len(),
            self.forum_docs
                .documents
                .document
                .body_markdown
                .chars()
                .count(),
            boot.search_docs,
            self.realtime_status,
            boot.realtime_subscribed,
        )
    }

    pub(in crate::app) fn boot_trace(&self, stage: &str, detail: &str) {
        if self.boot_trace_enabled() {
            let ms = self.app_started.elapsed().as_secs_f64() * 1000.0;
            eprintln!("fastchat-boot: {stage} +{ms:.1}ms {detail}");
        }
    }

    pub(in crate::app) fn boot_trace_enabled(&self) -> bool {
        std::env::var_os("FASTCHAT_BOOT_TRACE").is_some_and(|v| v != "0")
    }
}
