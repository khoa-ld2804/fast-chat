import {
  $,
  component$,
  useComputed$,
  useSignal,
  type QRL,
} from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Button } from "~/components/ui/Button";
import { cx } from "~/components/ui/cx";
import type { MfaChallenge, MfaMethod } from "~/core/auth/types";
import {
  errorCopy,
  formatCountdown,
  MFA_METHOD_LABELS,
  reasonCopy,
} from "~/core/auth/labels";
import { isTotpCodeFormat } from "~/core/auth/validation";
import { authActions, useNow } from "~/data/auth/qwik";
import {
  AuthAlert,
  AuthField,
  AuthSubmit,
  authTextButtonClass,
} from "./shared";

const segmentedTrack =
  "relative grid h-9 w-full grid-cols-2 items-stretch rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-2)] p-0.5";

export interface MfaChallengeViewProps {
  challenge: MfaChallenge;
  method: MfaMethod;
  code: string;
  errorTitle?: string;
  errorDetail?: string;
  attemptsRemaining?: number;
  expired?: boolean;
  busy?: boolean;
  secondsRemaining: number;
  onMethod$: QRL<(method: MfaMethod) => void>;
  onCode$: QRL<(value: string) => void>;
  onSubmit$: QRL<() => void>;
  onRestart$: QRL<() => void>;
  class?: string;
}

/**
 * Pure presentational second-factor prompt: authenticator app (6 digits,
 * one-time-code autofill, paste-friendly) or a single-use recovery code.
 */
export const MfaChallengeView = component$<MfaChallengeViewProps>((props) => {
  const isRecovery = useComputed$(() => props.method === "recovery_code");
  const methodSwitchable = useComputed$(() =>
    props.challenge.methods.includes("recovery_code"),
  );
  const canSubmit = useComputed$(() =>
    isRecovery.value
      ? props.code.trim().length > 0
      : isTotpCodeFormat(props.code),
  );

  return (
    <div class={cx("flex flex-col gap-4", props.class)}>
      <div class="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2.5">
        <Icon
          name="lock"
          size={15}
          class="mt-0.5 shrink-0 text-[var(--accent-text)]"
        />
        <div class="min-w-0 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
          <p class="m-0 font-medium text-[var(--text-primary)]">
            {props.challenge.email}
          </p>
          <p class="m-0 mt-0.5">
            {isRecovery.value
              ? "Enter one of the recovery codes you saved when you turned on authenticator codes. Each works once."
              : "Open your authenticator app and enter the current 6-digit code for Fast Chat."}
          </p>
        </div>
      </div>

      {props.expired ? (
        <AuthAlert
          tone="error"
          title={reasonCopy("mfa_challenge_expired").title}
        >
          <p class="m-0">{reasonCopy("mfa_challenge_expired").detail}</p>
        </AuthAlert>
      ) : props.errorTitle ? (
        <AuthAlert tone="error" title={props.errorTitle}>
          <p class="m-0">
            {props.errorDetail ?? reasonCopy("invalid_code").detail}
            {props.attemptsRemaining !== undefined &&
            props.attemptsRemaining > 0 ? (
              <>
                {" "}
                {props.attemptsRemaining}{" "}
                {props.attemptsRemaining === 1 ? "try" : "tries"} left in this
                prompt.
              </>
            ) : null}
          </p>
        </AuthAlert>
      ) : null}

      {methodSwitchable.value ? (
        <div
          role="group"
          aria-label="Verification method"
          class={segmentedTrack}
        >
          <span
            aria-hidden="true"
            class={cx(
              "pointer-events-none absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] transition-transform duration-200 ease-out",
              props.method === "recovery_code" && "translate-x-full",
            )}
          >
            <span class="block h-full w-full rounded-[calc(var(--radius-sm)-1px)] border border-[var(--border-subtle)] bg-[var(--surface-1)] shadow-[var(--shadow-1)]" />
          </span>
          {(["totp", "recovery_code"] as const).map((option) => {
            const active = props.method === option;
            return (
              <button
                key={option}
                type="button"
                disabled={props.busy || props.expired}
                aria-pressed={active}
                class={cx(
                  "relative z-10 h-full rounded-[var(--radius-sm)] px-2 text-[12.5px] font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-60",
                  active
                    ? "text-[var(--text-primary)]"
                    : "text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]",
                )}
                onClick$={() => props.onMethod$(option)}
              >
                {MFA_METHOD_LABELS[option]}
              </button>
            );
          })}
        </div>
      ) : null}

      {props.expired ? (
        <Button
          type="button"
          variant="primary"
          size="lg"
          fullWidth
          onClick$={() => props.onRestart$()}
        >
          Start sign-in again
        </Button>
      ) : (
        <form
          class="flex flex-col gap-3"
          preventdefault:submit
          noValidate
          onSubmit$={() => props.onSubmit$()}
        >
          {isRecovery.value ? (
            <AuthField
              name="recovery_code"
              label="Recovery code"
              value={props.code}
              onValue$={props.onCode$}
              placeholder="ctr1_XXXX-XXXX-XXXX-XXXX"
              autoComplete="one-time-code"
              autoCapitalize="characters"
              spellCheck={false}
              leading="lock"
              disabled={props.busy}
            />
          ) : (
            <AuthField
              name="totp_code"
              label="6-digit code"
              value={props.code}
              onValue$={(next) =>
                props.onCode$(next.replace(/\D/g, "").slice(0, 6))
              }
              placeholder="000000"
              autoComplete="one-time-code"
              inputMode="numeric"
              maxLength={6}
              leading="lock"
              disabled={props.busy}
              hint={
                props.secondsRemaining > 0
                  ? `A new code appears in ${formatCountdown(props.secondsRemaining * 1000)}.`
                  : undefined
              }
            />
          )}
          <AuthSubmit
            loading={props.busy}
            disabled={!canSubmit.value || props.busy}
          >
            Verify and sign in
          </AuthSubmit>
        </form>
      )}

      {!props.expired ? (
        <button
          type="button"
          class={cx("self-start text-[12.5px]", authTextButtonClass())}
          disabled={props.busy}
          onClick$={() => props.onRestart$()}
        >
          Use a different account
        </button>
      ) : null}
    </div>
  );
});

