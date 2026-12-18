import { component$ } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Badge } from "~/components/ui/Badge";
import { Button } from "~/components/ui/Button";
import {
  AUTH_METHOD_LABELS,
  describeDevice,
  formatRelativeTime,
  formatSessionExpiry,
  shortUserAgent,
} from "~/core/auth/labels";
import type { SecurityOverview, SessionInfo } from "~/core/auth/types";
import type { SecurityHandlers, SessionSectionState } from "./types";
import { InlineConfirm, SecurityCard, StatusBadge } from "./ui";

export interface SessionsCardProps {
  overview: SecurityOverview;
  sessions: SessionSectionState;
  now: number;
  handlers: Pick<
    SecurityHandlers,
    | "onSessionRevoke$"
    | "onSessionRevokeCancel$"
    | "onSessionRevokeConfirm$"
    | "onLogoutAll$"
    | "onLogoutAllCancel$"
    | "onLogoutAllConfirm$"
  >;
}

function sessionLabel(session: SessionInfo): string {
  return (
    describeDevice(session.deviceName, session.userAgent).label ||
    "Unknown browser"
  );
}

/** Active session list with per-device revoke and confirm-gated sign out all. */
export const SessionsCard = component$<SessionsCardProps>((props) => {
  const { overview, sessions, now, handlers } = props;
  const list = overview.sessions;
  const confirming = sessions.confirmRevokeId;
  const anyBusy = sessions.busy;

  return (
    <SecurityCard
      icon="monitor"
      title="Active sessions"
      description="Every browser or device signed in to this account. Revoke anything you don’t recognize — it loses access immediately."
      status={<StatusBadge tone="neutral">{list.length} active</StatusBadge>}
    >
      {list.length === 0 ? (
        <p class="m-0 py-3 text-[12px] leading-relaxed text-[var(--text-secondary)]">
          No active sessions are recorded in this preview. Sign in again to
          start one.
        </p>
      ) : (
        <ul class="m-0 list-none p-0" aria-label="Active sessions">
          {list.map((session) => {
            const label = sessionLabel(session);
            const isConfirming = confirming === session.id;
            const userAgentDetail = shortUserAgent(session.userAgent);
            const device = describeDevice(
              session.deviceName,
              session.userAgent,
            );
            return (
              <li
                key={session.id}
                class="border-b border-[var(--border-subtle)] py-3 last:border-b-0"
              >
                <div class="flex flex-wrap items-start justify-between gap-2">
                  <div class="flex min-w-0 items-start gap-2.5">
                    <span
                      class={
                        session.current
                          ? "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
                          : "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--text-secondary)]"
                      }
                    >
                      <Icon name="monitor" size={14} />
                    </span>
                    <div class="min-w-0">
                      <div class="flex flex-wrap items-center gap-1.5">
                        <span class="text-[13px] leading-snug font-medium break-words text-[var(--text-primary)]">
                          {label}
                        </span>
                        {session.current ? (
                          <Badge tone="accent" dot>
                            This device
                          </Badge>
                        ) : null}
                        <Badge tone="neutral">
                          {AUTH_METHOD_LABELS[session.authMethod]}
                        </Badge>
                        {session.mfaVerified ? (
                          <Badge tone="neutral">Two-step verified</Badge>
                        ) : null}
                      </div>
                      <p class="mt-1 mb-0 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
                        Signed in {formatRelativeTime(session.createdAt, now)} ·
                        Active {formatRelativeTime(session.lastUsedAt, now)} ·
                        Expires {formatSessionExpiry(session.expiresAt, now)}
                      </p>
                      <p class="mt-0.5 mb-0 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
                        {userAgentDetail || device.detail}
                      </p>
                    </div>
                  </div>
                  {!isConfirming ? (
                    <button
                      type="button"
                      class="inline-flex h-7 shrink-0 items-center rounded-full px-2.5 text-[11.5px] font-medium text-[var(--danger)] transition-colors duration-150 hover:bg-[var(--danger-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-50"
                      disabled={
                        anyBusy ||
                        confirming !== null ||
                        sessions.confirmLogoutAll
                      }
                      aria-label={
                        session.current
                          ? "Sign out this device"
                          : `Revoke session ${label}`
                      }
                      onClick$={() => handlers.onSessionRevoke$(session)}
                    >
                      {session.current ? "Sign out" : "Revoke"}
                    </button>
                  ) : null}
                </div>
                {isConfirming ? (
                  <div class="mt-2.5">
                    <InlineConfirm
                      question={
                        session.current
                          ? "Sign out of this device?"
                          : `Revoke the session on “${label}”?`
                      }
                      detail={
                        session.current
                          ? "You’ll come back to the sign-in screen. Other sessions aren’t affected."
                          : "That browser loses access right away. If it was you, simply sign in there again."
                      }
                      confirmLabel={
                        session.current ? "Sign out" : "Revoke session"
                      }
                      danger={!session.current}
                      busy={sessions.busy}
                      onConfirm$={handlers.onSessionRevokeConfirm$}
                      onCancel$={handlers.onSessionRevokeCancel$}
                    />
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <div class="border-t border-[var(--border-subtle)] py-3">
        {sessions.confirmLogoutAll ? (
          <InlineConfirm
            question="Sign out of every session?"
            detail="Every device, including this one, is signed out immediately. Your password, authenticator codes, recovery codes and passkeys stay as they are."
            confirmLabel="Sign out everywhere"
            danger
            busy={sessions.busy}
            onConfirm$={handlers.onLogoutAllConfirm$}
            onCancel$={handlers.onLogoutAllCancel$}
          />
        ) : (
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div class="min-w-0">
              <p class="m-0 text-[12.5px] leading-snug font-medium text-[var(--text-primary)]">
                Lost a device or signed in somewhere public?
              </p>
              <p class="mt-0.5 mb-0 max-w-[54ch] text-[12px] leading-relaxed text-[var(--text-secondary)]">
                Sign out everywhere ends every session, including this browser.
                Your sign-in methods stay untouched.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={anyBusy || confirming !== null || list.length === 0}
              onClick$={() => handlers.onLogoutAll$()}
            >
              Sign out everywhere
            </Button>
          </div>
        )}
      </div>
    </SecurityCard>
  );
});
