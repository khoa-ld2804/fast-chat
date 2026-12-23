use chat_ui::kit::{
    self, AvatarSize, Button as KitButton, ButtonSize, ButtonVariant, Field, Style, Tone,
};
use chat_ui::theme::{ChatTokens, scale};
use rune::{El, TextEdit, Tx, col, el, row, text, text_input};

use crate::controller::AuthAction;
use crate::validation::{AuthField, password_strength};

use super::types::AuthHost;

pub(super) fn style(t: &ChatTokens) -> Style {
    Style::new(*t)
}

/// Flow heading: display 27 px bold (web AuthCard title).
pub(super) fn auth_title(t: &ChatTokens, title: impl Into<String>) -> El {
    let s = style(t);
    text(title.into())
        .font(s.display(27.0, 700.0))
        .color(s.text_primary)
        .wrap()
}

/// Settings/security section heading (display 21 px).
pub(super) fn heading(t: &ChatTokens, title: impl Into<String>) -> El {
    let s = style(t);
    text(title.into())
        .font(s.display(21.0, 700.0))
        .color(s.text_primary)
        .wrap()
}

/// Muted supporting copy.
pub(super) fn caption(t: &ChatTokens, value: impl Into<String>) -> El {
    let s = style(t);
    text(value.into())
        .font(s.ui(13.0, 400.0))
        .color(s.text_secondary)
        .wrap()
}

/// Kit button adapter preserving the existing call-site shape.
pub(super) fn button(t: &ChatTokens, label: impl Into<String>, variant: ButtonVariant) -> El {
    KitButton::new(label)
        .variant(variant)
        .size(ButtonSize::Sm)
        .build(&style(t))
}

pub(super) fn danger_button(t: &ChatTokens, label: impl Into<String>) -> El {
    button(t, label, ButtonVariant::Danger)
}

pub(super) fn badge(t: &ChatTokens, label: impl Into<String>, accent: bool) -> El {
    kit::badge(
        &style(t),
        label,
        if accent { Tone::Accent } else { Tone::Neutral },
    )
}

pub(super) fn divider(t: &ChatTokens) -> El {
    kit::divider(&style(t))
}

pub(super) fn avatar(t: &ChatTokens, initials: impl Into<String>, _size: f32) -> El {
    kit::avatar(&style(t), initials, AvatarSize::Lg, None, false)
}

/* ------------------------------- banners ------------------------------- */

pub(super) fn alerts<S: AuthHost>(state: &S, t: &ChatTokens) -> El {
    let auth = state.auth();
    let ui = auth.ui();
    let s = style(t);
    let mut stack = col().key("auth-alerts").w_full().gap(scale::SPACE_2);
    if let Some(error) = &ui.error {
        let mut lines = vec![error.reason.detail().to_owned()];
        if error.reason == crate::error::AuthErrorReason::RateLimited {
            if let Some(ms) = error.retry_after_ms {
                lines.push(format!("Try again in {}.", crate::error::format_wait(ms)));
            }
        }
        if let Some(left) = error.attempts_remaining {
            lines.push(format!("{left} tries left."));
        }
        if let Some(action) = &error.action {
            let hint = match action.as_str() {
                "verify_email" => "Verify your email, then try again.",
                "enroll_mfa" => "Set up two-factor authentication to continue.",
                "reauth" => "Confirm it’s you again to continue.",
                "resubscribe" => "Reconnect to continue.",
                _ => "Follow the next step, then try again.",
            };
            lines.push(hint.to_owned());
        }
        if let Some(field) = &error.field {
            lines.push(format!("Check the {} field.", field.replace('_', " ")));
        }
        let banner = kit::callout(
            &s,
            Tone::Danger,
            Some(error.reason.title()),
            lines.join("\n"),
        );
        stack = stack.child(banner.key("auth-error").role("alert"));
    }
    if let Some(notice) = &ui.notice {
        let banner = kit::callout(&s, Tone::Accent, None, notice.clone());
        stack = stack.child(banner.key("auth-notice").role("status"));
    }
    if ui.pending {
        stack = stack.child(
            row()
                .key("auth-pending")
                .items_center()
                .gap(scale::SPACE_2)
                .child(kit::spinner(&s, 14.0, s.accent_text))
                .child(text("Working…").font(s.label()).color(s.accent_text)),
        );
    }
    stack
}

/* -------------------------------- fields ------------------------------- */

#[allow(clippy::too_many_arguments)]
pub(super) fn field_el<S: AuthHost>(
    t: &ChatTokens,
    edit: &TextEdit,
    label: &str,
    field: AuthField,
    placeholder: &str,
    submit: AuthAction,
) -> El {
    let s = style(t);
    let input = text_input(edit, s.body())
        .key(format!("auth-field-{}", field.as_str()))
        .label(label)
        .placeholder(placeholder, s.text_tertiary)
        .color(s.text_primary)
        .w_full()
        .fill(s.surface_inset)
        .on_edit(move |s: &mut S| s.auth_mut().ui_mut().edit_mut(field))
        .on_submit(move |s: &mut S, _tx: &mut Tx| {
            s.auth_mut().dispatch(submit.clone());
        });
    let built = Field::new(input).label(label.to_owned()).build(&s);
    built.key(format!("auth-field-wrap-{}", field.as_str()))
}

pub(super) fn strength_meter(t: &ChatTokens, password: &str) -> El {
    let s = style(t);
    let strength = password_strength(password);
    let mut bars = row().w_full().h(4.0).gap(4.0);
    for i in 0..4 {
        let bar = el()
            .grow(1.0)
            .h(4.0)
            .radius(2.0)
            .fill(if i < strength.score {
                if strength.score <= 1 {
                    s.danger
                } else if strength.score == 2 {
                    s.warning
                } else {
                    s.success
                }
            } else {
                s.surface_3
            });
        bars = bars.child(bar);
    }
    col()
        .key("auth-password-strength")
        .w_full()
        .gap(4.0)
        .child(bars)
        .child(
            text(format!("{} — {}", strength.label, strength.hint))
                .font(s.label())
                .color(s.text_secondary)
                .wrap(),
        )
}