export interface MfaChallengeFormProps {
  challenge: MfaChallenge;
  onRestart$: QRL<() => void>;
  onVerified$: QRL<() => void>;
}

/**
 * Connected MFA prompt: binds the mock CompleteMfa flow, attempt counter and
 * challenge expiry countdown. On success the controller persists the session;
 * then `onVerified$` navigates.
 */
export const MfaChallengeForm = component$<MfaChallengeFormProps>((props) => {
  const now = useNow(1000);
  const method = useSignal<MfaMethod>("totp");
  const code = useSignal("");
  const busy = useSignal(false);
  const done = useSignal(false);
  const error = useSignal<{
    title: string;
    detail: string;
    attemptsRemaining?: number;
  } | null>(null);

  const secondsRemaining = useComputed$(() => {
    const current = now.value;
    if (!current) return 0;
    return Math.max(0, Math.ceil((props.challenge.expiresAt - current) / 1000));
  });
  const expired = useComputed$(
    () => now.value > 0 && secondsRemaining.value <= 0,
  );

  const submit = $(async () => {
    if (busy.value || expired.value || done.value) return;
    const value =
      method.value === "recovery_code"
        ? code.value.trim()
        : code.value.replace(/\D/g, "");
    if (method.value === "totp" && !isTotpCodeFormat(value)) {
      error.value = {
        title: reasonCopy("invalid_code").title,
        detail: reasonCopy("invalid_code").detail,
      };
      return;
    }
    if (method.value === "recovery_code" && value.length < 8) {
      error.value = {
        title: reasonCopy("invalid_code").title,
        detail: reasonCopy("invalid_code").detail,
      };
      return;
    }
    busy.value = true;
    error.value = null;
    await Promise.resolve();
    const result = await authActions().completeMfa(
      props.challenge.challengeToken,
      method.value,
      value,
    );
    busy.value = false;
    if (result.ok) {
      done.value = true;
      await props.onVerified$();
      return;
    }
    if (result.error.reason === "mfa_challenge_expired") {
      error.value = {
        title: reasonCopy("mfa_challenge_expired").title,
        detail: reasonCopy("mfa_challenge_expired").detail,
      };
      return;
    }
    const copy = errorCopy(result.error);
    error.value = {
      title: copy.title,
      detail: copy.detail,
      attemptsRemaining: result.error.attemptsRemaining,
    };
  });

  return (
    <MfaChallengeView
      challenge={props.challenge}
      method={method.value}
      code={code.value}
      errorTitle={error.value?.title}
      errorDetail={error.value?.detail}
      attemptsRemaining={error.value?.attemptsRemaining}
      expired={expired.value}
      busy={busy.value || done.value}
      secondsRemaining={secondsRemaining.value}
      onMethod$={(next) => {
        method.value = next;
        code.value = "";
        error.value = null;
        done.value = false;
      }}
      onCode$={(next) => {
        code.value = next;
        if (error.value && error.value.attemptsRemaining !== undefined) {
          error.value = null;
        }
      }}
      onSubmit$={submit}
      onRestart$={() => {
        if (!busy.value) props.onRestart$();
      }}
    />
  );
});
