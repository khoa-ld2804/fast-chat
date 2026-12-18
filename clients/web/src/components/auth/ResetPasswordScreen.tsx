import {
  $,
  component$,
  isBrowser,
  useSignal,
  useVisibleTask$,
} from "@qwik.dev/core";
import { Link } from "@qwik.dev/router";
import { Icon } from "~/components/Icon";
import { errorCopy, reasonCopy } from "~/core/auth/labels";
import type { AuthError, PreviewMail } from "~/core/auth/types";
import { looksLikeToken } from "~/core/auth/flows";
import { validateEmail, validatePassword } from "~/core/auth/validation";
import { authActions, useRouteHash } from "~/data/auth/qwik";
import { PasswordStrengthMeter } from "./PasswordStrengthMeter";
import {
  AuthAlert,
  AuthCard,
  AuthField,
  AuthLinkButton,
  AuthLoading,
  AuthResultPanel,
  AuthShell,
  AuthSubmit,
  PasswordField,
  authLinkClass,
} from "./shared";

type Phase = "reading" | "request" | "confirm" | "invalid" | "done";

function hashParams(hash: string): { token: string; email: string } {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  return {
    token: (params.get("token") ?? "").trim(),
    email: (params.get("email") ?? "").trim(),
  };
}

/** Connected `/reset-password` screen: request link without a token, set new password with one. */
export const ResetPasswordScreen = component$(() => {
  const phase = useSignal<Phase>("reading");
  const token = useSignal("");
  const emailHint = useSignal("");

  // Request form state.
  const email = useSignal("");
  const emailError = useSignal<string | undefined>(undefined);
  const requestError = useSignal<AuthError | null>(null);
  const requestBusy = useSignal(false);
  const sent = useSignal(false);
  const mailLink = useSignal<string | null>(null);

  // Confirm form state.
  const password = useSignal("");
  const confirm = useSignal("");
  const passwordError = useSignal<string | undefined>(undefined);
  const confirmError = useSignal<string | undefined>(undefined);
  const confirmErrorAlert = useSignal<string | undefined>(undefined);
  const confirmBusy = useSignal(false);

  const routeHash = useRouteHash();
  const lastHash = useSignal<string | null>(null);

  // React to initial load and client-side hash changes (e.g. opening a preview
  // reset link from the request step reuses this route with a new fragment).
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    if (!isBrowser) return;
    const raw = track(() => routeHash.value);
    if (raw === null || lastHash.value === raw) return;
    lastHash.value = raw;
    const parsed = hashParams(raw);
    if (!parsed.token) {
      if (
        phase.value === "reading" ||
        phase.value === "invalid" ||
        phase.value === "confirm"
      ) {
        phase.value = "request";
        sent.value = false;
        mailLink.value = null;
        token.value = "";
        emailHint.value = "";
      }
      return;
    }
    const validResetToken =
      looksLikeToken(parsed.token, "ctp1_") ||
      // Older backend builds emitted reset links with the ctr1_ prefix.
      looksLikeToken(parsed.token, "ctr1_");
    if (!validResetToken) {
      phase.value = "invalid";
      return;
    }
    token.value = parsed.token;
    emailHint.value =
      parsed.email && validateEmail(parsed.email).ok
        ? parsed.email.toLowerCase()
        : "";
    password.value = "";
    confirm.value = "";
    passwordError.value = undefined;
    confirmError.value = undefined;
    confirmErrorAlert.value = undefined;
    phase.value = "confirm";
  });

  const submitRequest = $(async () => {
    if (requestBusy.value) return;
    requestError.value = null;
    emailError.value = undefined;
    mailLink.value = null;
    const check = validateEmail(email.value);
    if (!check.ok) {
      emailError.value = reasonCopy("invalid_email").detail;
      return;
    }
    requestBusy.value = true;
    const since = Date.now();
    await Promise.resolve();
    const result = await authActions().requestPasswordReset(email.value);
    requestBusy.value = false;
    if (!result.ok) {
      requestError.value = result.error;
      return;
    }
    const mails = authActions().backend.previewOutbox(check.value);
    const mail: PreviewMail | undefined = mails.find(
      (entry) => entry.kind === "reset_password" && entry.createdAt >= since,
    );
    mailLink.value = mail?.link ?? null;
    sent.value = true;
  });

  const submitConfirm = $(async () => {
    if (confirmBusy.value) return;
    confirmErrorAlert.value = undefined;
    passwordError.value = undefined;
    confirmError.value = undefined;
    const passwordCheck = validatePassword(password.value);
    if (!passwordCheck.ok) {
      passwordError.value = reasonCopy("invalid_password").detail;
      return;
    }
    if (password.value !== confirm.value) {
      confirmError.value =
        "Enter the same password again so we’re sure it’s right.";
      return;
    }
    confirmBusy.value = true;
    await Promise.resolve();
    const result = await authActions().resetPassword(token.value, password.value);
    confirmBusy.value = false;
    if (result.ok) {
      password.value = "";
      confirm.value = "";
      phase.value = "done";
      return;
    }
    if (result.error.reason === "invalid_token") {
      phase.value = "invalid";
      return;
    }
    confirmErrorAlert.value = errorCopy(result.error).title;
  });

  if (phase.value === "reading") {
    return <AuthLoading label="Checking your reset link…" />;
  }

  if (phase.value === "done") {
    return (
      <AuthShell>
        <AuthCard eyebrow="Password reset" title="Password updated">
          <AuthResultPanel
            tone="success"
            icon="check"
            title="You’re all set"
            description={
              <>
                Sign in with your new password. Every active session was signed
                out for safety; authenticator codes and recovery codes were left
                untouched.
              </>
            }
            actions={
              <AuthLinkButton
                href="/login/?reset=1"
                variant="primary"
                class="w-full"
              >
                Continue to sign in
              </AuthLinkButton>
            }
          />
        </AuthCard>
      </AuthShell>
    );
  }

  if (phase.value === "invalid") {
    return (
      <AuthShell>
        <AuthCard eyebrow="Password reset" title="This link is no longer valid">
          <AuthAlert tone="error" title={reasonCopy("invalid_token").title}>
            <p class="m-0">
              Reset links work once and expire after 30 minutes. Request a fresh
              one — your password hasn’t changed yet.
            </p>
          </AuthAlert>
          <div class="flex flex-col gap-2">
            <AuthLinkButton
              href="/reset-password/"
              variant="primary"
              class="w-full"
            >
              Request a new link
            </AuthLinkButton>
            <AuthLinkButton href="/login/" variant="secondary" class="w-full">
              Back to sign in
            </AuthLinkButton>
          </div>
        </AuthCard>
      </AuthShell>
    );
  }

  if (phase.value === "confirm" || token.value) {
    return (
      <AuthShell>
        <AuthCard
          eyebrow="Password reset"
          title="Choose a new password"
          description="Pick something long and memorable. Changing it signs out every other device."
        >
          {emailHint.value ? (
            <div class="flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
              <Icon
                name="at-sign"
                size={13}
                class="shrink-0 text-[var(--text-tertiary)]"
              />
              <span class="truncate">{emailHint.value}</span>
            </div>
          ) : null}
          {confirmErrorAlert.value ? (
            <AuthAlert tone="error" title={confirmErrorAlert.value}>
              <p class="m-0">
                Try again in a moment. Your link is still valid until it’s used
                or expires.
              </p>
            </AuthAlert>
          ) : null}
          <form
            class="flex flex-col gap-3.5"
            preventdefault:submit
            noValidate
            onSubmit$={() => submitConfirm()}
          >
            <div class="flex flex-col gap-2">
              <PasswordField
                name="new_password"
                label="New password"
                value={password.value}
                onValue$={(next) => {
                  password.value = next;
                  passwordError.value = undefined;
                  if (confirmError.value) confirmError.value = undefined;
                }}
                placeholder="At least 12 characters"
                autoComplete="new-password"
                leading="lock"
                disabled={confirmBusy.value}
                error={passwordError.value}
                required
              />
              <PasswordStrengthMeter password={password.value} />
            </div>
            <AuthField
              name="confirm_password"
              label="Confirm password"
              type="password"
              value={confirm.value}
              onValue$={(next) => {
                confirm.value = next;
                confirmError.value = undefined;
              }}
              placeholder="Type it once more"
              autoComplete="new-password"
              leading="lock"
              disabled={confirmBusy.value}
              error={confirmError.value}
              required
            />
            <p class="m-0 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
              No symbol or number rules here — just 12–128 characters. A short
              phrase works well.
            </p>
            <AuthSubmit
              loading={confirmBusy.value}
              disabled={confirmBusy.value}
            >
              Update password
            </AuthSubmit>
          </form>
          <div class="border-t border-[var(--border-subtle)] pt-4 text-[12.5px]">
            <Link href="/login/" class={authLinkClass}>
              ← Back to sign in
            </Link>
          </div>
        </AuthCard>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <AuthCard
        eyebrow="Password reset"
        title="Forgot your password?"
        description="Enter your email and we’ll send a single-use link. For everyone’s privacy the response is always the same."
      >
        {sent.value ? (
          <AuthResultPanel
            tone="info"
            icon="at-sign"
            title="Check your inbox"
            description={
              <>
                If{" "}
                <span class="font-medium text-[var(--text-primary)]">
                  {email.value.trim().toLowerCase()}
                </span>{" "}
                has an account with a password, a reset link is on its way. It
                works once and expires in 30 minutes.
              </>
            }
          >
            <div class="flex w-full flex-col gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-3">
              <span class="font-mono text-[10.5px] font-semibold tracking-[0.08em] text-[var(--text-tertiary)] uppercase">
                Preview mailbox
              </span>
              {mailLink.value ? (
                <>
                  <p class="m-0 text-[12px] leading-relaxed text-[var(--text-secondary)]">
                    Latest message: “Reset your Fast Chat password”. Nothing
                    left your browser.
                  </p>
                  <AuthLinkButton
                    href={mailLink.value}
                    variant="primary"
                    class="w-full"
                    reload
                  >
                    Open reset link
                  </AuthLinkButton>
                </>
              ) : (
                <p class="m-0 text-[12px] leading-relaxed text-[var(--text-secondary)]">
                  No reset email was created for this address. Accounts created
                  with single sign-on only can’t reset a password here — sign in
                  with your provider instead.
                </p>
              )}
            </div>
          </AuthResultPanel>
        ) : (
          <form
            class="flex flex-col gap-3.5"
            preventdefault:submit
            noValidate
            onSubmit$={() => submitRequest()}
          >
            {requestError.value ? (
              <AuthAlert
                tone="error"
                title={errorCopy(requestError.value).title}
              >
                <p class="m-0">{errorCopy(requestError.value).detail}</p>
              </AuthAlert>
            ) : null}
            <AuthField
              name="email"
              label="Email"
              type="email"
              value={email.value}
              onValue$={(next) => {
                email.value = next;
                emailError.value = undefined;
                requestError.value = null;
              }}
              placeholder="you@example.com"
              autoComplete="email"
              inputMode="email"
              autoCapitalize="none"
              spellCheck={false}
              leading="at-sign"
              disabled={requestBusy.value}
              error={emailError.value}
              required
            />
            <AuthSubmit
              loading={requestBusy.value}
              disabled={requestBusy.value}
            >
              Send reset link
            </AuthSubmit>
          </form>
        )}

        <div class="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4 text-[12.5px]">
          {sent.value ? (
            <button
              type="button"
              class={authLinkClass}
              onClick$={() => {
                sent.value = false;
                mailLink.value = null;
                emailError.value = undefined;
                requestError.value = null;
              }}
            >
              Use a different email
            </button>
          ) : (
            <Link href="/login/" class={authLinkClass}>
              ← Back to sign in
            </Link>
          )}
          <Link href="/register/" class={authLinkClass}>
            Create an account
          </Link>
        </div>
      </AuthCard>
    </AuthShell>
  );
});
