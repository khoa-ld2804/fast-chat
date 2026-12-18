import { component$, useComputed$ } from "@qwik.dev/core";
import { cx } from "~/components/ui/cx";
import { availableStepUpMethods, stepUpRemainingMs } from "~/core/auth/flows";
import { IdentitiesCard } from "./IdentitiesCard";
import { MfaCard } from "./MfaCard";
import { PasskeysCard } from "./PasskeysCard";
import { PasswordCard } from "./PasswordCard";
import { SecuritySummary } from "./SecuritySummary";
import { SessionsCard } from "./SessionsCard";
import { StepUpDialogView } from "./StepUpDialog";
import type { SecurityPanelViewProps } from "./types";
import { SecurityFeedbackLine } from "./ui";

/**
 * Pure Security settings panel: every value and callback arrives as props so
 * this view can render on the server and be previewed without storage. The
 * connected `SecurityPanel` owns the auth controller wiring.
 */
export const SecurityPanelView = component$<SecurityPanelViewProps>((props) => {
  const remaining = useComputed$(() =>
    props.stepUpExpiresAt === null
      ? 0
      : Math.ceil(stepUpRemainingMs(props.stepUpExpiresAt, props.now) / 1000),
  );
  const methods = useComputed$(() =>
    availableStepUpMethods({
      hasPassword: props.overview.hasPassword,
      mfa: props.overview.mfa,
      passkeys: props.overview.passkeys,
    }),
  );

  return (
    <div
      class={cx(
        "mx-auto flex w-full max-w-[720px] flex-col gap-4 pb-2 sm:gap-5",
        props.class,
      )}
    >
      <header class="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div class="min-w-0">
          <h2 class="m-0 font-display text-[19px] leading-tight font-bold tracking-[-0.02em] text-[var(--text-primary)]">
            Security
          </h2>
          <p class="mt-1 mb-0 max-w-[58ch] text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
            How you sign in, who can get in, and every device holding a session.
            Changes apply at once in this preview.
          </p>
        </div>
        <span class="mt-0.5 shrink-0 font-mono text-[10.5px] text-[var(--text-tertiary)]">
          {props.overview.user.email}
        </span>
      </header>

      <SecuritySummary
        overview={props.overview}
        stepUpExpiresAt={props.stepUpExpiresAt}
        now={props.now}
        onVerifyNow$={props.handlers.onVerifyNow$}
      />

      <div
        role="status"
        aria-live="polite"
        class={props.feedback ? "min-h-[18px]" : "sr-only"}
      >
        <SecurityFeedbackLine feedback={props.feedback} />
      </div>

      <div class="flex flex-col gap-4">
        <PasswordCard
          overview={props.overview}
          state={props.password}
          handlers={props.handlers}
        />
        <MfaCard
          overview={props.overview}
          totp={props.totp}
          handlers={props.handlers}
        />
        <PasskeysCard
          overview={props.overview}
          passkeys={props.passkeys}
          now={props.now}
          handlers={props.handlers}
        />
        <SessionsCard
          overview={props.overview}
          sessions={props.sessions}
          now={props.now}
          handlers={props.handlers}
        />
        <IdentitiesCard
          overview={props.overview}
          identities={props.identities}
          now={props.now}
          handlers={props.handlers}
        />
      </div>

      <p class="m-0 flex items-start gap-1.5 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
        <span
          aria-hidden="true"
          class="mt-[6px] block size-1 shrink-0 rounded-full bg-[var(--text-tertiary)]"
        />
        <span>
          Preview build: sign-in methods, recovery codes and sessions live in
          this browser only. Nothing here makes a network request.
        </span>
      </p>

      <StepUpDialogView
        dialog={props.dialog}
        methods={methods.value}
        freshSecondsRemaining={remaining.value}
        onMethod$={props.handlers.onStepUpMethod$}
        onCode$={props.handlers.onStepUpCode$}
        onSubmit$={props.handlers.onStepUpSubmit$}
        onCancel$={props.handlers.onStepUpCancel$}
        onSignInAgain$={props.handlers.onSignInAgain$}
      />
    </div>
  );
});
