use chat_ui::kit::{self, Card, CardPadding, CardVariant, Radius};
use chat_ui::theme::{ChatTokens, scale};
use rune::{Cx, El, ScrollSpec, col, row, text};

use crate::controller::AuthStatus;

use super::common::{caption, heading, style};
use super::flows::{
    forgot_view, login_view, mfa_view, register_view, reset_view, verify_email_view,
};
use super::security::security_view;
use super::types::{AuthHost, AuthScreen};

/// Root auth/security view.
///
/// Signed out: renders the active public flow (login, register, verify email,
/// forgot/reset password, MFA challenge). Signed in: renders the Security
/// panel (password, authenticator/recovery codes, passkeys, step-up, SSO,
/// sessions).
pub fn view<S: AuthHost>(state: &S, cx: &mut Cx<S>) -> El {
    let dark = cx.system_dark();
    let t = state.auth_tokens(dark);
    let compact = cx.window_size().0 < scale::COMPACT_BREAKPOINT;
    let auth = state.auth();
    let st = auth.state();
    let ui = auth.ui();

    if st.status == AuthStatus::Restoring || ui.screen == AuthScreen::Restoring {
        return restoring_view(&t);
    }
    if st.is_authenticated() {
        return security_view::<S>(state, &t, compact);
    }
    let body = match &st.status {
        AuthStatus::MfaPending(challenge) => mfa_view::<S>(
            state,
            &t,
            &challenge.methods,
            challenge.expires_at_ms,
            &challenge.email,
            ui.mfa_method,
        ),
        _ => match ui.screen {
            AuthScreen::Register => register_view::<S>(state, &t),
            AuthScreen::VerifyEmail => verify_email_view::<S>(state, &t),
            AuthScreen::ForgotPassword => forgot_view::<S>(state, &t),
            AuthScreen::ResetPassword => reset_view::<S>(state, &t),
            _ => login_view::<S>(state, &t),
        },
    };

    let s = style(&t);
    let mut card = Card::new()
        .variant(CardVariant::Elevated)
        .padding(CardPadding::None)
        .gap(0.0)
        .child(
            col()
                .key("auth-card")
                .w_full()
                .padding(if compact { 20.0 } else { 28.0 })
                .gap(14.0)
                .child(body),
        )
        .build(&s)
        .w_full()
        .corners(s.corners(Radius::Xl));
    if !compact {
        card = card.max_w(440.0);
    }

    let brand = row()
        .key("auth-brand")
        .items_center()
        .gap(6.0)
        .child(kit::gradient_mark(&s, false))
        .child(
            text("Fast Chat")
                .font(s.display(15.0, 700.0))
                .color(t.text_primary),
        );
    col()
        .key("auth-screen")
        .role("main")
        .w_full()
        .h_full()
        .scroll(ScrollSpec {
            stick_bottom: false,
        })
        .child(
            col()
                .w_full()
                .grow(1.0)
                .items_center()
                .gap(if compact {
                    scale::SPACE_4
                } else {
                    scale::SPACE_5
                })
                .padding(if compact {
                    scale::SPACE_4
                } else {
                    scale::SPACE_6
                })
                .child(brand)
                .child(card),
        )
}

pub(super) fn restoring_view(t: &ChatTokens) -> El {
    let s = style(t);
    let card = Card::new()
        .variant(CardVariant::Elevated)
        .padding(CardPadding::Lg)
        .gap(scale::SPACE_2)
        .child(heading(t, "Restoring your session"))
        .child(caption(t, "Checking your saved sign-in with Chat…"))
        .build(&s)
        .key("auth-restoring")
        .max_w(420.0)
        .corners(s.corners(Radius::Xl));
    col()
        .key("auth-screen")
        .role("main")
        .w_full()
        .h_full()
        .items_center()
        .child(card)
}
