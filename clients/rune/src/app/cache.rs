//! Cold-cache open/close and disk spill helpers.

use super::*;

impl AppState {
    /// Cold cache: open under the app-data dir with a strict local quota. Failure
    /// disables only the cache (room history still comes from the network).
    pub(super) fn open_cold_cache(&mut self) {
        if self.mode != RuntimeMode::Live || self.cache.is_some() {
            return;
        }
        let config = chat_cache::CacheConfig {
            max_bytes: 8 << 20,
            max_entry_bytes: 1 << 20,
            max_messages_per_room: 200,
            max_rooms: 64,
            // Bound redb's own page cache; cold reads are small room pages.
            cache_size_bytes: 512 << 10,
            ..chat_cache::CacheConfig::default()
        };
        match chat_cache::DiskCache::open_with_config(chat_cache::default_cache_dir(), config) {
            Ok(cache) => {
                if let Ok(metas) = cache.all_meta() {
                    for meta in metas {
                        self.messaging
                            .store
                            .set_last_read_seq(&meta.room_id, meta.read_seq);
                    }
                }
                self.cache = Some(Arc::new(cache));
            }
            Err(err) => {
                self.last_live_event = Some(format!("cold cache unavailable: {err}"));
            }
        }
    }

    pub(super) fn clear_cold_cache(&mut self) {
        if let Some(cache) = self.cache.take() {
            let _ = cache.clear();
        }
    }

    /// Spill the room being left, then drop its messages from RAM. Snapshot
    /// and meta are written only when both succeed, so eviction never loses a
    /// room that could not be persisted; secrets are never included.
    pub(super) fn spill_cold_room(&mut self, room_id: &str) {
        let Some(cache) = self.cache.as_ref() else {
            return;
        };
        let Some((last_seq, read_seq, messages)) = self.messaging.store.room_snapshot(room_id)
        else {
            return;
        };
        let snapshot = chat_cache::RoomSnapshot::new(room_id, last_seq, read_seq, messages);
        let meta = chat_cache::StoredRoomMeta {
            room_id: room_id.to_owned(),
            last_seq,
            read_seq,
        };
        if cache.store_room(&snapshot).is_ok() && cache.save_meta(&meta).is_ok() {
            self.messaging.store.drop_cached_room(room_id);
        }
    }

    pub(super) fn load_cold_room(&mut self, room_id: &str) {
        let Some(cache) = self.cache.as_ref() else {
            return;
        };
        match cache.get_room(room_id) {
            Ok(Some(snapshot)) if snapshot.room_id == room_id => {
                self.messaging.store.restore_cached_room(
                    room_id,
                    snapshot.messages,
                    snapshot.last_seq,
                    snapshot.read_seq,
                );
            }
            Ok(_) => {}
            Err(_) => {
                // Corrupt entries were quarantined by DiskCache; network reload.
            }
        }
    }

    pub fn close_room(&mut self) {
        self.mobile_chat_open = false;
        self.selected_room_id = None;
        self.messaging.selected_room_id = None;
        self.messaging
            .dispatch(MsgAction::SelectRoom { room_id: None });
    }

    pub fn toggle_security(&mut self) {
        self.overlay = if self.overlay == OverlayMode::Auth {
            OverlayMode::None
        } else {
            OverlayMode::Auth
        };
    }

    pub(super) fn signed_out(&self) -> bool {
        self.mode == RuntimeMode::Live && !self.auth.state().is_authenticated()
    }

    // ------------------------------------------------------------ live hooks

    /// Route an incoming `fastchat://` / OIDC callback link into auth state.
    pub fn handle_deep_link(&mut self, url: &str) {
        let trimmed = url.trim();
        if trimmed.is_empty() {
            return;
        }
        self.last_live_event = Some(format!("deep link: {trimmed}"));
        if trimmed.starts_with("fastchat://")
            && (trimmed.contains("auth/callback") || trimmed.contains("oidc"))
        {
            self.auth
                .dispatch(AuthAction::OidcCallback(trimmed.to_owned()));
            self.overlay = OverlayMode::Auth;
        } else if trimmed.starts_with("fastchat://")
            || trimmed.starts_with("https://")
            || trimmed.starts_with("http://")
        {
            // Non-auth links are surfaced to auth notice/deep-link diagnostics
            // without navigating away from the shell.
        }
    }

    /// Called once after the first frame (from `App::on_ready`) once wakers are
    /// attached.
    /// Benchmark-only state traversal for `scripts/memory-bench.sh`:
    /// `FASTCHAT_BENCH_CYCLE=1` cycles every screen × palette × light/dark ×
    /// locale × settings section on a wall-clock tick so the real window paints
    /// every state while memory is sampled. No effect unless the env is set.
    pub(super) fn bench_cycle(&mut self, tx: &mut Tx) -> bool {
        use chat_settings::SettingsSection;
        use chat_settings::i18n::LanguageId as Locale;
        use std::sync::atomic::AtomicU64 as Tick;

        static ENABLED: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
        if !*ENABLED.get_or_init(|| {
            self.mode == RuntimeMode::Demo
                && std::env::var_os("FASTCHAT_BENCH_CYCLE").is_some_and(|v| v != "0")
        }) {
            return false;
        }
        static LAST: Tick = Tick::new(u64::MAX);
        static PERIOD_MS: std::sync::OnceLock<u64> = std::sync::OnceLock::new();
        let period = *PERIOD_MS.get_or_init(|| {
            std::env::var("FASTCHAT_BENCH_CYCLE_MS")
                .ok()
                .and_then(|v| v.parse::<u64>().ok())
                .filter(|&v| v >= 100)
                .unwrap_or(2_500)
        });
        // One state per period. The default (2.5 s) leaves a short idle gap on
        // the real window so Rune's 2 s at-rest trim runs between states, like
        // normal navigation; smaller values stress continuous redraw.
        tx.wake_after(Duration::from_millis(period));
        let tick = (self.app_started.elapsed().as_millis() as u64) / period;
        if LAST.swap(tick, Ordering::Relaxed) == tick {
            return false;
        }
        let palette = Palette::ALL[(tick % 5) as usize];
        let mode = if (tick / 5).is_multiple_of(2) {
            ThemeMode::Light
        } else {
            ThemeMode::Dark
        };
        let locale = Locale::ALL[((tick / 10) % 6) as usize];
        // 60 ticks cover all 5 palettes × 2 modes × 6 locales (150 s at the
        // 2.5 s default); switch screens every 4 ticks and settings sections
        // every 8 so every screen/panel renders under many combinations.
        let screen = Screen::ALL[((tick / 4) % 4) as usize];
        let section = SettingsSection::ALL[((tick / 8) % 15) as usize];
        self.set_theme(palette, mode);
        let _ = self.settings.dispatch(SettingsAction::SetLanguage(locale));
        let _ = self
            .settings
            .dispatch(SettingsAction::SelectSection(section));
        self.select_screen(screen);
        true
    }

    pub fn on_setup(&mut self) {
        self.open_cold_cache();
        for uri in crate::take_queued_deep_links() {
            self.handle_deep_link(&uri);
        }
        if let Ok(uri) = std::env::var("FASTCHAT_LAUNCH_URI") {
            self.handle_deep_link(&uri);
        }
        self.boot_after_setup();
    }

    pub(super) fn boot_after_setup(&mut self) {
        if self.mode != RuntimeMode::Live || self.live_boot_started {
            return;
        }
        self.live_boot_started = true;
        // `AuthAction::Start` restores the persisted session (and pushes its
        // token onto the shared RPC interceptor) without a second keyring read.
        self.auth.dispatch(AuthAction::Start);
    }
}
