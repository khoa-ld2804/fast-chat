import { component$ } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Button } from "~/components/ui/Button";
import { cx } from "~/components/ui/cx";
import { formatRelativeTime, reasonCopy } from "~/core/auth/labels";
import { canAddPasskey, canRemovePasskey } from "~/core/auth/flows";
import type { PasskeyInfo, SecurityOverview } from "~/core/auth/types";
import type { PasskeySectionState, SecurityHandlers } from "./types";
import {
  InlineConfirm,
  SecurityCard,
  SecurityField,
  SecurityNote,
  StatusBadge,
} from "./ui";

export interface PasskeysCardProps {
  overview: SecurityOverview;
  passkeys: PasskeySectionState;
  now: number;
  handlers: Pick<
    SecurityHandlers,
    | "onPasskeyOpen$"
    | "onPasskeyName$"
    | "onPasskeyCancel$"
    | "onPasskeySubmit$"
    | "onPasskeyRemove$"
    | "onPasskeyRemoveCancel$"
    | "onPasskeyRemoveConfirm$"
  >;
}

const rowButton =
  "inline-flex h-7 shrink-0 items-center rounded-full px-2.5 text-[11.5px] font-medium text-[var(--danger)] transition-colors duration-150 hover:bg-[var(--danger-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-50";

