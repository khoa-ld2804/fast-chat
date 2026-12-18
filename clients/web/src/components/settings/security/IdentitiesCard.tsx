import { component$ } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Button } from "~/components/ui/Button";
import { formatRelativeTime, reasonCopy } from "~/core/auth/labels";
import { canRemoveIdentity } from "~/core/auth/flows";
import type { SecurityOverview } from "~/core/auth/types";
import type { IdentitySectionState, SecurityHandlers } from "./types";
import { InlineConfirm, SecurityCard, SecurityNote, StatusBadge } from "./ui";

export interface IdentitiesCardProps {
  overview: SecurityOverview;
  identities: IdentitySectionState;
  now: number;
  handlers: Pick<
    SecurityHandlers,
    | "onIdentityUnlink$"
    | "onIdentityUnlinkCancel$"
    | "onIdentityUnlinkConfirm$"
    | "onIdentityConnect$"
  >;
}

const actionButton =
  "inline-flex h-7 shrink-0 items-center rounded-full px-2.5 text-[11.5px] font-medium text-[var(--danger)] transition-colors duration-150 hover:bg-[var(--danger-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-50";

/** Linked OIDC identities plus connect / disconnect confirmation flows. */
export const IdentitiesCard = component$<IdentitiesCardProps>((props) => {
  const { overview, identities, now, handlers } = props;
  const linked = overview.identities;
  const connectedIds = new Set(linked.map((identity) => identity.provider));
  const available = overview.providers.filter(
    (provider) => !connectedIds.has(provider.id),
  );
  const pendingId = identities.unlinkingProvider;
  const pendingCheck = pendingId
    ? canRemoveIdentity(overview, pendingId)
    : null;
  const busy = identities.busyProvider !== null;

  return (
    <SecurityCard
      icon="globe"
      title="Single sign-on"
      description="Connect the identity provider your team uses. Once linked you can sign in with it; unlinking never removes your password, passkeys or authenticator codes."
      status={
        <StatusBadge tone={linked.length > 0 ? "accent" : "neutral"}>
          {linked.length === 0
            ? "None connected"
            : `${linked.length} connected`}
        </StatusBadge>
      }
    >
      {linked.length === 0 ? (
        <div class="py-3">
          <SecurityNote tone="muted">
            <p class="m-0">
              No single sign-on provider is connected yet. You can still sign in
              with your password
              {overview.passkeys.length > 0 ? ", a passkey" : ""} or
              authenticator codes.
            </p>
          </SecurityNote>
        </div>
      ) : (
        <ul
          class="m-0 list-none p-0"
          aria-label="Connected single sign-on providers"
        >
          {linked.map((identity) => {
            const confirming = pendingId === identity.provider;
            return (
              <li
                key={identity.provider}
                class="border-b border-[var(--border-subtle)] py-3 last:border-b-0"
              >
                <div class="flex flex-wrap items-start justify-between gap-2">
                  <div class="flex min-w-0 items-start gap-2.5">
                    <span class="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--text-secondary)]">
                      <Icon name="globe" size={14} />
                    </span>
                    <div class="min-w-0">
                      <div class="flex flex-wrap items-center gap-1.5">
                        <span class="text-[13px] leading-snug font-medium break-words text-[var(--text-primary)]">
                          {identity.displayName}
                        </span>
                        <StatusBadge tone="success" dot>
                          Connected
                        </StatusBadge>
                      </div>
                      <p class="mt-0.5 mb-0 text-[11.5px] leading-relaxed break-words text-[var(--text-tertiary)]">
                        {identity.email} · Linked{" "}
                        {formatRelativeTime(identity.createdAt, now)}
                      </p>
                    </div>
                  </div>
                  {!confirming ? (
                    <button
                      type="button"
                      class={actionButton}
                      disabled={
                        busy ||
                        pendingId !== null ||
                        identities.busyProvider !== null
                      }
                      aria-label={`Disconnect ${identity.displayName}`}
                      onClick$={() =>
                        handlers.onIdentityUnlink$(identity.provider)
                      }
                    >
                      Disconnect
                    </button>
                  ) : null}
                </div>

                {confirming ? (
                  <div class="mt-2.5">
                    {pendingCheck?.ok ? (
                      <InlineConfirm
                        question={`Disconnect ${identity.displayName}?`}
                        detail="You’ll no longer be able to sign in through this provider. Your password, passkeys and authenticator codes aren’t changed."
                        confirmLabel="Disconnect provider"
                        danger
                        busy={busy}
                        onConfirm$={handlers.onIdentityUnlinkConfirm$}
                        onCancel$={handlers.onIdentityUnlinkCancel$}
                      />
                    ) : (
                      <div class="flex flex-col gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-3">
                        <p class="m-0 text-[12.5px] leading-relaxed font-medium text-[var(--text-primary)]">
                          {
                            reasonCopy(
                              pendingCheck?.reason ?? "last_auth_method",
                            ).title
                          }
                        </p>
                        <p class="m-0 text-[12px] leading-relaxed text-[var(--text-secondary)]">
                          {
                            reasonCopy(
                              pendingCheck?.reason ?? "last_auth_method",
                            ).detail
                          }
                          {reasonCopy(
                            pendingCheck?.reason ?? "last_auth_method",
                          ).detail.includes("Add another")
                            ? ""
                            : " Add a password or a passkey first, then come back."}
                        </p>
                        <div class="flex justify-end">
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick$={() => handlers.onIdentityUnlinkCancel$()}
                          >
                            Keep connected
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <div class="border-t border-[var(--border-subtle)] py-3">
        <h4 class="m-0 text-[12.5px] leading-snug font-medium text-[var(--text-primary)]">
          Available providers
        </h4>
        {available.length === 0 ? (
          <p class="mt-1 mb-0 text-[12px] leading-relaxed text-[var(--text-secondary)]">
            {overview.providers.length === 0
              ? "No identity providers are configured for this server."
              : "Every configured provider is already connected."}
          </p>
        ) : (
          <ul class="m-0 mt-1.5 list-none p-0">
            {available.map((provider) => (
              <li
                key={provider.id}
                class="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] py-2.5 last:border-b-0 last:pb-0"
              >
                <div class="min-w-0">
                  <p class="m-0 text-[12.5px] leading-snug font-medium text-[var(--text-primary)]">
                    {provider.displayName}
                  </p>
                  <p class="mt-0.5 mb-0 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                    Link this provider so you can use it from the sign-in screen
                    next time.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  loading={identities.busyProvider === provider.id}
                  disabled={busy || pendingId !== null}
                  onClick$={() => handlers.onIdentityConnect$(provider)}
                >
                  Connect
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div class="mt-3">
          <SecurityNote tone="muted">
            <p class="m-0">
              Preview: connecting opens the offline callback with a one-time
              code in the address fragment. No provider is contacted and no
              token is exchanged over the network.
            </p>
          </SecurityNote>
        </div>
      </div>
    </SecurityCard>
  );
});
