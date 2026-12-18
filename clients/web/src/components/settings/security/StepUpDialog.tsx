import { $, component$, useId, type QRL } from "@qwik.dev/core";
import { Icon, type IconName } from "~/components/Icon";
import { Badge } from "~/components/ui/Badge";
import { Button } from "~/components/ui/Button";
import { Dialog } from "~/components/ui/Dialog";
import { cx } from "~/components/ui/cx";
import {
  formatCountdown,
  STEP_UP_METHOD_HINTS,
  STEP_UP_METHOD_LABELS,
} from "~/core/auth/labels";
import { isTotpCodeFormat } from "~/core/auth/validation";
import type { StepUpMethod } from "~/core/auth/types";
import type { StepUpDialogState } from "./types";
import { SecurityField, SecurityNote } from "./ui";

const METHOD_ICONS: Record<StepUpMethod, IconName> = {
  passkey: "lock",
  password: "lock",
  totp: "lock",
  recovery_code: "file-text",
  oidc: "globe",
};

export interface StepUpDialogViewProps {
  dialog: StepUpDialogState;
  methods: StepUpMethod[];
  /** Remaining seconds in the fresh-auth window (0 hides the badge). */
  freshSecondsRemaining: number;
  onMethod$: QRL<(method: StepUpMethod) => void>;
  onCode$: QRL<(code: string) => void>;
  onSubmit$: QRL<() => void>;
  onCancel$: QRL<() => void>;
  onSignInAgain$: QRL<() => void>;
}

/**
 * Step-up modal: explains the sensitive action needs a fresh check, offers
 * the account's available verification methods and resumes the pending action
 * after success. Escape/backdrop cancels unless a check is in flight.
 */
