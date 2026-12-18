import { $, component$, useSignal, type QRL } from "@qwik.dev/core";
import { Link } from "@qwik.dev/router";
import { Icon } from "~/components/Icon";
import { cx } from "~/components/ui/cx";
import { AUTH_METHOD_LABELS, errorCopy, reasonCopy } from "~/core/auth/labels";
import {
  EMPTY_REGISTRATION,
  updateRegistrationDraft,
  validateRegistration,
  type RegistrationDraft,
} from "~/core/auth/flows";
import type { AuthError, RegistrationInput } from "~/core/auth/types";
import type { FieldError } from "~/core/auth/flows";
import { authActions, authOidcProviders, useAuth } from "~/data/auth/qwik";
import { PasswordStrengthMeter } from "./PasswordStrengthMeter";
import { SocialButtons } from "./SocialButtons";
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
  SignedInCard,
  authLinkClass,
} from "./shared";

type FieldKey = keyof RegistrationInput;
type FieldErrors = Partial<Record<FieldKey, string>>;

function fieldErrorMap(entries: FieldError[]): FieldErrors {
  const map: FieldErrors = {};
  for (const entry of entries) {
    if (!map[entry.field]) map[entry.field] = reasonCopy(entry.reason).detail;
  }
  return map;
}

export interface RegisterFormViewProps {
  draft: RegistrationDraft;
  password: string;
  errors: FieldErrors;
  busy: boolean;
  passkeyDisabled?: boolean;
  oidcBusyProvider?: string | null;
  errorTitle?: string;
  errorDetail?: string;
  fieldError?: string;
  onField$: QRL<(field: FieldKey, value: string) => void>;
  onOidc$: QRL<(providerId: string) => void>;
  onSubmit$: QRL<() => void>;
}