/** Passkey list, backup reminder, add/remove confirmations. */
export const PasskeysCard = component$<PasskeysCardProps>((props) => {
  const { overview, passkeys, now, handlers } = props;
  const list = overview.passkeys;
  const addCheck = canAddPasskey(overview);
  const pending = passkeys.removingId
    ? (list.find((passkey) => passkey.id === passkeys.removingId) ?? null)
    : null;
  const pendingCheck = pending ? canRemovePasskey(overview, pending) : null;
  const hasBackup =
    list.length >= 2 || list.some((passkey) => passkey.backupState);

  return (
    <SecurityCard
      icon="lock"
      title="Passkeys"
      description="Sign in with this device’s screen lock, Face ID or a security key. Passkey sign-in already satisfies two-step verification and the private key never leaves your device."
      status={
        <StatusBadge tone={list.length > 0 ? "accent" : "neutral"}>
          {list.length} of 10
        </StatusBadge>
      }
    >
      {list.length === 0 ? (
        <div class="py-3">
          <SecurityNote tone="info">
            <p class="m-0">
              No passkeys on this account yet. Add one to skip typing passwords
              — and still get two-step protection.
            </p>
          </SecurityNote>
        </div>
      ) : (
        <ul class="m-0 list-none p-0" aria-label="Registered passkeys">
          {list.map((passkey: PasskeyInfo) => (
            <li
              key={passkey.id}
              class="border-b border-[var(--border-subtle)] py-3 last:border-b-0"
            >
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div class="flex min-w-0 items-start gap-2.5">
                  <span class="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--text-secondary)]">
                    <Icon name="lock" size={14} />
                  </span>
                  <div class="min-w-0">
                    <div class="flex flex-wrap items-center gap-1.5">
                      <span class="text-[13px] leading-snug font-medium text-[var(--text-primary)]">
                        {passkey.name}
                      </span>
                      <span class="rounded-full bg-[var(--surface-2)] px-2 py-0.5 text-[10.5px] leading-none font-medium text-[var(--text-secondary)]">
                        {passkey.backupState
                          ? "Synced across devices"
                          : passkey.backupEligible
                            ? "Backup-ready"
                            : "This device"}
                      </span>
                    </div>
                    <p class="mt-0.5 mb-0 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
                      Added {formatRelativeTime(passkey.createdAt, now)} ·{" "}
                      {passkey.lastUsedAt
                        ? `Last used ${formatRelativeTime(passkey.lastUsedAt, now)}`
                        : "Never used yet"}
                    </p>
                  </div>
                </div>
                {pending?.id === passkey.id ? null : (
                  <button
                    type="button"
                    class={rowButton}
                    disabled={passkeys.removeBusy || passkeys.busy}
                    aria-label={`Remove passkey ${passkey.name}`}
                    onClick$={() => handlers.onPasskeyRemove$(passkey)}
                  >
                    Remove
                  </button>
                )}
              </div>

              {pending?.id === passkey.id ? (
                <div class="mt-2.5">
                  {pendingCheck?.ok ? (
                    <InlineConfirm
                      question={`Remove “${pending.name}”?`}
                      detail="This passkey stops signing you in right away. You can add it again later from this device."
                      confirmLabel="Remove passkey"
                      danger
                      busy={passkeys.removeBusy}
                      onConfirm$={handlers.onPasskeyRemoveConfirm$}
                      onCancel$={handlers.onPasskeyRemoveCancel$}
                    />
                  ) : (
                    <div class="flex flex-col gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-3">
                      <p class="m-0 text-[12.5px] leading-relaxed font-medium text-[var(--text-primary)]">
                        {
                          reasonCopy(pendingCheck?.reason ?? "last_auth_method")
                            .title
                        }
                      </p>
                      <p class="m-0 text-[12px] leading-relaxed text-[var(--text-secondary)]">
                        {
                          reasonCopy(pendingCheck?.reason ?? "last_auth_method")
                            .detail
                        }{" "}
                        Add a password or another passkey first, then come back.
                      </p>
                      <div class="flex justify-end">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick$={() => handlers.onPasskeyRemoveCancel$()}
                        >
                          Keep this passkey
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {list.length > 0 && !hasBackup ? (
        <div class="border-t border-[var(--border-subtle)] py-3">
          <SecurityNote tone="warning">
            <p class="m-0">
              Only this device holds a passkey. Add a backup passkey on another
              device in case you lose or replace this one.
            </p>
          </SecurityNote>
        </div>
      ) : null}

      <div class="border-t border-[var(--border-subtle)] py-3">
        {!passkeys.addOpen ? (
          <div class="flex flex-wrap items-center justify-between gap-2">
            <p class="m-0 max-w-[52ch] text-[12px] leading-relaxed text-[var(--text-secondary)]">
              {!addCheck.ok
                ? "You’ve reached the 10-passkey limit. Remove one you no longer use before adding another."
                : "Tip: name passkeys by device — “Work laptop”, “Phone”, “YubiKey” — so you can tell them apart later."}
            </p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={!addCheck.ok || !!pending || passkeys.removeBusy}
              onClick$={() => handlers.onPasskeyOpen$()}
            >
              <Icon name="plus" size={14} />
              Add passkey
            </Button>
          </div>
        ) : (
          <div class="flex flex-col gap-3">
            <div>
              <h4 class="m-0 font-display text-[14px] leading-snug font-bold text-[var(--text-primary)]">
                Add a passkey
              </h4>
              <p class="mt-1 mb-0 max-w-[60ch] text-[12px] leading-relaxed text-[var(--text-secondary)]">
                In this preview, creating a passkey simulates your device’s
                screen-lock prompt locally — no credential is created and
                nothing leaves the browser. On the real service, only the public
                half is sent; the private key stays in your device or password
                manager.
              </p>
            </div>
            <form
              class="flex flex-col gap-3"
              preventdefault:submit
              onSubmit$={() => handlers.onPasskeySubmit$()}
            >
              <SecurityField
                name="passkey_name"
                label="Passkey name"
                value={passkeys.name}
                onValue$={handlers.onPasskeyName$}
                placeholder="Work laptop"
                maxLength={48}
                autoComplete="off"
                leading="at-sign"
                disabled={passkeys.busy}
                error={passkeys.addError}
                hint="A label you’ll recognise in this list. 1–48 characters."
                class="max-w-[340px]"
              />
              <div class="flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={passkeys.busy}
                  onClick$={() => handlers.onPasskeyCancel$()}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  loading={passkeys.busy}
                  disabled={passkeys.busy || passkeys.name.trim().length === 0}
                >
                  Create passkey
                </Button>
              </div>
            </form>
          </div>
        )}
      </div>
    </SecurityCard>
  );
});

/** Small helper for tests/consumers: passkey summary label. */
export function passkeySummary(passkey: PasskeyInfo): string {
  return cx(passkey.name, passkey.backupState ? "synced" : "device");
}
