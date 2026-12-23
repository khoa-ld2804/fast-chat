//! Root view composition and boot overlay for the integrated app.

use super::*;

/// Root Rune view for the integrated app.
pub fn view(state: &AppState, cx: &mut Cx<AppState>) -> El {
    if !state.first_view_logged.swap(true, Ordering::Relaxed) {
        let us = state.app_started.elapsed().as_micros() as u64;
        state.first_view_ms.store(us, Ordering::Relaxed);
        if state.boot_trace_enabled() {
            eprintln!("fastchat-boot: first_view +{:.1}ms", us as f64 / 1000.0);
        }
    }
    let dark = cx.system_dark();
    let t = state.tokens(dark);
    // The search feature now owns its full overlay/screen (kit OverlayPanel,
    // dim scrim on desktop, full-screen sheet on compact).
    if state.search.is_open() {
        return chat_search::view::view::<AppState>(state, cx);
    }
    let (width, _height) = cx.window_size();
    let compact = width < scale::COMPACT_BREAKPOINT;
    let [top, right, bottom, left] = cx.safe_area();
    let bottom_pad = bottom.max(cx.keyboard_inset());

    // Auth/security surface: live signed-out state or explicit overlay.
    if state.signed_out() || state.overlay == OverlayMode::Auth {
        let mut auth_root = col()
            .key("auth-surface")
            .w_full()
            .h_full()
            .fill(t.surface_0)
            .shape(t.paper_shape())
            .pt(top)
            .pr(right)
            .pb(bottom_pad)
            .pl(left);
        auth_root = t.paper(auth_root);
        if state.mode == RuntimeMode::Demo || state.auth.state().is_authenticated() {
            auth_root = auth_root.child(
                row()
                    .w_full()
                    .px(scale::SPACE_4)
                    .py(scale::SPACE_2)
                    .justify_between()
                    .items_center()
                    .child(
                        row()
                            .gap(scale::SPACE_2)
                            .items_center()
                            .child(workspace_tile(&t, "FC", true, 28.0))
                            .child(text("Fast Chat").font(t.pane_title()).color(t.text_primary))
                            .child(text("Security").font(t.caption()).color(t.text_tertiary)),
                    )
                    .child(
                        button(&t, "Back to chat", ButtonKind::Secondary)
                            .key("auth-close")
                            .on_press(|s: &mut AppState| s.overlay = OverlayMode::None),
                    ),
            );
        }
        auth_root = auth_root.child(
            col()
                .w_full()
                .grow(1.0)
                .min_h(0.0)
                .scroll(ScrollSpec {
                    stick_bottom: false,
                })
                .child(chat_auth::ui::view::<AppState>(state, cx)),
        );
        return auth_root;
    }

    let content = if compact {
        compact_shell(state, &t)
    } else {
        desktop_shell(state, &t)
    };
    let mut root = col()
        .key("app-root")
        .w_full()
        .h_full()
        .fill(t.surface_0)
        .shape(t.paper_shape())
        .pt(top)
        .pr(right)
        .pb(bottom_pad)
        .pl(left)
        .child(content);
    if let Some(banner) = boot_error_banner(state, &t) {
        root = root.child(banner);
    }
    root = t.paper(root);
    root
}

/// One error surface listing failed domains with actionable details and a
/// retry action; absent while boot is healthy (headless snapshots unchanged).
pub(super) fn boot_error_banner(state: &AppState, t: &ChatTokens) -> Option<El> {
    let failures = state.boot_failures();
    let lines: Vec<String> = if failures.is_empty() {
        if state.boot.is_some() {
            state.last_error.iter().cloned().collect()
        } else {
            Vec::new()
        }
    } else {
        failures
            .into_iter()
            .map(|(domain, failure)| format!("{}: {}", domain.label(), failure.actionable()))
            .collect()
    };
    if lines.is_empty() {
        return None;
    }
    let style = chat_ui::kit::Style::from_tokens(t);
    let panel = chat_ui::kit::callout(
        &style,
        chat_ui::kit::Tone::Danger,
        Some("Live data failed to load"),
        lines.join(" • "),
    );
    let retry = button(t, "Retry", ButtonKind::Secondary)
        .key("boot-retry")
        .on_press(|s: &mut AppState| s.retry_boot());
    Some(
        row()
            .key("boot-error-banner")
            .absolute(12.0, 12.0)
            .gap(8.0)
            .items_center()
            .child(el().w(560.0).max_w(560.0).child(panel))
            .child(retry),
    )
}

mod shell;
mod sidebar;

pub use shell::*;
pub(super) use sidebar::*;
