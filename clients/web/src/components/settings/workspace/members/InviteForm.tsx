import { component$, useId, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Button } from "~/components/ui/Button";
import { Input } from "~/components/ui/Input";
import { ROLE_LABELS, isAssignableRole, type RoleId, type WorkspaceRole } from "~/core/permissions";
import { PanelCard, selectClass } from "../shared";

export interface InviteFormProps {
  email: string;
  actorRole: RoleId;
  allowedInviteRoles: readonly WorkspaceRole[];
  effectiveInviteRole: WorkspaceRole;
  onEmail$: QRL<(email: string) => void>;
  onRole$: QRL<(role: WorkspaceRole) => void>;
  onSubmit$: QRL<() => void>;
}

/** Mock invite form: email + allowed role, stored in-browser only. */
export const InviteForm = component$<InviteFormProps>((props) => {
  const inviteRoleId = useId();
  const canAssignModerator = props.allowedInviteRoles.includes("moderator");

  return (
    <PanelCard
      title="Invite people"
      description="Preview invites stay pending below. No email is sent and no account is created."
    >
      <form
        class="flex flex-col gap-3"
        preventdefault:submit
        onSubmit$={() => props.onSubmit$()}
      >
        <div class="grid gap-3 sm:grid-cols-[minmax(0,1fr)_160px]">
          <Input
            label="Email address"
            type="email"
            placeholder="name@studio.example"
            value={props.email}
            onValue$={(value) => props.onEmail$(value)}
            hint="Mock invite: the address is only stored in this browser."
          />
          <div class="flex min-w-0 flex-col gap-1.5">
            <label
              for={inviteRoleId}
              class="text-[12.5px] leading-none font-medium text-[var(--text-primary)]"
            >
              Role
            </label>
            <div class="relative">
              <select
                id={inviteRoleId}
                value={props.effectiveInviteRole}
                onChange$={(event) => {
                  const raw = (event.target as HTMLSelectElement).value;
                  if (isAssignableRole(raw)) props.onRole$(raw);
                }}
                class={selectClass}
              >
                {props.allowedInviteRoles.map((option) => (
                  <option key={option} value={option} selected={option === props.effectiveInviteRole}>
                    {ROLE_LABELS[option]}
                  </option>
                ))}
              </select>
              <Icon
                name="chevron-down"
                size={12}
                class="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-[var(--text-tertiary)]"
              />
            </div>
            <p class="m-0 text-[11.5px] leading-snug text-[var(--text-tertiary)]">
              {props.actorRole === "owner"
                ? "Owners can invite as Admin, Moderator, Member or Guest."
                : canAssignModerator
                  ? "Admins can invite as Moderator, Member or Guest."
                  : "Admins can invite as Member or Guest while “Change member roles” is off."}
            </p>
          </div>
        </div>
        <div class="flex justify-end">
          <Button
            type="submit"
            variant="primary"
            size="sm"
            disabled={props.email.trim().length === 0}
          >
            <Icon name="user-plus" size={13} />
            Create invite
          </Button>
        </div>
      </form>
    </PanelCard>
  );
});
