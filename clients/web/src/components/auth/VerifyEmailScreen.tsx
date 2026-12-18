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
import type { AuthError, AuthUser, PreviewMail } from "~/core/auth/types";
import { looksLikeToken } from "~/core/auth/flows";
import { validateEmail } from "~/core/auth/validation";
import { authActions, useRouteHash } from "~/data/auth/qwik";
import {
  AuthAlert,
  AuthCard,
  AuthField,
  AuthLinkButton,
  AuthLoading,
  AuthResultPanel,
  AuthShell,
  AuthSubmit,
  authLinkClass,
} from "./shared";

type Phase = "reading" | "verified" | "invalid" | "missing";

function tokenFromHash(hash: string): string {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  return (params.get("token") ?? "").trim();
}

/** Resend form shared by the missing-token and invalid-token states. */
export const ResendVerificationForm = component$<{ initialEmail?: string }>(
  (props) => {
    const email = useSignal(props.initialEmail ?? "");
    const busy = useSignal(false);
    const error = useSignal<string | undefined>(undefined);
    const note = useSignal("");
    const freshLink = useSignal<string | null>(null);
    const fieldError = useSignal<string | undefined>(undefined);

    const submit = $(async () => {
      if (busy.value) return;
      error.value = undefined;
      fieldError.value = undefined;
      note.value = "";
      freshLink.value = null;
      const check = validateEmail(email.value);
      if (!check.ok) {
        fieldError.value = reasonCopy("invalid_email").detail;
        return;
      }
      busy.value = true;
      const since = Date.now();
      await Promise.resolve();
      const result = await authActions().resendVerificationEmail(email.value);
      busy.value = false;
      if (!result.ok) {
        error.value = errorCopy(result.error).title;
        return;
      }
      const mails = authActions().backend.previewOutbox(check.value);
      const mail: PreviewMail | undefined = mails.find(
        (entry) => entry.kind === "verify_email" && entry.createdAt >= since,
      );
      freshLink.value = mail?.link ?? null;
      note.value = freshLink.value
        ? "A fresh single-use link is ready in the preview mailbox. It expires in 24 hours."
        : "If that account still needs verification, a fresh link is on its way. Nothing is sent from this offline preview.";
    });

    return (
      <form
        class="flex flex-col gap-3"
        preventdefault:submit
        noValidate
        onSubmit$={() => submit()}
      >
        {error.value ? (
          <AuthAlert tone="error" title={error.value}>
            <p class="m-0">Try again in a moment.</p>
          </AuthAlert>
        ) : null}
        <AuthField
          name="email"
          label="Email"
          type="email"
          value={email.value}
          onValue$={(next) => {
            email.value = next;
            fieldError.value = undefined;
          }}
          placeholder="you@example.com"
          autoComplete="email"
          inputMode="email"
          autoCapitalize="none"
          spellCheck={false}
          leading="at-sign"
          disabled={busy.value}
          error={fieldError.value}
        />
        <AuthSubmit
          loading={busy.value}
          disabled={busy.value || email.value.trim().length === 0}
        >
          Send a new link
        </AuthSubmit>
        {note.value ? (
          <AuthAlert tone="info" title="Check your inbox">
            <p class="m-0">{note.value}</p>
            {freshLink.value ? (
              <div class="mt-2">
                <AuthLinkButton
                  href={freshLink.value}
                  variant="primary"
                  class="h-9 px-3.5 text-[12.5px]"
                  reload
                >
                  Open verification link
                </AuthLinkButton>
              </div>
            ) : null}
          </AuthAlert>
        ) : null}
      </form>
    );
  },
);

/** Connected `/verify-email` screen: consumes `#token=…` once on arrival. */
export const VerifyEmailScreen = component$(() => {
  const phase = useSignal<Phase>("reading");
  const user = useSignal<AuthUser | null>(null);
  const error = useSignal<AuthError | null>(null);

  const routeHash = useRouteHash();
  const lastHash = useSignal<string | null>(null);

  // Consume `#token=…` once per hash; re-check when the fragment changes while
  // this route stays mounted (e.g. opening a freshly issued preview link).
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(async ({ track }) => {
    if (!isBrowser) return;
    const raw = track(() => routeHash.value);
    if (raw === null || lastHash.value === raw) return;
    lastHash.value = raw;
    const token = tokenFromHash(raw);
    if (!token) {
      phase.value = "missing";
      error.value = null;
      user.value = null;
      return;
    }
    if (!looksLikeToken(token, "ctv1_")) {
      phase.value = "invalid";
      error.value = { reason: "invalid_token" };
      return;
    }
    const result = await authActions().verifyEmail(token);
    if (result.ok) {
      user.value = result.value;
      error.value = null;
      phase.value = "verified";
      return;
    }
    error.value = result.error;
    phase.value = "invalid";
  });

  if (phase.value === "reading") {
    return <AuthLoading label="Checking your verification link…" />;
  }

  if (phase.value === "verified" && user.value) {
    return (
      <AuthShell>
        <AuthCard eyebrow="Email verification" title="You’re verified">
          <AuthResultPanel
            tone="success"
            icon="check"
            title="Email confirmed"
            description={
              <>
                <span class="font-medium text-[var(--text-primary)]">
                  {user.value.email}
                </span>{" "}
                is ready to use. Sign in to open your conversations. This link
                has now been used and can’t be reused.
              </>
            }
            actions={
              <AuthLinkButton
                href="/login/?verified=1"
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
    const copy = reasonCopy(error.value?.reason ?? "invalid_token");
    return (
      <AuthShell>
        <AuthCard eyebrow="Email verification" title="Link not accepted">
          <AuthAlert tone="error" title={copy.title}>
            <p class="m-0">{copy.detail}</p>
          </AuthAlert>
          <div class="flex flex-col gap-3">
            <p class="m-0 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
              If your email is already verified, just sign in. Otherwise enter
              your email and we’ll issue a fresh single-use link (invalidating
              the old one).
            </p>
            <ResendVerificationForm />
          </div>
          <div class="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4 text-[12.5px]">
            <Link href="/login/" class={authLinkClass}>
              ← Back to sign in
            </Link>
            <Link href="/register/" class={authLinkClass}>
              Create an account
            </Link>
          </div>
        </AuthCard>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <AuthCard
        eyebrow="Email verification"
        title="Verify your email"
        description="Open the link we sent to finish setting up your account."
      >
        <div class="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2.5">
          <Icon
            name="at-sign"
            size={15}
            class="mt-0.5 shrink-0 text-[var(--accent-text)]"
          />
          <p class="m-0 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
            Verification links look like{" "}
            <code class="rounded-[2px] bg-[var(--surface-2)] px-1 font-mono text-[11.5px] text-[var(--text-primary)]">
              /verify-email/#token=…
            </code>{" "}
            and work once for 24 hours. If you opened this page directly,
            request a fresh link below.
          </p>
        </div>
        <ResendVerificationForm />
        <div class="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4 text-[12.5px]">
          <Link href="/login/" class={authLinkClass}>
            ← Back to sign in
          </Link>
          <Link href="/register/" class={authLinkClass}>
            Create an account
          </Link>
        </div>
      </AuthCard>
    </AuthShell>
  );
});
