import {
  $,
  component$,
  useComputed$,
  useSignal,
  useTask$,
  type QRL,
} from "@qwik.dev/core";
import { Link, useLocation } from "@qwik.dev/router";
import { Icon } from "~/components/Icon";
import { Button } from "~/components/ui/Button";
import { cx } from "~/components/ui/cx";
import {
  AUTH_METHOD_LABELS,
  errorCopy,
  formatCountdown,
  reasonCopy,
} from "~/core/auth/labels";
import type { AuthError, MfaChallenge } from "~/core/auth/types";
import {
  authActions,
  authOidcProviders,
  useAuth,
  useNow,
} from "~/data/auth/qwik";
import { MfaChallengeForm } from "./MfaChallengeForm";
import { SocialButtons } from "./SocialButtons";
import {
  AuthAlert,
  AuthCard,
  AuthFeedback,
  AuthField,
  AuthLoading,
  AuthShell,
  AuthSubmit,
  PasswordField,
  SignedInCard,
  authLinkClass,
} from "./shared";

const passwordLinkClass = cx("text-[12px] font-medium", authLinkClass);

export interface SignInFormViewProps {
  email: string;
  password: string;
  busy: boolean;
  passkeyBusy: boolean;
  oidcBusyProvider?: string | null;
  disabled?: boolean;
  errorTitle?: string;
  errorDetail?: string;
  notice?: { title: string; message: string };
  fieldError?: string;
  onEmail$: QRL<(value: string) => void>;
  onPassword$: QRL<(value: string) => void>;
  onSubmit$: QRL<() => void>;
  onPasskey$: QRL<() => void>;
  onOidc$: QRL<(providerId: string) => void>;
}

/** Pure email + password + passkey + SSO sign-in form. */
export const SignInFormView = component$<SignInFormViewProps>((props) => (
  <div class="flex flex-col gap-4">
    {props.notice ? (
      <AuthAlert tone="success" title={props.notice.title}>
        <p class="m-0">{props.notice.message}</p>
      </AuthAlert>
    ) : null}
    {props.errorTitle ? (
      <AuthAlert tone="error" title={props.errorTitle}>
        <p class="m-0">{props.errorDetail}</p>
      </AuthAlert>
    ) : null}

    <form
      class="flex flex-col gap-3.5"
      preventdefault:submit
      noValidate
      onSubmit$={() => props.onSubmit$()}
    >
      <AuthField
        name="email"
        label="Email"
        type="email"
        value={props.email}
        onValue$={props.onEmail$}
        placeholder="you@example.com"
        autoComplete="username"
        inputMode="email"
        autoCapitalize="none"
        spellCheck={false}
        leading="at-sign"
        disabled={props.busy || props.passkeyBusy || props.disabled}
        error={props.fieldError}
        required
      />
      <div class="flex flex-col gap-1.5">
        <PasswordField
          name="password"
          label="Password"
          value={props.password}
          onValue$={props.onPassword$}
          placeholder="Your password"
          autoComplete="current-password"
          leading="lock"
          disabled={props.busy || props.passkeyBusy || props.disabled}
          required
        />
        <div class="flex justify-end">
          <Link href="/reset-password/" class={passwordLinkClass}>
            Forgot password?
          </Link>
        </div>
      </div>
      <AuthSubmit
        loading={props.busy}
        disabled={props.disabled || props.busy || props.passkeyBusy}
      >
        Sign in
      </AuthSubmit>
    </form>

    <div class="flex flex-col gap-1.5">
      <Button
        type="button"
        variant="secondary"
        size="lg"
        fullWidth
        loading={props.passkeyBusy}
        disabled={props.disabled || props.busy || props.passkeyBusy}
        onClick$={() => props.onPasskey$()}
      >
        <Icon name="lock" size={16} />
        <span>Sign in with a passkey</span>
      </Button>
      <p class="m-0 px-1 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
        Preview: passkeys simulate your device prompt locally — nothing leaves
        this browser.
      </p>
    </div>

    <SocialButtons
      providers={authOidcProviders()}
      disabled={props.busy || props.passkeyBusy || props.disabled}
      busyProvider={props.oidcBusyProvider ?? null}
      onProvider$={props.onOidc$}
    />
  </div>
));

