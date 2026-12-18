import { component$, useComputed$ } from "@qwik.dev/core";
import { CopyButton } from "~/components/auth/shared";
import { Icon } from "~/components/Icon";
import { Button } from "~/components/ui/Button";
import { groupSecret } from "~/core/auth/base32";
import { formatCountdown } from "~/core/auth/labels";
import { encodeQr, qrSvgPath } from "~/core/auth/qr";
import type { SecurityOverview, TotpEnrollment } from "~/core/auth/types";
import { isTotpCodeFormat } from "~/core/auth/validation";
import type { SecurityHandlers, TotpSectionState } from "./types";
import {
  SecurityCard,
  SecurityField,
  SecurityNote,
  SecurityRow,
  SecuritySegmented,
  StatusBadge,
} from "./ui";

export interface MfaCardProps {
  overview: SecurityOverview;
  totp: TotpSectionState;
  handlers: Pick<
    SecurityHandlers,
    | "onTotpStart$"
    | "onTotpCode$"
    | "onTotpConfirm$"
    | "onTotpCancel$"
    | "onTotpRestart$"
    | "onRecoveryAck$"
    | "onRecoveryDone$"
    | "onProofOpen$"
    | "onProofMethod$"
    | "onProofCode$"
    | "onProofCancel$"
    | "onProofSubmit$"
  >;
}

/** Offline QR rendered from the otpauth URI (ECC L, quiet zone 4 modules). */
const EnrollmentQr = component$<{ enrollment: TotpEnrollment }>((props) => {
  const qr = useComputed$(() => encodeQr(props.enrollment.otpauthUri));
  return (
    <div class="flex flex-col items-center gap-2">
      <div class="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-white p-2.5 shadow-[var(--shadow-1)]">
        {qr.value ? (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox={`0 0 ${qr.value.size + 8} ${qr.value.size + 8}`}
            width="176"
            height="176"
            role="img"
            aria-label="QR code to add Fast Chat to your authenticator app"
            class="block size-[176px]"
          >
            <rect
              width={qr.value.size + 8}
              height={qr.value.size + 8}
              fill="#ffffff"
            />
            <path
              transform="translate(4 4)"
              d={qrSvgPath(qr.value)}
              fill="#000000"
              shape-rendering="crispEdges"
            />
          </svg>
        ) : (
          <p class="m-0 flex size-[176px] items-center justify-center text-center text-[12px] text-[#333]">
            Couldn’t draw the QR code. Use the setup key instead.
          </p>
        )}
      </div>
      <p class="m-0 text-center text-[11px] leading-snug text-[var(--text-tertiary)]">
        Scan with any TOTP app
      </p>
    </div>
  );
});

