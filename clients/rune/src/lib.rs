//! Fast Chat native client library entry, shared by desktop (`src/main.rs`)
//! and mobile hosts (Android `cdylib` via `rune::android_main!`, iOS
//! `staticlib` via `rune::ios::view_app`).
//!
//! One UI/state/transport codebase: `src/app/` (split by state, boot, pump, hosts, scene, view) composes the feature-domain
//! controllers (`chat-auth`, `chat-messaging`, `chat-search`,
//! `chat-forum-docs`, `chat-projects`, `chat-settings`) over `chat-core` and
//! the `chat-ui` design system. Demo mode seeds deterministic scenes for
//! headless snapshots; Live mode connects to the Go core from
//! `AppConfig::from_env()` (`FASTCHAT_CORE_URL`, `FASTCHAT_CENTRIFUGO_URL`,
//! `FASTCHAT_RUSTFS_URL`).

// The iOS C ABI export needs `#[allow(unsafe_code)]` + `#[unsafe(no_mangle)]`,
// which `forbid(unsafe_code)` rejects; iOS uses `deny` so only that item opts in.
#![cfg_attr(not(target_os = "ios"), forbid(unsafe_code))]
#![cfg_attr(target_os = "ios", deny(unsafe_code))]

pub mod app;

pub use app::{AppState, OverlayMode, RuntimeMode, view};

use chat_ui::shell::Screen;

/// Product typefaces bundled into the binary (OFL licenses in
/// `assets/fonts/`): Notebook default uses Caveat display + Patrick Hand
/// UI/body, other palettes use Bricolage Grotesque display + Geist UI/body,
/// and every theme uses Geist Mono for metadata/keycaps.
pub const FONTS: &[&[u8]] = &[
    include_bytes!("../assets/fonts/BricolageGrotesque.ttf"),
    include_bytes!("../assets/fonts/Geist.ttf"),
    include_bytes!("../assets/fonts/GeistMono.ttf"),
    include_bytes!("../assets/fonts/Caveat.ttf"),
    include_bytes!("../assets/fonts/PatrickHand.ttf"),
];

/// Linux desktop fallback faces bundled with the app so system-font discovery
/// (which maps every Noto family face through fontconfig on first fallback and
/// adds ~15 MiB RSS) stays off. CJK uses a Droid Sans Fallback subset (Apache-2.0)
/// covering all app strings plus JIS X 0208 and GB2312 common glyphs;
/// emoji uses an OFL Noto Color Emoji subset covering the UI reaction and
/// Markdown shortcode sets; symbols are replaced with bundled/ASCII UI glyphs.
#[cfg(target_os = "linux")]
static LINUX_FONTS: [&[u8]; 7] = [
    include_bytes!("../assets/fonts/BricolageGrotesque.ttf"),
    include_bytes!("../assets/fonts/Geist.ttf"),
    include_bytes!("../assets/fonts/GeistMono.ttf"),
    include_bytes!("../assets/fonts/Caveat.ttf"),
    include_bytes!("../assets/fonts/PatrickHand.ttf"),
    include_bytes!("../assets/fonts/NotoColorEmoji.ttf"),
    include_bytes!("../assets/fonts/DroidSansFallbackCommon.ttf"),
];

/// Fonts registered for the app runtime (Linux adds bundled fallback faces).
pub fn app_fonts() -> &'static [&'static [u8]] {
    #[cfg(target_os = "linux")]
    {
        &LINUX_FONTS
    }
    #[cfg(not(target_os = "linux"))]
    {
        FONTS
    }
}

/// Shared responsive Rune app spec (desktop window + mobile hosts).
pub fn app_spec() -> rune::AppSpec<AppState> {
    rune::AppSpec {
        scenes: SCENES,
        min_size: Some((360.0, 480.0)),
        fonts: app_fonts(),
        families: ("Geist", "Geist Mono"),
        setup: Some(|state, waker| state.set_waker(waker)),
        poll: Some(|state, _dt, tx| state.poll(tx)),
        on_key: Some(app::on_key),
        ..rune::AppSpec::new("Fast Chat", (1280.0, 800.0), AppState::init, view)
    }
}