type AttemptSource = "password" | "passkey" | "oidc";

/** Connected sign-in screen: password login, MFA challenge, passkey and SSO. */
export const LoginScreen = component$(() => {
  const snapshot = useAuth();
  const location = useLocation();
  const now = useNow(1000);

  const query = location.url.searchParams;
  const initialNotice =
    query.get("verified") === "1"
      ? {
          title: "Email verified",
          message: "Your email is confirmed. Sign in to continue.",
        }
      : query.get("reset") === "1"
        ? {
            title: "Password updated",
            message:
              "Sign in with your new password. Your other devices were signed out.",
          }
        : null;

  const email = useSignal("");
  const password = useSignal("");
  const busy = useSignal(false);
  const passkeyBusy = useSignal(false);
  const oidcBusy = useSignal<string | null>(null);
  const error = useSignal<AuthError | null>(null);
  const source = useSignal<AttemptSource | null>(null);
  const fieldError = useSignal<string | undefined>(undefined);
  const notice = useSignal<{ title: string; message: string } | null>(
    initialNotice,
  );
  const challenge = useSignal<MfaChallenge | null>(null);
  const cooldownUntil = useSignal<number | null>(null);
  /** Changes once the countdown ends so the template re-enables controls. */
  const cooling = useSignal(false);

  const cooldownRemaining = useComputed$(() => {
    const until = cooldownUntil.value;
    const current = now.value;
    if (until === null) return 0;
    return Math.max(0, until - (current || Date.now()));
  });

  useTask$(({ track }) => {
    const remaining = track(() => cooldownRemaining.value);
    const active = track(() => cooldownUntil.value !== null);
    if (remaining > 0) {
      cooling.value = true;
      return;
    }
    if (active) {
      cooling.value = false;
      cooldownUntil.value = null;
      if (
        error.value?.reason === "rate_limited" ||
        error.value?.reason === "overloaded"
      ) {
        error.value = null;
      }
    }
  });

  const alert = useComputed$<{ title: string; detail: string } | null>(() => {
    const current = error.value;
    if (!current || current.reason === "invalid_email") return null;
    if (current.reason === "invalid_credentials") {
      if (source.value === "passkey") {
        return {
          title: "No passkey matches this account here",
          detail:
            "Sign in with your email and password, then add a passkey from Security. Preview passkeys live in this browser only.",
        };
      }
      const copy = reasonCopy("invalid_credentials");
      return { title: copy.title, detail: copy.detail };
    }
    if (current.reason === "rate_limited") {
      const copy = reasonCopy("rate_limited");
      return {
        title: copy.title,
        detail: `${copy.detail} Try again in ${formatCountdown(cooldownRemaining.value || current.retryAfterMs || 1000)}.`,
      };
    }
    const copy = errorCopy(current);
    return { title: copy.title, detail: copy.detail };
  });

  const formLocked = useComputed$(
    () =>
      busy.value ||
      passkeyBusy.value ||
      oidcBusy.value !== null ||
      cooling.value,
  );

  const submit = $(async () => {
    if (busy.value || passkeyBusy.value || oidcBusy.value || cooling.value)
      return;
    error.value = null;
    source.value = null;
    fieldError.value = undefined;
    notice.value = null;

    if (email.value.trim().length === 0) {
      fieldError.value = reasonCopy("invalid_email").detail;
      return;
    }
    if (password.value.length === 0) {
      source.value = "password";
      error.value = { reason: "invalid_credentials" };
      return;
    }
    busy.value = true;
    await Promise.resolve();
    const result = await authActions().login(email.value, password.value);
    if (result.ok) {
      password.value = "";
      if (result.value.kind === "mfa") {
        busy.value = false;
        challenge.value = result.value.challenge;
        return;
      }
      window.location.assign("/");
      return;
    }
    busy.value = false;
    source.value = "password";
    error.value = result.error;
    if (result.error.reason === "rate_limited") {
      const wait = result.error.retryAfterMs ?? 1000;
      cooldownUntil.value = Date.now() + wait;
      cooling.value = true;
    }
  });

  const passkeySignIn = $(async () => {
    if (formLocked.value) return;
    error.value = null;
    source.value = null;
    notice.value = null;
    fieldError.value = undefined;
    passkeyBusy.value = true;
    await Promise.resolve();
    const result = await authActions().loginWithPasskey();
    if (result.ok && result.value.kind === "session") {
      window.location.assign("/");
      return;
    }
    passkeyBusy.value = false;
    source.value = "passkey";
    error.value = result.ok ? { reason: "invalid_request" } : result.error;
  });

  const oidcSignIn = $(async (providerId: string) => {
    if (formLocked.value) return;
    error.value = null;
    source.value = "oidc";
    notice.value = null;
    fieldError.value = undefined;
    oidcBusy.value = providerId;
    await Promise.resolve();
    const result = await authActions().beginOidcAuth(providerId, "login");
    if (!result.ok) {
      oidcBusy.value = null;
      error.value = result.error;
      return;
    }
    window.location.assign(result.value.authorizeUrl);
  });

  if (snapshot.value.status === "loading") {
    return <AuthLoading label="Checking your session…" />;
  }

  if (snapshot.value.status === "authenticated" && snapshot.value.user) {
    const user = snapshot.value.user;
    const method = snapshot.value.session?.authMethod ?? "password";
    return (
      <AuthShell>
        <SignedInCard
          displayName={user.displayName || user.handle}
          email={user.email}
          authMethod={AUTH_METHOD_LABELS[method].toLowerCase()}
          onSignOut$={() => authActions().logout()}
        />
      </AuthShell>
    );
  }

  const pending = challenge.value;
  if (pending) {
    return (
      <AuthShell>
        <AuthCard
          eyebrow="Two-step verification"
          title="Confirm it’s you"
          description="Your password checked out. Finish with a code only you can produce."
        >
          <MfaChallengeForm
            challenge={pending}
            onRestart$={() => {
              challenge.value = null;
              error.value = null;
              password.value = "";
            }}
            onVerified$={$(() => {
              window.location.assign("/");
            })}
          />
        </AuthCard>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <AuthCard
        eyebrow="Welcome back"
        title="Sign in to Fast Chat"
        description="Pick up where you left off. One calm sign-in for every device."
      >
        <SignInFormView
          email={email.value}
          password={password.value}
          busy={busy.value}
          passkeyBusy={passkeyBusy.value}
          oidcBusyProvider={oidcBusy.value}
          disabled={formLocked.value}
          errorTitle={alert.value?.title}
          errorDetail={alert.value?.detail}
          fieldError={fieldError.value}
          notice={notice.value ?? undefined}
          onEmail$={(next) => {
            email.value = next;
            fieldError.value = undefined;
          }}
          onPassword$={(next) => {
            password.value = next;
          }}
          onSubmit$={submit}
          onPasskey$={passkeySignIn}
          onOidc$={oidcSignIn}
        />

        {cooling.value ? (
          <AuthFeedback
            tone="muted"
            message={`Sign-in is paused for ${formatCountdown(cooldownRemaining.value)} after several failed attempts.`}
          />
        ) : null}
        <p class="m-0 border-t border-[var(--border-subtle)] pt-3.5 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
          Preview demo account:{" "}
          <span class="font-mono text-[var(--text-secondary)]">alex@example.com</span>{" "}
          /{" "}
          <span class="font-mono text-[var(--text-secondary)]">demo-password</span>
        </p>
      </AuthCard>
    </AuthShell>
  );
});
