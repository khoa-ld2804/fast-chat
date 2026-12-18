import { component$, useComputed$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Badge } from "~/components/ui/Badge";
import { Button } from "~/components/ui/Button";
import { formatCountdown } from "~/core/auth/labels";
import { availableStepUpMethods, stepUpRemainingMs } from "~/core/auth/flows";
import type { SecurityOverview } from "~/core/auth/types";

export interface SecuritySummaryProps {
  overview: SecurityOverview;
  stepUpExpiresAt: number | null;
  now: number;
  onVerifyNow$: QRL<() => void>;
}

/**
 * Protection summary: which factors protect the account, how many remain,
 * and whether the fresh-verification window is currently open.
 */
export const SecuritySummary = component$<SecuritySummaryProps>((props) => {
  const overview = props.overview;
  const remaining = useComputed$(() =>
    props.stepUpExpiresAt === null
      ? 0
      : stepUpRemainingMs(props.stepUpExpiresAt, props.now),
  );
  const fresh = useComputed$(() => remaining.value > 0);

  const factors: {
    key: string;
    label: string;
    on: boolean;
    detail?: string;
  }[] = [
    { key: "password", label: "Password", on: overview.hasPassword },
    {
      key: "passkey",
      label: "Passkeys",
      on: overview.passkeys.length > 0,
      detail:
        overview.passkeys.length > 0
          ? String(overview.passkeys.length)
          : undefined,
    },
    { key: "totp", label: "Authenticator app", on: overview.mfa.totpEnabled },
    {
      key: "oidc",
      label: "Single sign-on",
      on: overview.identities.length > 0,
    },
  ];
  const active = factors.filter((factor) => factor.on);
  const activeCount = active.length;
  const methods = availableStepUpMethods({
    hasPassword: overview.hasPassword,
    mfa: overview.mfa,
    passkeys: overview.passkeys,
  });
  const count = overview.sessions.length;
  const methodCount = activeCount;
  const title =
    methodCount === 0
      ? "Add a way to sign in"
      : methodCount === 1
        ? "One sign-in method set up"
        : overview.passkeys.length > 0 || overview.mfa.totpEnabled
          ? "Strong protection"
          : "Good protection";
  const body =
    methodCount === 0
      ? "There’s no password, passkey, authenticator or single sign-on configured yet."
      : methodCount === 1
        ? `${active[0].label} is your only way in. Add a second method so losing one doesn’t lock you out.`
        : `${active.map((factor) => factor.label).join(", ")} all protect this account.`;

  return (
    <section
      aria-label="Security summary"
      class="relative isolate overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-4 sm:p-5"
    >
      <div
        aria-hidden="true"
        class="pointer-events-none absolute -top-24 -right-16 -z-10 size-56 rounded-full bg-[var(--accent-soft)] opacity-50 blur-3xl"
      />
      <div class="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div class="flex min-w-0 items-start gap-3">
          <span
            class={
              methodCount >= 2
                ? "flex size-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)]"
                : "flex size-10 shrink-0 items-center justify-center rounded-full bg-[var(--warning-soft)] text-[var(--warning)]"
            }
          >
            <Icon name={methodCount >= 2 ? "lock" : "alert-circle"} size={19} />
          </span>
          <div class="min-w-0">
            <p class="m-0 font-mono text-[10.5px] font-semibold tracking-[0.12em] text-[var(--text-tertiary)] uppercase">
              Account protection
            </p>
            <h3 class="mt-1 mb-0 font-display text-[18px] leading-snug font-bold tracking-[-0.02em] text-[var(--text-primary)]">
              {title}
            </h3>
            <p class="mt-1 mb-0 max-w-[52ch] text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
              {body}
            </p>
            <div class="mt-2.5 flex flex-wrap items-center gap-1.5">
              {factors.map((factor) => (
                <Badge
                  key={factor.key}
                  tone={factor.on ? "accent" : "neutral"}
                  dot={factor.on}
                  class={factor.on ? undefined : "opacity-70"}
                >
                  {factor.label}
                  {factor.on && factor.detail
                    ? ` · ${factor.detail}`
                    : factor.on
                      ? ""
                      : " · off"}
                </Badge>
              ))}
              <Badge tone="neutral">
                {count} active {count === 1 ? "session" : "sessions"}
              </Badge>
            </div>
          </div>
        </div>

        <div class="flex shrink-0 flex-col items-start gap-2 sm:items-end">
          {fresh.value ? (
            <Badge tone="success" dot>
              Fresh verification · {formatCountdown(remaining.value)}
            </Badge>
          ) : (
            <Badge tone="neutral">Fresh verification off</Badge>
          )}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick$={() => props.onVerifyNow$()}
          >
            <Icon name="lock" size={13} />
            {fresh.value
              ? "Extend verification"
              : methods.length > 0
                ? "Verify now"
                : "How to verify"}
          </Button>
          <p class="m-0 max-w-[190px] text-[11px] leading-relaxed text-[var(--text-tertiary)] sm:text-right">
            Sensitive changes need a check within the last 5 minutes.
          </p>
        </div>
      </div>
    </section>
  );
});