/// Linux memory: keep complex-script word boundaries on Rune's rule-based UAX #29
/// segmenter instead of `dlopen`ing system ICU. Rune's Unix installer would load
/// `libicuuc` + `libicudata` (~10 MiB resident) the moment Japanese/Thai text is
/// first laid out or selected; the rule path avoids that mapping entirely.
/// Registering first also makes Rune's later `OnceLock` install a no-op.
#[cfg(target_os = "linux")]
pub fn use_rule_word_segmentation() {
    let _ = rune_text_types::segmenter::register_words_hook(rule_word_ends);
}

#[cfg(target_os = "linux")]
fn rule_word_ends(text: &str) -> Vec<usize> {
    rune_text_types::segmenter::split_word_bound_indices(text)
        .map(|(start, slice)| start + slice.len())
        .filter(|&end| end > 0)
        .collect()
}

/// Rune app value consumed by desktop `App::run`, Android `start` and iOS
/// `rune::ios::view_app`. Deep links route through Rune's incoming-URL hook
/// (single-instance forwarding on desktop, intents on Android, URL open on
/// iOS/Windows/Linux).
pub fn app() -> rune::App<AppState> {
    #[cfg(target_os = "linux")]
    use_rule_word_segmentation();
    // Linux desktop: every palette (light/dark, all 5 themes) is app-owned;
    // skip Rune's desktop preference workers so libgio/GSettings/fontconfig
    // stay unmapped (~4 MiB RSS). Mobile keeps platform defaults.
    #[cfg(target_os = "linux")]
    rune::leave_preferences_to_app();
    let app = rune::App::new(app_spec());
    // Linux desktop: stay on the CPU painter (no Vulkan/Mesa mapping or GPU
    // buffers) and resolve emoji from the bundled OFL face instead of lazy
    // system-font discovery. Mobile keeps the platform default.
    #[cfg(target_os = "linux")]
    let app = app
        .emoji_family("Noto Color Emoji")
        .cpu_first(rune::CpuFirst::Only);
    let handle = app.handle();
    app.on_ready(move |_| {
        // First frame is on screen: restore the session and start auth/network
        // work now instead of blocking launch.
        handle.update(|state, tx| {
            state.on_setup();
            tx.instant();
        });
    })
    .on_open_url(handle_open_url)
}

/// Desktop / Android native entrypoint shared by `src/main.rs` and
/// `rune::android_main!`.
pub fn start() {
    app().run();
}

/// Incoming `fastchat://` link handler for `App::on_open_url`.
pub fn handle_open_url(state: &mut AppState, url: &str, tx: &mut rune::Tx) {
    state.handle_deep_link(url);
    tx.instant();
}

/// One shared launch-time deep-link queue: `queue_deep_link` (platform
/// lifecycle / argv) and `take_queued_deep_links` (`AppState::on_setup`) must
/// observe the same storage.
static PENDING_DEEP_LINKS: std::sync::OnceLock<std::sync::Mutex<Vec<String>>> =
    std::sync::OnceLock::new();

fn pending_deep_links() -> &'static std::sync::Mutex<Vec<String>> {
    PENDING_DEEP_LINKS.get_or_init(|| std::sync::Mutex::new(Vec::new()))
}

/// Queue a launch-time deep link (from platform argv/lifecycle) for the app
/// state's setup hook. Safe to call before `app().run()`.
pub fn queue_deep_link(uri: impl Into<String>) {
    let mut queue = pending_deep_links()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    queue.push(uri.into());
}

/// Drain launch-time deep links queued before the app booted. Consumed once:
/// later calls return an empty list until another link is queued.
pub(crate) fn take_queued_deep_links() -> Vec<String> {
    let mut queue = pending_deep_links()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    std::mem::take(&mut *queue)
}

/// Named snapshot scenes (`--scene <name>`). Each starts from demo data so
/// headless runs are deterministic without a live core.
pub const SCENES: &[(&str, fn(&mut AppState))] = &[
    ("notebook-light", scene_notebook_light),
    ("notebook-dark", scene_notebook_dark),
    ("mobile-notebook", scene_mobile_notebook),
    ("desktop-dark", scene_desktop_dark),
    ("desktop-light", scene_desktop_light),
    ("compact-rooms", scene_compact_rooms),
    ("mobile-chat", scene_mobile_chat),
    ("settings", scene_settings),
    ("mobile-settings", scene_mobile_settings),
    ("projects", scene_projects),
    ("projects-home", scene_projects_home),
    ("mobile-projects", scene_mobile_projects),
    ("forum", scene_forum),
    ("mobile-forum", scene_mobile_forum),
    ("docs", scene_docs),
    ("mobile-docs", scene_mobile_docs),
    ("search", scene_search),
    ("mobile-search", scene_mobile_search),
    ("auth", scene_auth),
    ("mobile-auth", scene_mobile_auth),
];