export const StepUpDialogView = component$<StepUpDialogViewProps>((props) => {
  const id = useId();
  const dialog = props.dialog;
  const selected = dialog.method;
  const methods = props.methods;
  const noMethods = methods.length === 0;
  const needsCode = selected !== "passkey" && selected !== "oidc";
  const disabled = dialog.busy;
  const canSubmit =
    !disabled &&
    !noMethods &&
    (!needsCode ||
      (selected === "totp"
        ? isTotpCodeFormat(dialog.code)
        : dialog.code.trim().length >= (selected === "password" ? 1 : 8)));

  const fieldLabel =
    selected === "totp"
      ? "6-digit code from your app"
      : selected === "recovery_code"
        ? "Recovery code"
        : "Your password";
  const fieldPlaceholder =
    selected === "totp"
      ? "000000"
      : selected === "recovery_code"
        ? "ctr1_XXXX-XXXX-XXXX-XXXX"
        : "Current password";

  const dismiss = $((open: boolean) => {
    if (!open && !dialog.busy) props.onCancel$();
  });

  return (
    <Dialog
      open={dialog.open}
      onOpenChange$={dismiss}
      title="Confirm it’s really you"
      description={
        dialog.pendingLabel
          ? `“${dialog.pendingLabel}” needs a recent verification. Confirm with one of your methods and we’ll pick up right where you left off.`
          : "This change needs a recent verification. Confirm with one of your methods and we’ll pick up right where you left off."
      }
      size="md"
    >
      <div class="flex flex-col gap-3.5">
        {noMethods ? (
          <SecurityNote tone="warning">
            <p class="m-0">
              This account has no passkey, authenticator app, or password to
              verify with. Sign in again to start a fresh session, then try the
              change right away.
            </p>
          </SecurityNote>
        ) : (
          <fieldset class="m-0 flex flex-col gap-1.5 border-0 p-0">
            <legend class="mb-1.5 p-0 text-[12px] leading-none font-medium text-[var(--text-primary)]">
              Verify with
            </legend>
            {methods.map((method) => {
              const active = selected === method;
              return (
                <label
                  key={method}
                  class={cx(
                    "flex cursor-pointer items-start gap-2.5 rounded-[var(--radius-md)] border px-3 py-2.5 transition-colors duration-150 focus-within:ring-2 focus-within:ring-[var(--focus-ring)]",
                    active
                      ? "border-[var(--accent-border)] bg-[var(--accent-soft)]"
                      : "border-[var(--border-subtle)] bg-[var(--surface-1)] hover:bg-[var(--surface-2)]",
                    disabled && "cursor-not-allowed opacity-60",
                  )}
                >
                  <input
                    type="radio"
                    name={`${id}-step-up-method`}
                    value={method}
                    class="sr-only"
                    checked={active}
                    disabled={disabled}
                    onChange$={() => props.onMethod$(method)}
                  />
                  <span
                    aria-hidden="true"
                    class={cx(
                      "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border",
                      active
                        ? "border-[var(--accent)] bg-[var(--accent)]"
                        : "border-[var(--border-strong)] bg-[var(--surface-1)]",
                    )}
                  >
                    {active ? (
                      <span class="size-1.5 rounded-full bg-[var(--text-on-accent)]" />
                    ) : null}
                  </span>
                  <Icon
                    name={METHOD_ICONS[method]}
                    size={15}
                    class={cx(
                      "mt-0.5 shrink-0",
                      active
                        ? "text-[var(--accent-text)]"
                        : "text-[var(--text-tertiary)]",
                    )}
                  />
                  <span class="min-w-0">
                    <span
                      class={cx(
                        "block text-[13px] leading-snug font-medium",
                        active
                          ? "text-[var(--text-primary)]"
                          : "text-[var(--text-primary)]",
                      )}
                    >
                      {STEP_UP_METHOD_LABELS[method]}
                    </span>
                    <span
                      class={cx(
                        "mt-0.5 block text-[11.5px] leading-relaxed",
                        active
                          ? "text-[var(--text-secondary)]"
                          : "text-[var(--text-tertiary)]",
                      )}
                    >
                      {STEP_UP_METHOD_HINTS[method]}
                    </span>
                  </span>
                </label>
              );
            })}
          </fieldset>
        )}

        {dialog.errorTitle ? (
          <div
            role="alert"
            class="rounded-[var(--radius-md)] border border-[var(--danger)] bg-[var(--danger-soft)] px-3 py-2.5 text-[12px] leading-relaxed text-[var(--danger)]"
          >
            <p class="m-0 font-semibold">{dialog.errorTitle}</p>
            <p class="m-0 mt-0.5">
              {dialog.errorDetail}
              {dialog.attemptsRemaining !== undefined &&
              dialog.attemptsRemaining > 0
                ? ` ${dialog.attemptsRemaining} ${dialog.attemptsRemaining === 1 ? "try" : "tries"} left.`
                : ""}
            </p>
          </div>
        ) : null}

        {!noMethods ? (
          <form
            class="flex flex-col gap-3"
            preventdefault:submit
            onSubmit$={() => {
              if (canSubmit) props.onSubmit$();
            }}
          >
            {needsCode ? (
              <SecurityField
                name={`step_up_${selected}`}
                label={fieldLabel}
                type={selected === "password" ? "password" : "text"}
                value={dialog.code}
                onValue$={(next) =>
                  props.onCode$(
                    selected === "totp"
                      ? next.replace(/\D/g, "").slice(0, 6)
                      : next,
                  )
                }
                placeholder={fieldPlaceholder}
                autoComplete={
                  selected === "totp"
                    ? "one-time-code"
                    : selected === "password"
                      ? "current-password"
                      : "one-time-code"
                }
                inputMode={selected === "totp" ? "numeric" : "text"}
                maxLength={
                  selected === "totp"
                    ? 6
                    : selected === "password"
                      ? undefined
                      : 24
                }
                leading={METHOD_ICONS[selected]}
                disabled={disabled}
                inputClass={
                  selected === "totp"
                    ? "font-mono text-[14px] tracking-[0.22em]"
                    : selected === "recovery_code"
                      ? "font-mono text-[12.5px]"
                      : undefined
                }
              />
            ) : (
              <SecurityNote tone="info">
                <p class="m-0">
                  {selected === "passkey"
                    ? "Continue to use this device’s screen lock or security key. The preview simulates the prompt locally."
                    : "Continue to confirm with your provider in a new window."}
                </p>
              </SecurityNote>
            )}

            <div class="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
              <span class="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--text-tertiary)]">
                <Icon name="lock" size={12} />
                {props.freshSecondsRemaining > 0
                  ? `Current window: ${formatCountdown(props.freshSecondsRemaining * 1000)} left`
                  : "Fresh for 5 minutes after confirming"}
              </span>
              <div class="flex gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={disabled}
                  onClick$={() => props.onCancel$()}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  loading={disabled}
                  disabled={!canSubmit}
                >
                  {selected === "passkey"
                    ? "Confirm with passkey"
                    : selected === "oidc"
                      ? "Continue with provider"
                      : "Confirm"}
                </Button>
              </div>
            </div>
          </form>
        ) : (
          <div class="flex flex-wrap justify-end gap-2 border-t border-[var(--border-subtle)] pt-3">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick$={() => props.onCancel$()}
            >
              Close
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick$={() => props.onSignInAgain$()}
            >
              Sign in again
            </Button>
          </div>
        )}

        {dialog.pendingLabel ? (
          <div class="flex items-center justify-between gap-2 text-[11.5px] text-[var(--text-tertiary)]">
            <span class="inline-flex min-w-0 items-center gap-1.5">
              <Icon name="info" size={12} class="shrink-0" />
              <span class="truncate">
                Waiting to resume: {dialog.pendingLabel}
              </span>
            </span>
            <Badge tone="accent">Step-up</Badge>
          </div>
        ) : null}
      </div>
    </Dialog>
  );
});