/** Pure registration form: name, handle, email, password + strength guide. */
export const RegisterFormView = component$<RegisterFormViewProps>((props) => (
  <div class="flex flex-col gap-4">
    {props.fieldError ? (
      <AuthAlert tone="error" title="Check the highlighted fields">
        <p class="m-0">{props.fieldError}</p>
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
      <div class="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <AuthField
          name="displayName"
          label="Display name"
          value={props.draft.displayName}
          onValue$={(next) => props.onField$("displayName", next)}
          placeholder="Ada Lovelace"
          autoComplete="name"
          autoCapitalize="words"
          maxLength={64}
          disabled={props.busy}
          error={props.errors.displayName}
          hint="Optional — shown next to your messages."
        />
        <AuthField
          name="handle"
          label="Handle"
          value={props.draft.handle}
          onValue$={(next) => props.onField$("handle", next)}
          placeholder="ada_lovelace"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          leading="at-sign"
          maxLength={32}
          disabled={props.busy}
          error={props.errors.handle}
          hint="3–32 lowercase letters, numbers or _."
        />
      </div>
      <AuthField
        name="email"
        label="Email"
        type="email"
        value={props.draft.email}
        onValue$={(next) => props.onField$("email", next)}
        placeholder="you@example.com"
        autoComplete="email"
        inputMode="email"
        autoCapitalize="none"
        spellCheck={false}
        leading="at-sign"
        maxLength={254}
        disabled={props.busy}
        error={props.errors.email}
        required
      />
      <div class="flex flex-col gap-2">
        <PasswordField
          name="password"
          label="Password"
          value={props.password}
          onValue$={(next) => props.onField$("password", next)}
          placeholder="At least 12 characters"
          autoComplete="new-password"
          leading="lock"
          disabled={props.busy}
          error={props.errors.password}
          required
        />
        <PasswordStrengthMeter password={props.password} />
      </div>

      <AuthSubmit
        loading={props.busy}
        disabled={props.busy || props.passkeyDisabled}
      >
        Create account
      </AuthSubmit>
    </form>

    <p class="m-0 flex items-start gap-1.5 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
      <Icon name="info" size={13} class="mt-[2px] shrink-0" />
      <span>
        We’ll send a one-time verification link. Password length (12–128
        characters) matters more than symbols; we never require composition
        rules.
      </span>
    </p>

    <SocialButtons
      providers={authOidcProviders()}
      disabled={props.busy || props.passkeyDisabled}
      busyProvider={props.oidcBusyProvider ?? null}
      onProvider$={props.onOidc$}
    />
  </div>
));

/** Connected registration screen; ends in a calm “check your inbox” state. */
export const RegisterScreen = component$(() => {
  const snapshot = useAuth();
  const draft = useSignal<RegistrationDraft>({ ...EMPTY_REGISTRATION });
  const errors = useSignal<FieldErrors>({});
  const busy = useSignal(false);
  const oidcBusy = useSignal<string | null>(null);
  const error = useSignal<AuthError | null>(null);
  const fieldSummary = useSignal<string | undefined>(undefined);
  const done = useSignal(false);
  const doneEmail = useSignal("");
  const mailLink = useSignal<string | null>(null);
  const resendNote = useSignal("");

  const resetForm = $(() => {
    draft.value = { ...EMPTY_REGISTRATION };
    errors.value = {};
    error.value = null;
    fieldSummary.value = undefined;
    done.value = false;
    doneEmail.value = "";
    mailLink.value = null;
    resendNote.value = "";
  });

  const onField = $((field: FieldKey, value: string) => {
    const next = updateRegistrationDraft(draft.value, field, value);
    draft.value = next;
    if (errors.value[field]) {
      const cleared = { ...errors.value };
      delete cleared[field];
      errors.value = cleared;
    }
    if (fieldSummary.value) fieldSummary.value = undefined;
    if (error.value) error.value = null;
  });

  const refreshMailLink = $((email: string, since: number) => {
    const mails = authActions().backend.previewOutbox(email);
    const latest = mails.find(
      (mail) => mail.kind === "verify_email" && mail.createdAt >= since,
    );
    mailLink.value = latest?.link ?? null;
  });

  const submit = $(async () => {
    if (busy.value || oidcBusy.value) return;
    error.value = null;
    fieldSummary.value = undefined;
    const result = validateRegistration({
      email: draft.value.email,
      password: draft.value.password,
      handle: draft.value.handle,
      displayName: draft.value.displayName,
    });
    if (!result.ok) {
      errors.value = fieldErrorMap(result.errors);
      fieldSummary.value = reasonCopy(result.first.reason).detail;
      return;
    }
    busy.value = true;
    const since = Date.now();
    await Promise.resolve();
    const registered = await authActions().register(result.value);
    busy.value = false;
    if (!registered.ok) {
      error.value = registered.error;
      return;
    }
    doneEmail.value = result.value.email;
    done.value = true;
    resendNote.value = "";
    await refreshMailLink(result.value.email, since);
  });

  const resend = $(async () => {
    if (busy.value || !doneEmail.value) return;
    busy.value = true;
    const since = Date.now();
    await Promise.resolve();
    const result = await authActions().resendVerificationEmail(doneEmail.value);
    busy.value = false;
    if (!result.ok) {
      error.value = result.error;
      return;
    }
    await refreshMailLink(doneEmail.value, since);
    resendNote.value =
      "If that account still needs verification, a fresh link is ready above.";
  });

  const oidcStart = $(async (providerId: string) => {
    if (busy.value || oidcBusy.value) return;
    error.value = null;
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

  if (done.value) {
    return (
      <AuthShell>
        <AuthCard eyebrow="One last step" title="Check your inbox">
          <AuthResultPanel
            tone="info"
            icon="at-sign"
            title={doneEmail.value}
            description={
              <>
                If this address can be registered, we sent a single-use
                verification link. It expires in 24 hours. In this offline
                preview, no email leaves your browser — use the link below
                instead.
              </>
            }
          >
            <div class="flex w-full flex-col gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-3">
              <div class="flex items-center justify-between gap-2">
                <span class="font-mono text-[10.5px] font-semibold tracking-[0.08em] text-[var(--text-tertiary)] uppercase">
                  Preview mailbox
                </span>
                <button
                  type="button"
                  class={cx("text-[12px]", authLinkClass)}
                  disabled={busy.value}
                  onClick$={() => {
                    if (!busy.value) void resend();
                  }}
                >
                  {busy.value ? "Sending…" : "Send a new link"}
                </button>
              </div>
              {mailLink.value ? (
                <>
                  <p class="m-0 text-[12px] leading-relaxed text-[var(--text-secondary)]">
                    Latest message: “Verify your email for Fast Chat”.
                  </p>
                  <AuthLinkButton
                    href={mailLink.value}
                    variant="primary"
                    class="w-full"
                    reload
                  >
                    Open verification link
                  </AuthLinkButton>
                </>
              ) : (
                <p class="m-0 text-[12px] leading-relaxed text-[var(--text-secondary)]">
                  No new verification email was created. If this address already
                  has an account, sign in instead and use “Send a new link”
                  there.
                </p>
              )}
              {resendNote.value ? (
                <p
                  role="status"
                  class="m-0 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]"
                >
                  {resendNote.value}
                </p>
              ) : null}
            </div>
          </AuthResultPanel>
          <div class="mt-1 flex flex-wrap items-center justify-between gap-3">
            <AuthLinkButton href="/login/" variant="secondary">
              Back to sign in
            </AuthLinkButton>
            <button
              type="button"
              class={cx("text-[12.5px]", authLinkClass)}
              onClick$={() => resetForm()}
            >
              Use a different email
            </button>
          </div>
        </AuthCard>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <AuthCard
        eyebrow="Get started"
        title="Create your account"
        description="A calm home for your conversations. Takes less than a minute."
        footer={
          <span>
            Already have an account?{" "}
            <Link href="/login/" class={authLinkClass}>
              Sign in
            </Link>
          </span>
        }
      >
        <RegisterFormView
          draft={draft.value}
          password={draft.value.password}
          errors={errors.value}
          busy={busy.value}
          oidcBusyProvider={oidcBusy.value}
          errorTitle={error.value ? errorCopy(error.value).title : undefined}
          errorDetail={error.value ? errorCopy(error.value).detail : undefined}
          fieldError={fieldSummary.value}
          onField$={onField}
          onOidc$={oidcStart}
          onSubmit$={submit}
        />
      </AuthCard>
    </AuthShell>
  );
});