fn reset_demo(state: &mut AppState) {
    *state = AppState::demo();
}

fn scene_notebook_light(state: &mut AppState) {
    reset_demo(state);
    state.set_theme(chat_ui::Palette::Notebook, chat_ui::ThemeMode::Light);
    state.select_screen(Screen::Chats);
    state.select_room("r-general");
    state.mobile_chat_open = false;
}

fn scene_notebook_dark(state: &mut AppState) {
    reset_demo(state);
    state.set_theme(chat_ui::Palette::Notebook, chat_ui::ThemeMode::Dark);
    state.select_screen(Screen::Chats);
    state.select_room("r-general");
    state.mobile_chat_open = false;
}

fn scene_mobile_notebook(state: &mut AppState) {
    reset_demo(state);
    state.set_theme(chat_ui::Palette::Notebook, chat_ui::ThemeMode::Light);
    state.select_screen(Screen::Chats);
    state.select_room("r-general");
}

fn scene_desktop_dark(state: &mut AppState) {
    reset_demo(state);
    state.set_theme(chat_ui::Palette::Discord, chat_ui::ThemeMode::Dark);
    state.select_screen(Screen::Chats);
    state.select_room("r-general");
    state.mobile_chat_open = false;
}

fn scene_desktop_light(state: &mut AppState) {
    reset_demo(state);
    state.set_theme(chat_ui::Palette::Slack, chat_ui::ThemeMode::Light);
    state.select_screen(Screen::Chats);
    state.select_room("r-general");
    state.mobile_chat_open = false;
}

fn scene_compact_rooms(state: &mut AppState) {
    reset_demo(state);
    state.set_theme(chat_ui::Palette::Notebook, chat_ui::ThemeMode::Light);
    state.select_screen(Screen::Chats);
    state.selected_room_id = None;
    state.messaging.selected_room_id = None;
    state.mobile_chat_open = false;
}

fn scene_mobile_chat(state: &mut AppState) {
    reset_demo(state);
    state.set_theme(chat_ui::Palette::Notebook, chat_ui::ThemeMode::Light);
    state.select_screen(Screen::Chats);
    state.select_room("r-general");
}

fn scene_settings(state: &mut AppState) {
    reset_demo(state);
    state.set_theme(chat_ui::Palette::Notebook, chat_ui::ThemeMode::Light);
    state.select_screen(Screen::Settings);
}

fn scene_mobile_settings(state: &mut AppState) {
    scene_settings(state);
}

fn scene_projects(state: &mut AppState) {
    reset_demo(state);
    state.set_theme(chat_ui::Palette::Notebook, chat_ui::ThemeMode::Light);
    state.select_screen(Screen::Projects);
    state
        .projects
        .apply_action(chat_projects::ProjectsAction::OpenProject(
            "proj-native".into(),
        ));
}

fn scene_projects_home(state: &mut AppState) {
    reset_demo(state);
    state.set_theme(chat_ui::Palette::Notebook, chat_ui::ThemeMode::Light);
    state.select_screen(Screen::Projects);
}

fn scene_mobile_projects(state: &mut AppState) {
    scene_projects_home(state);
}

fn scene_forum(state: &mut AppState) {
    reset_demo(state);
    state.set_theme(chat_ui::Palette::Notebook, chat_ui::ThemeMode::Light);
    state.select_screen(Screen::Documents);
    state.forum_docs.tab = chat_forum_docs::ForumDocsTab::Forum;
    // Select the demo post to show its comment thread.
    if let Some(post) = state.forum_docs.forum.posts.first() {
        state.forum_docs.forum.selected_post_id = Some(post.id.clone());
    }
}

fn scene_mobile_forum(state: &mut AppState) {
    scene_forum(state);
}

fn scene_docs(state: &mut AppState) {
    reset_demo(state);
    state.set_theme(chat_ui::Palette::Notebook, chat_ui::ThemeMode::Light);
    state.select_screen(Screen::Documents);
    state.forum_docs.tab = chat_forum_docs::ForumDocsTab::Documents;
}

