import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Badge } from "~/components/ui/Badge";
import { cx } from "~/components/ui/cx";
import type { RoleDefinition, RoleId, WorkspaceInvite } from "~/core/permissions";
import { PanelCard, RoleBadge, controlRing } from "../shared";

const iconButton = cx(
  "inline-flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] transition-colors duration-150",
  controlRing,
);

export interface PendingInvitesCardProps {
  invites: readonly WorkspaceInvite[];
  roles: Record<RoleId, RoleDefinition>;
  canInvite: boolean;
  canInviteAnyRole: boolean;
  onRevoke$: QRL<(invite: WorkspaceInvite) => void>;
}

/** Pending mock invites with per-invite revoke when the actor may invite. */
export const PendingInvitesCard = component$<PendingInvitesCardProps>((props) => (
  <PanelCard
    title="Pending invites"
    description="People who haven't joined yet. Invites are mock data and can be revoked."
  >
    {props.invites.length === 0 ? (
      <p class="m-0 py-2 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
        No pending invites.{" "}
        {props.canInviteAnyRole
          ? "Use the form above to create one."
          : "Inviting is turned off for this preview role."}
      </p>
    ) : (
      <ul class="m-0 list-none divide-y divide-[var(--border-subtle)] p-0">
        {props.invites.map((invite) => (
          <li
            key={invite.id}
            class="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 first:pt-0 last:pb-0"
          >
            <div class="min-w-[180px] flex-1">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="text-[12.5px] font-medium break-all text-[var(--text-primary)]">
                  {invite.email}
                </span>
                <RoleBadge role={invite.role} tone={props.roles[invite.role].tone} />
                <Badge tone="warning">Pending</Badge>
              </div>
              <p class="m-0 mt-0.5 text-[11.5px] text-[var(--text-tertiary)]">
                Invited by {invite.invitedBy},{" "}
                <span class="font-mono">{invite.at}</span>
              </p>
            </div>
            {props.canInvite ? (
              <button
                type="button"
                title={`Revoke invite for ${invite.email}`}
                aria-label={`Revoke invite for ${invite.email}`}
                onClick$={() => props.onRevoke$(invite)}
                class={cx(
                  iconButton,
                  "text-[var(--text-tertiary)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]",
                )}
              >
                <Icon name="x" size={14} />
              </button>
            ) : null}
          </li>
        ))}
      </ul>
    )}
  </PanelCard>
));
