import { component$ } from "@qwik.dev/core";
import { Button } from "~/components/ui/Button";
import { PasswordStrengthMeter } from "~/components/auth/PasswordStrengthMeter";
import type { SecurityOverview } from "~/core/auth/types";
import type { PasswordFormState, SecurityHandlers } from "./types";
import {
  SecurityCard,
  SecurityField,
  SecurityNote,
  SecurityRow,
  StatusBadge,
} from "./ui";

export interface PasswordCardProps {
  overview: SecurityOverview;
  state: PasswordFormState;
  handlers: Pick<
    SecurityHandlers,
    | "onPasswordOpen$"
    | "onPasswordCancel$"
    | "onPasswordCurrent$"
    | "onPasswordNext$"
    | "onPasswordConfirm$"
    | "onPasswordSubmit$"
  >;
}

/** Security card for changing (or adding) the account password. */
export const PasswordCard = component$<PasswordCardProps>((props) => {
  const hasPassword = props.overview.hasPassword;
  const state = props.state;
  const actionLabel = hasPassword ? "Change password" : "Set password";

  return (
    <SecurityCard
      icon="lock"
      title="Password"
      description="Used to sign in and to confirm sensitive changes when you don’t use an authenticator app."
      status={
        hasPassword ? (
          <StatusBadge tone="neutral">Set</StatusBadge>
        ) : (
          <StatusBadge tone="warning" dot>
            Not set
          </StatusBadge>
        )
      }
    >
      {!state.open ? (
        hasPassword ? (
          <SecurityRow
            label="Password sign-in"
            description="Changing your password signs out every other device. Your current session stays signed in."
          >
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick$={() => props.handlers.onPasswordOpen$()}
            >
              {actionLabel}
            </Button>
          </SecurityRow>
        ) : (
          <SecurityRow
            label="Add a way in with just your password"
            description="This account doesn’t have a password yet. Adding one gives you another way to sign in besides single sign-on and passkeys."
            stacked
          >
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick$={() => props.handlers.onPasswordOpen$()}
            >
              {actionLabel}
            </Button>
          </SecurityRow>
        )
      ) : (
        <div class="flex flex-col gap-3 py-3">
          {!hasPassword ? (
            <SecurityNote tone="info">
              <p class="m-0">
                There’s no current password to enter. You’ll confirm it’s you
                before this change is saved if your last verification was more
                than 5 minutes ago.
              </p>
            </SecurityNote>
          ) : null}

          {state.errorTitle ? (
            <div
              role="alert"
              class="rounded-[var(--radius-md)] border border-[var(--danger)] bg-[var(--danger-soft)] px-3 py-2.5 text-[12px] leading-relaxed text-[var(--danger)]"
            >
              <p class="m-0 font-semibold">{state.errorTitle}</p>
              {state.errorDetail ? (
                <p class="m-0 mt-0.5">{state.errorDetail}</p>
              ) : null}
            </div>
          ) : null}

          <form
            class="flex flex-col gap-3"
            preventdefault:submit
            onSubmit$={() => props.handlers.onPasswordSubmit$()}
          >
            {hasPassword ? (
              <SecurityField
                name="current_password"
                label="Current password"
                type="password"
                value={state.current}
                onValue$={props.handlers.onPasswordCurrent$}
                autoComplete="current-password"
                disabled={state.busy}
                error={state.currentError}
                required
              />
            ) : null}
            <div class="flex flex-col gap-2">
              <SecurityField
                name="new_password"
                label="New password"
                type="password"
                value={state.next}
                onValue$={props.handlers.onPasswordNext$}
                autoComplete="new-password"
                disabled={state.busy}
                error={state.nextError}
                required
              />
              <PasswordStrengthMeter password={state.next} />
            </div>
            <SecurityField
              name="confirm_password"
              label="Confirm new password"
              type="password"
              value={state.confirm}
              onValue$={props.handlers.onPasswordConfirm$}
              autoComplete="new-password"
              disabled={state.busy}
              error={state.confirmError}
              required
            />
            <p class="m-0 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
              Passwords can be 12–128 characters with no symbol rules. A short
              passphrase works well. Other devices are signed out once saved.
            </p>
            <div class="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={state.busy}
                onClick$={() => props.handlers.onPasswordCancel$()}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                loading={state.busy}
                disabled={state.busy}
              >
                {hasPassword ? "Update password" : "Set password"}
              </Button>
            </div>
          </form>
        </div>
      )}
    </SecurityCard>
  );
});