/** Security card for authenticator-app codes, enrollment and recovery codes. */
export const MfaCard = component$<MfaCardProps>((props) => {
  const { overview, totp, handlers } = props;
  const enabled = overview.mfa.totpEnabled;
  const enrollment = totp.enrollment;
  const enrollRemaining = enrollment
    ? Math.max(0, Math.ceil((enrollment.expiresAt - totp.now) / 1000))
    : 0;
  const enrollExpired =
    enrollment !== null && totp.now > 0 && enrollRemaining <= 0;
  const proof = totp.proof;

  return (
    <SecurityCard
      icon="lock"
      title="Authenticator app"
      description="A 6-digit code from an app like 1Password, Aegis or Google Authenticator becomes a second step at sign-in."
      status={
        enabled ? (
          <StatusBadge tone="success" dot>
            On
          </StatusBadge>
        ) : (
          <StatusBadge tone="neutral">Off</StatusBadge>
        )
      }
    >
      {totp.recovery ? (
        <div class="flex flex-col gap-3 py-3">
          <div>
            <h4 class="m-0 font-display text-[14px] leading-snug font-bold text-[var(--text-primary)]">
              Save your recovery codes
            </h4>
            <p class="mt-1 mb-0 max-w-[60ch] text-[12px] leading-relaxed text-[var(--text-secondary)]">
              {totp.recovery.source === "regenerate"
                ? "These 10 new codes replace every old one. Each works once if you lose your authenticator."
                : "These 10 codes are shown once. Each works once if you lose your authenticator."}{" "}
              Store them somewhere safe — a password manager or paper, not this
              chat.
            </p>
          </div>
          <ul
            class="m-0 grid list-none grid-cols-1 gap-1.5 p-0 min-[420px]:grid-cols-2"
            aria-label="Recovery codes"
          >
            {totp.recovery.codes.map((code) => (
              <li
                key={code}
                class="flex items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 py-1.5 font-mono text-[12px] tracking-[0.02em] text-[var(--text-primary)]"
              >
                <span class="select-all">{code}</span>
                <Icon
                  name="check"
                  size={12}
                  class="ml-auto shrink-0 text-[var(--text-tertiary)]"
                />
              </li>
            ))}
          </ul>
          <div class="flex flex-wrap items-center gap-2">
            <CopyButton
              value={totp.recovery.codes.join("\n")}
              label="Copy all codes"
              copiedLabel="Copied all 10"
              class="h-7 text-[11.5px]"
            />
          </div>
          <label class="flex cursor-pointer items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2.5 text-[12.5px] leading-snug text-[var(--text-primary)]">
            <input
              type="checkbox"
              checked={totp.recoveryAck}
              class="mt-0.5 size-4 shrink-0 accent-[var(--accent)]"
              onChange$={(event) =>
                handlers.onRecoveryAck$(
                  (event.target as HTMLInputElement).checked,
                )
              }
            />
            <span>
              I’ve saved these codes somewhere safe and understand they won’t be
              shown again.
            </span>
          </label>
          <div class="flex justify-end">
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={!totp.recoveryAck}
              onClick$={() => handlers.onRecoveryDone$()}
            >
              Done
            </Button>
          </div>
        </div>
      ) : enrollment ? (
        <div class="flex flex-col gap-3 py-3">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div class="min-w-0">
              <h4 class="m-0 font-display text-[14px] leading-snug font-bold text-[var(--text-primary)]">
                Set up your authenticator
              </h4>
              <p class="mt-1 mb-0 max-w-[58ch] text-[12px] leading-relaxed text-[var(--text-secondary)]">
                Scan the QR code or enter the setup key by hand, then confirm a
                6-digit code before the change turns on.
              </p>
            </div>
            {!enrollExpired ? (
              <StatusBadge tone="neutral" dot>
                Expires in {formatCountdown(enrollRemaining * 1000)}
              </StatusBadge>
            ) : null}
          </div>

          {enrollExpired ? (
            <SecurityNote tone="warning">
              <p class="m-0">
                This setup prompt expired. Start again to get a fresh key and QR
                code.
              </p>
            </SecurityNote>
          ) : (
            <div class="grid grid-cols-1 items-start gap-4 min-[480px]:grid-cols-[auto_minmax(0,1fr)]">
              <EnrollmentQr enrollment={enrollment} />
              <div class="flex min-w-0 flex-col gap-2.5">
                <div class="flex flex-col gap-1.5">
                  <span class="text-[12px] leading-none font-medium text-[var(--text-primary)]">
                    Setup key (manual entry)
                  </span>
                  <div class="flex flex-wrap items-center gap-2">
                    <code class="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 py-1.5 font-mono text-[11.5px] leading-snug tracking-[0.08em] break-all text-[var(--text-primary)]">
                      {groupSecret(enrollment.secretBase32)}
                    </code>
                    <CopyButton
                      value={enrollment.secretBase32}
                      label="Copy key"
                      copiedLabel="Copied key"
                      class="h-7 text-[11.5px]"
                      aria-label="Copy setup key"
                    />
                  </div>
                </div>
                <SecurityNote tone="muted">
                  <p class="m-0">
                    In your app choose “Enter a setup key”, type{" "}
                    <strong>Fast Chat</strong> and paste the key. Type:
                    time-based, 6 digits, 30 seconds.
                  </p>
                </SecurityNote>
              </div>
            </div>
          )}

          {enrollExpired ? (
            <div class="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick$={() => handlers.onTotpCancel$()}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                loading={totp.confirmBusy}
                disabled={totp.confirmBusy}
                onClick$={() => handlers.onTotpRestart$()}
              >
                Start setup again
              </Button>
            </div>
          ) : (
            <form
              class="flex flex-col gap-3"
              preventdefault:submit
              onSubmit$={() => handlers.onTotpConfirm$()}
            >
              {totp.confirmError ? (
                <div
                  role="alert"
                  class="rounded-[var(--radius-md)] border border-[var(--danger)] bg-[var(--danger-soft)] px-3 py-2.5 text-[12px] leading-relaxed text-[var(--danger)]"
                >
                  <p class="m-0 font-semibold">{totp.confirmError.title}</p>
                  <p class="m-0 mt-0.5">
                    {totp.confirmError.detail}
                    {totp.confirmError.attemptsRemaining !== undefined &&
                    totp.confirmError.attemptsRemaining > 0
                      ? ` ${totp.confirmError.attemptsRemaining} ${totp.confirmError.attemptsRemaining === 1 ? "try" : "tries"} left.`
                      : ""}
                  </p>
                </div>
              ) : null}
              <div class="flex flex-col gap-2 min-[420px]:flex-row min-[420px]:items-start">
                <SecurityField
                  name="confirm_totp"
                  label="Code from your app"
                  value={totp.confirmCode}
                  onValue$={(next) =>
                    handlers.onTotpCode$(next.replace(/\D/g, "").slice(0, 6))
                  }
                  placeholder="000000"
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  maxLength={6}
                  disabled={totp.confirmBusy}
                  class="min-[420px]:max-w-[220px]"
                  inputClass="text-center font-mono text-[15px] tracking-[0.32em] placeholder:tracking-[0.32em]"
                />
                <div class="flex gap-2 min-[420px]:mt-[26px]">
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    loading={totp.confirmBusy}
                    disabled={
                      totp.confirmBusy || !isTotpCodeFormat(totp.confirmCode)
                    }
                  >
                    Turn on codes
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={totp.confirmBusy}
                    onClick$={() => handlers.onTotpCancel$()}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            </form>
          )}
        </div>
      ) : proof ? (
        <div class="flex flex-col gap-3 py-3">
          <div>
            <h4 class="m-0 font-display text-[14px] leading-snug font-bold text-[var(--text-primary)]">
              {proof.kind === "disable"
                ? "Turn off authenticator codes"
                : "Regenerate recovery codes"}
            </h4>
            <p class="mt-1 mb-0 max-w-[60ch] text-[12px] leading-relaxed text-[var(--text-secondary)]">
              {proof.kind === "disable"
                ? "Confirm with a current authenticator or unused recovery code. Turning codes off signs out your other devices; your password and passkeys stay."
                : "Confirm with a current authenticator or unused recovery code. All 10 existing recovery codes stop working immediately."}
            </p>
          </div>
          {proof.kind === "regenerate" ? (
            <SecurityNote tone="info">
              <p class="m-0">
                You’ll get 10 new single-use recovery codes to save.
                Authenticator codes stay on throughout.
              </p>
            </SecurityNote>
          ) : null}
          {proof.errorTitle ? (
            <div
              role="alert"
              class="rounded-[var(--radius-md)] border border-[var(--danger)] bg-[var(--danger-soft)] px-3 py-2.5 text-[12px] leading-relaxed text-[var(--danger)]"
            >
              <p class="m-0 font-semibold">{proof.errorTitle}</p>
              <p class="m-0 mt-0.5">
                {proof.errorDetail}
                {proof.attemptsRemaining !== undefined &&
                proof.attemptsRemaining > 0
                  ? ` ${proof.attemptsRemaining} ${proof.attemptsRemaining === 1 ? "try" : "tries"} left.`
                  : ""}
              </p>
            </div>
          ) : null}
          <SecuritySegmented
            label="Confirmation code type"
            options={[
              { value: "totp" as const, label: "Authenticator code" },
              { value: "recovery_code" as const, label: "Recovery code" },
            ]}
            value={proof.method}
            disabled={proof.busy}
            onChange$={(value) => handlers.onProofMethod$(value)}
            class="max-w-[320px]"
          />
          <SecurityField
            name="proof_code"
            label={
              proof.method === "totp"
                ? "6-digit code from your app"
                : "One unused recovery code"
            }
            value={proof.code}
            onValue$={(next) =>
              handlers.onProofCode$(
                proof.method === "totp"
                  ? next.replace(/\D/g, "").slice(0, 6)
                  : next.toUpperCase(),
              )
            }
            placeholder={
              proof.method === "totp" ? "000000" : "ctr1_XXXX-XXXX-XXXX-XXXX"
            }
            autoComplete="one-time-code"
            inputMode={proof.method === "totp" ? "numeric" : "text"}
            maxLength={proof.method === "totp" ? 6 : 24}
            leading="lock"
            disabled={proof.busy}
            class="max-w-[360px]"
            inputClass={
              proof.method === "totp"
                ? "font-mono text-[14px] tracking-[0.22em]"
                : "font-mono text-[12.5px]"
            }
          />
          <div class="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={proof.busy}
              onClick$={() => handlers.onProofCancel$()}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant={proof.kind === "disable" ? "danger" : "primary"}
              size="sm"
              loading={proof.busy}
              disabled={proof.busy || proof.code.trim().length < 6}
              onClick$={() => handlers.onProofSubmit$()}
            >
              {proof.kind === "disable" ? "Turn off codes" : "Regenerate codes"}
            </Button>
          </div>
        </div>
      ) : (
        <>
          {!enabled ? (
            <SecurityRow
              label="No authenticator app yet"
              description="Add one for a second step at sign-in. You’ll get 10 single-use recovery codes when it turns on; other devices are signed out, and this one stays."
              stacked
            >
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick$={() => handlers.onTotpStart$()}
              >
                Set up authenticator
              </Button>
            </SecurityRow>
          ) : (
            <>
              <SecurityRow
                label="Authenticator codes"
                description={
                  <>
                    On since enabling. Sign-in with password or single sign-on
                    asks for a 6-digit code after your password checks out.
                    Passkey sign-in already satisfies two-step verification.
                  </>
                }
              />
              <SecurityRow
                label="Recovery codes"
                description={
                  overview.mfa.recoveryCodesRemaining > 0
                    ? `${overview.mfa.recoveryCodesRemaining} of 10 single-use codes remaining. Each use is marked off automatically.`
                    : "No unused recovery codes remain. Regenerate a new set with a current code so you don’t get locked out."
                }
              >
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick$={() => handlers.onProofOpen$("regenerate")}
                >
                  Regenerate
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick$={() => handlers.onProofOpen$("disable")}
                >
                  Turn off
                </Button>
              </SecurityRow>
              {overview.mfa.recoveryCodesRemaining <= 3 ? (
                <div class="py-3">
                  <SecurityNote tone="warning">
                    <p class="m-0">
                      You have {overview.mfa.recoveryCodesRemaining} recovery{" "}
                      {overview.mfa.recoveryCodesRemaining === 1
                        ? "code"
                        : "codes"}{" "}
                      left. Regenerate to get 10 fresh ones — good practice
                      before you travel or change phones.
                    </p>
                  </SecurityNote>
                </div>
              ) : null}
              <div class="border-t border-[var(--border-subtle)] py-3">
                <SecurityNote tone="muted">
                  <p class="m-0">
                    Preview helper: your current code is{" "}
                    <code class="rounded-[2px] bg-[var(--surface-2)] px-1.5 py-0.5 font-mono text-[12px] tracking-[0.14em] text-[var(--text-primary)]">
                      {totp.previewCode ?? "······"}
                    </code>
                    {totp.previewCode
                      ? ` and refreshes in ${Math.max(1, 30 - (Math.floor(totp.now / 1000) % 30))} s.`
                      : "."}{" "}
                    The real service would never send this to your browser — it
                    only exists here because the preview has no authenticator
                    app.
                  </p>
                </SecurityNote>
              </div>
            </>
          )}
        </>
      )}
    </SecurityCard>
  );
});
