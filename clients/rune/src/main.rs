//! Fast Chat native client (Rune), one Rust codebase for desktop + mobile.
//!
//! Desktop entry point:
//! - `cargo run -p chat-rune` opens the desktop window using the configured
//!   Rune backend (defaults to Notebook light; `FASTCHAT_DEMO=1` seeds offline
//!   demo data).
//! - Headless smoke (Rune agent flags):
//!   `cargo run -p chat-rune -- --snap out.png --scene notebook-light`
//!   `cargo run -p chat-rune -- --snap mobile.png --scene mobile-notebook --size 390x844`
//!   `cargo run -p chat-rune -- --list-scenes`
//! - Deep links (`fastchat://auth/callback?...`, OIDC callbacks) route through
//!   Rune's `App::on_open_url` (single-instance forwarding on desktop, intents
//!   on Android, URL open on iOS/Windows/Linux).
//!
//! Mobile hosts share `chat_rune::app()` / `chat_rune::start()` (see
//! `src/lib.rs`).

#![forbid(unsafe_code)]
#![cfg_attr(windows, windows_subsystem = "windows")]

use chat_platform::LifecycleService;

#[cfg(feature = "alloc-trace")]
mod alloc_probe;
#[cfg(feature = "alloc-trace")]
#[global_allocator]
static ALLOC: chat_alloc_probe::Counting = chat_alloc_probe::Counting;

const HEADLESS_FLAGS: &[&str] = &[
    "--snap",
    "--snap-on-patch",
    "--tree",
    "--list-scenes",
    "--list-windows",
    "--script",
    "--trace",
    "--strip",
    "--video",
    "--html",
    "--hot-control",
    // Headless wall-clock run (`--realtime` runs on_ready after frame 1); used
    // by `scripts/boot-bench.sh` and never opens a window.
    "--realtime",
    "--window-script",
    "--window",
    "--inspect-socket",
    "--duration",
    "--frames",
];

fn is_headless_invocation(args: impl IntoIterator<Item = String>) -> bool {
    args.into_iter().any(|arg| {
        HEADLESS_FLAGS
            .iter()
            .any(|flag| arg == *flag || arg.starts_with(&format!("{flag}=")))
    })
}

fn main() {
    // `win-setup` double-click (attached `RNWINSETUP_V1` overlay) and
    // `--install-windows`/`--uninstall` must be handled before any GUI or
    // single-instance logic; normal launches return immediately.
    #[cfg(target_os = "windows")]
    rune_update::win_install::run_if_asked_with_product(
        || {
            Some(
                rune_update::win_install::ProductSpec::new(
                    "Fast Chat",
                    "dev.fastchat.rune",
                    "chat-rune.exe",
                    env!("CARGO_PKG_VERSION"),
                )
                .with_folder("Fast Chat")
                .with_scheme("fastchat")
                .with_app_artifact("fast-chat", "windows")
                .with_channels("stable", "stable")
                .with_publisher("Fast Chat"),
            )
        },
        || None,
    );

    let headless = is_headless_invocation(std::env::args().skip(1));

    // Linux runtime memory: rule-based word boundaries (no system ICU dlopen)
    // and never scan/map system font families. App text uses the embedded faces
    // plus the bundled emoji/CJK fallback faces.
    #[cfg(target_os = "linux")]
    {
        chat_rune::use_rule_word_segmentation();
        rune::text::set_system_fonts(false);
    }

    // Rune's built-in single-instance lock forwards later `fastchat://`
    // launches to the primary instance's `on_open_url` handler. Headless
    // CLI tooling (`--snap`, `--list-scenes`, tests/agents) must run alongside
    // a live window, so it skips the lock.
    rune::url_schemes(["fastchat"]);
    if !headless {
        if !rune::single_instance("dev.fastchat.rune") {
            return;
        }
    }

    // Launch-time URI/deep-link from the platform lifecycle adapter (argv,
    // `FASTCHAT_LAUNCH_URI`, desktop files). Forward into the auth controller
    // once the app state boots; skipped in headless tooling.
    if !headless {
        let lifecycle = chat_platform::DesktopLifecycle::from_env();
        if let Some(uri) = lifecycle.take_pending_uri() {
            chat_rune::queue_deep_link(uri);
        }
    }

    #[cfg(feature = "alloc-trace")]
    let app = alloc_probe::instrument(chat_rune::app());
    #[cfg(not(feature = "alloc-trace"))]
    let app = chat_rune::app();
    app.run();
    #[cfg(feature = "alloc-trace")]
    alloc_probe::report_exit();
}
