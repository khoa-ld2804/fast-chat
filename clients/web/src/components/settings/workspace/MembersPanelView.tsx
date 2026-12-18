import { $, component$, useComputed$, useSignal, useTask$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Button } from "~/components/ui/Button";
import { Input } from "~/components/ui/Input";
import { cx } from "~/components/ui/cx";
import {
  ROLE_LABELS,
  assignableRolesFor,
  canRemoveMemberRecord,
  inviteRolesFor,
  roleCan,
  type RoleId,
  type WorkspaceInvite,
  type WorkspaceMember,
  type WorkspaceRole,
  type WorkspaceState,
} from "~/core/permissions";
import {
  PanelCard,
  PanelHeader,
  PanelNotice,
  StatusLine,
  type MutationFeedback,
} from "./shared";
import { InviteForm } from "./members/InviteForm";
import { MemberRow } from "./members/MemberRow";
import { PendingInvitesCard } from "./members/PendingInvitesCard";

export interface MembersPanelViewProps {
  class?: string;
  state: WorkspaceState;
  role: RoleId;
  currentUserId: string;
  onChangeRole$: QRL<(member: WorkspaceMember, nextRole: WorkspaceRole) => MutationFeedback>;
  onRemoveMember$: QRL<(memberId: string) => MutationFeedback>;
  onInvite$: QRL<(email: string, role: WorkspaceRole) => MutationFeedback>;
  onRevokeInvite$: QRL<(inviteId: string) => MutationFeedback>;
}