fn scene_mobile_docs(state: &mut AppState) {
    scene_docs(state);
}

fn scene_search(state: &mut AppState) {
    reset_demo(state);
    state.set_theme(chat_ui::Palette::Notebook, chat_ui::ThemeMode::Light);
    state.search.dispatch(chat_search::SearchAction::Open);
    state
        .search
        .dispatch(chat_search::SearchAction::SetQuery("tokens".into()));
}

fn scene_mobile_search(state: &mut AppState) {
    scene_search(state);
}

fn scene_auth(state: &mut AppState) {
    reset_demo(state);
    state.set_theme(chat_ui::Palette::Notebook, chat_ui::ThemeMode::Light);
    state.overlay = app::OverlayMode::Auth;
    state.auth.ui_mut().screen = chat_auth::AuthScreen::Login;
}

fn scene_mobile_auth(state: &mut AppState) {
    scene_auth(state);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scenes_cover_shell_destinations() {
        let mut state = AppState::demo();
        scene_desktop_dark(&mut state);
        assert_eq!(state.palette(), chat_ui::Palette::Discord);
        assert_eq!(state.theme_mode(), chat_ui::ThemeMode::Dark);
        scene_mobile_chat(&mut state);
        assert!(state.mobile_chat_open);
        assert_eq!(state.selected_room_id.as_deref(), Some("r-general"));
        assert_eq!(state.palette(), chat_ui::Palette::Notebook);
        assert_eq!(state.theme_mode(), chat_ui::ThemeMode::Light);
        scene_settings(&mut state);
        assert_eq!(state.screen, Screen::Settings);
        assert_eq!(state.palette(), chat_ui::Palette::Notebook);
    }
}

// ---------- Android host (cdylib via JNI_OnLoad) ----------
rune::android_main!(start);

// ---------- iOS host (staticlib) ----------
/// C entrypoint for SwiftUI/UIKit hosts: returns a +1 retained `RuneView *`.
#[cfg(target_os = "ios")]
#[allow(unsafe_code)]
#[unsafe(no_mangle)]
pub extern "C" fn fastchat_rune_create_view() -> *mut std::ffi::c_void {
    rune::ios::view_app(app())
}

#[cfg(test)]
mod deep_link_tests {
    use super::*;
    use chat_platform::LifecycleService;

    // Queue is process-global; serialize the tests that push/drain it.
    static QUEUE_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

    // One test covers the shared static to keep queue/consume assertions
    // deterministic under the parallel unit-test runner.
    #[test]
    fn queued_deep_links_are_shared_drained_once_and_reach_setup() {
        let guard = QUEUE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let _ = take_queued_deep_links();
        queue_deep_link("fastchat://auth/callback?code=before-ready");
        let mut state = AppState::demo();
        state.on_setup();
        assert_eq!(
            state.last_live_event.as_deref(),
            Some("deep link: fastchat://auth/callback?code=before-ready")
        );
        assert!(
            take_queued_deep_links().is_empty(),
            "setup must drain the queue exactly once"
        );

        // Runtime links go straight through `handle_deep_link`; a later
        // launch-time queue is drained only on the next setup (consume once).
        state.handle_deep_link("fastchat://auth/callback?code=after-ready");
        assert_eq!(
            state.last_live_event.as_deref(),
            Some("deep link: fastchat://auth/callback?code=after-ready")
        );
        queue_deep_link("fastchat://auth/callback?code=queued-later");
        assert_eq!(take_queued_deep_links().len(), 1);
        assert!(take_queued_deep_links().is_empty());
        drop(guard);
    }

    #[test]
    fn desktop_launch_uri_flows_through_queue_into_setup() {
        let guard = QUEUE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let _ = take_queued_deep_links();
        let lifecycle = chat_platform::DesktopLifecycle::with_initial_uri(Some(
            "fastchat://auth/callback?code=lifecycle".into(),
        ));
        let uri = lifecycle
            .take_pending_uri()
            .expect("initial URI exposed by lifecycle adapter");
        queue_deep_link(uri);
        let mut state = AppState::demo();
        state.on_setup();
        assert_eq!(
            state.last_live_event.as_deref(),
            Some("deep link: fastchat://auth/callback?code=lifecycle")
        );
        assert!(take_queued_deep_links().is_empty());
        drop(guard);
    }
}