/** Searchable member directory, role changes, mock invites and owner safeguards. */
export const MembersPanelView = component$<MembersPanelViewProps>((props) => {
  const query = useSignal("");
  const email = useSignal("");
  const inviteRole = useSignal<WorkspaceRole>("member");
  const feedback = useSignal("");
  const feedbackError = useSignal(false);
  const pendingRemoveId = useSignal<string | null>(null);

  const canView = useComputed$(() => roleCan(props.state, props.role, "members.view"));
  const canInvite = useComputed$(() => roleCan(props.state, props.role, "members.invite"));
  const canManageRoles = useComputed$(() =>
    roleCan(props.state, props.role, "members.manage_roles"),
  );
  const canRemove = useComputed$(() => roleCan(props.state, props.role, "members.remove"));
  const editableAny = useComputed$(
    () => canInvite.value || canManageRoles.value || canRemove.value,
  );
  const allowedRoles = useComputed$(() =>
    canManageRoles.value ? assignableRolesFor(props.role) : [],
  );
  const allowedRoleSet = useComputed$(() => new Set<string>(allowedRoles.value));
  const allowedInviteRoles = useComputed$(() => inviteRolesFor(props.state, props.role));
  const effectiveInviteRole = useComputed$<WorkspaceRole>(() =>
    allowedInviteRoles.value.includes(inviteRole.value)
      ? inviteRole.value
      : (allowedInviteRoles.value[0] ?? "member"),
  );
  const members = useComputed$(() => props.state.members);
  const filtered = useComputed$(() => {
    const q = query.value.trim().toLowerCase();
    const list = props.state.members;
    if (!q) return list;
    return list.filter((member) =>
      `${member.name} @${member.handle} ${member.title ?? ""} ${ROLE_LABELS[member.role]}`
        .toLowerCase()
        .includes(q),
    );
  });

  /** Precompute row view-models once per list render (no per-row lookups). */
  const rows = useComputed$(() => {
    const current = props.state;
    const allowed = allowedRoleSet.value;
    const actorRole = props.role;
    const canRemoveAny = canRemove.value;
    return filtered.value.map((member: WorkspaceMember) => ({
      member,
      roleTone: current.roles[member.role].tone,
      isOwnerRow: member.role === "owner",
      isSelf: member.id === props.currentUserId,
      selectable: allowed.has(member.role),
      removeCheck: canRemoveMemberRecord(current, actorRole, member),
      confirming: pendingRemoveId.value === member.id,
      canRemove: canRemoveAny,
    }));
  });
  const pendingInvites = useComputed$(() => props.state.invites);
  const roleDefinitions = useComputed$(() => props.state.roles);

  // Clear a pending removal step when the preview role or member list changes.
  useTask$(({ track }) => {
    track(() => props.role);
    track(() => props.state.members.length);
    pendingRemoveId.value = null;
  });

  const changeRole = $((member: WorkspaceMember, nextRole: WorkspaceRole) => {
    void (async () => {
      const result = await props.onChangeRole$(member, nextRole);
      if (!result.ok) {
        feedbackError.value = true;
        feedback.value = result.error ?? "Couldn't change that member's role.";
        return;
      }
      if (result.changed) {
        feedbackError.value = false;
        feedback.value = `${member.name} is now ${ROLE_LABELS[nextRole]}.`;
      }
    })();
  });

  const toggleRemove = $((memberId: string) => {
    pendingRemoveId.value = pendingRemoveId.value === memberId ? null : memberId;
  });

  const cancelRemove = $(() => {
    pendingRemoveId.value = null;
  });

  const confirmRemove = $((member: WorkspaceMember) => {
    void (async () => {
      pendingRemoveId.value = null;
      const result = await props.onRemoveMember$(member.id);
      if (!result.ok) {
        feedbackError.value = true;
        feedback.value = result.error ?? "Couldn't remove that member.";
        return;
      }
      feedbackError.value = false;
      feedback.value = `${member.name} was removed from the workspace preview.`;
    })();
  });

  const submitInvite = $(() => {
    void (async () => {
      if (!canInvite.value) return;
      const invitee = email.value;
      const nextRole = effectiveInviteRole.value;
      const result = await props.onInvite$(invitee, nextRole);
      if (!result.ok) {
        feedbackError.value = true;
        feedback.value = result.error ?? "Couldn't create that invite.";
        return;
      }
      feedbackError.value = false;
      feedback.value = `Pending invite created for ${invitee.trim().toLowerCase()} as ${ROLE_LABELS[nextRole]}.`;
      email.value = "";
    })();
  });

  const revoke = $((invite: WorkspaceInvite) => {
    void (async () => {
      const result = await props.onRevokeInvite$(invite.id);
      if (!result.ok) {
        feedbackError.value = true;
        feedback.value = result.error ?? "Couldn't revoke that invite.";
        return;
      }
      feedbackError.value = false;
      feedback.value = `Invite for ${invite.email} was revoked.`;
    })();
  });

  return (
    <div class={cx("flex flex-col gap-5", props.class)}>
      <PanelHeader
        title="Members"
        description="People in this workspace, their roles and pending invites. Changes stay in this browser for the preview."
        meta={
          canView.value
            ? query.value.trim()
              ? `${filtered.value.length} of ${members.value.length} members`
              : `${members.value.length} members`
            : undefined
        }
      />

      {!canView.value ? (
        <PanelNotice
          tone="locked"
          title={`Member directory is restricted for ${ROLE_LABELS[props.role]}`}
          message="Guests can't open the member directory. Switch the preview role to Member or above to see and manage people."
        />
      ) : (
        <>
          {!editableAny.value ? (
            <PanelNotice
              tone="locked"
              title={`Read-only while previewing ${ROLE_LABELS[props.role]}`}
              message={
                props.role === "moderator"
                  ? "Moderators can view the member directory, but only Owners and Admins can change roles, invite or remove people."
                  : "Members can view the directory but can't change roles, invite or remove people. Switch the preview role to Owner or Admin to edit."
              }
            />
          ) : null}

          <StatusLine message={feedback.value} tone={feedbackError.value ? "error" : "ok"} />

          <div class="flex flex-col gap-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <Input
                type="search"
                aria-label="Search members"
                placeholder="Search by name, handle, title or role"
                value={query.value}
                onValue$={(value) => {
                  query.value = value;
                }}
                leading={<Icon name="search" size={14} />}
                class="max-w-[340px]"
              />
              <p class="m-0 max-w-[46ch] text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
                The Owner row is locked. Transfer ownership in Danger zone before changing or
                removing the Owner.
              </p>
            </div>

            <PanelCard class="overflow-hidden">
              {rows.value.length === 0 ? (
                <div class="flex flex-col items-center gap-2.5 px-4 py-8 text-center">
                  <p class="m-0 text-[12.5px] text-[var(--text-secondary)]">
                    No members match “{query.value.trim()}”.
                  </p>
                  <Button variant="secondary" size="sm" onClick$={() => (query.value = "")}>
                    Clear search
                  </Button>
                </div>
              ) : (
                <ul class="m-0 list-none divide-y divide-[var(--border-subtle)] p-0">
                  {rows.value.map((row) => (
                    <MemberRow
                      key={row.member.id}
                      member={row.member}
                      roleTone={row.roleTone}
                      actorRole={props.role}
                      isOwnerRow={row.isOwnerRow}
                      isSelf={row.isSelf}
                      selectable={row.selectable}
                      allowedRoles={allowedRoles.value}
                      removeCheck={row.removeCheck}
                      confirming={row.confirming}
                      canRemove={row.canRemove}
                      onRoleChange$={changeRole}
                      onToggleRemove$={toggleRemove}
                      onCancelRemove$={cancelRemove}
                      onConfirmRemove$={confirmRemove}
                    />
                  ))}
                </ul>
              )}
            </PanelCard>
          </div>

          {allowedInviteRoles.value.length > 0 ? (
            <InviteForm
              email={email.value}
              actorRole={props.role}
              allowedInviteRoles={allowedInviteRoles.value}
              effectiveInviteRole={effectiveInviteRole.value}
              onEmail$={(value) => {
                email.value = value;
              }}
              onRole$={(nextRole) => {
                inviteRole.value = nextRole;
              }}
              onSubmit$={submitInvite}
            />
          ) : null}

          {editableAny.value && !canInvite.value ? (
            <PanelNotice
              tone="locked"
              title="Inviting is turned off for this role"
              message="Admins can't create or revoke invites while the “Invite members” permission is off. Turn it on in Roles and permissions or switch to Owner to invite people."
            />
          ) : null}

          <PendingInvitesCard
            invites={pendingInvites.value}
            roles={roleDefinitions.value}
            canInvite={canInvite.value}
            canInviteAnyRole={allowedInviteRoles.value.length > 0}
            onRevoke$={revoke}
          />

          <p class="m-0 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
            Preview only: roles, invites and removals are stored in this browser and recorded in
            the audit log. Reset them from Danger zone.
          </p>
        </>
      )}
    </div>
  );
});
