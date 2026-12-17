import { component$, useComputed$, useId, useSignal, useTask$ } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Avatar } from "~/components/chat/primitives";
import { Badge } from "~/components/ui/Badge";
import { Button } from "~/components/ui/Button";
import { Input } from "~/components/ui/Input";
import { cx } from "~/components/ui/cx";
import { currentUser } from "~/lib/mock";
import {
  ROLE_LABELS,
  assignableRolesFor,
  canRemoveMember,
  inviteMember,
  inviteRolesFor,
  isAssignableRole,
  removeMember,
  revokeInvite,
  roleCan,
  saveWorkspaceState,
  setMemberRole,
  usePreviewRole,
  useWorkspaceState,
  type WorkspaceRole,
} from "~/lib/permissions";
import {
  PanelCard,
  PanelHeader,
  PanelNotice,
  RoleBadge,
  StatusLine,
  controlRing,
  selectClass,
  type PanelProps,
} from "./shared";

const iconButton = cx(
  "inline-flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] transition-colors duration-150",
  controlRing,
);

/** Searchable member directory, role changes, mock invites and owner safeguards. */
export const MembersPanel = component$<PanelProps>((props) => {
  const state = useWorkspaceState();
  const role = usePreviewRole();
  const inviteRoleId = useId();

  const query = useSignal("");
  const email = useSignal("");
  const inviteRole = useSignal<WorkspaceRole>("member");
  const feedback = useSignal("");
  const feedbackError = useSignal(false);
  const pendingRemoveId = useSignal<string | null>(null);

  const canView = useComputed$(() => roleCan(state.value, role.value, "members.view"));
  const canInvite = useComputed$(() => roleCan(state.value, role.value, "members.invite"));
  const canManageRoles = useComputed$(() =>
    roleCan(state.value, role.value, "members.manage_roles"),
  );
  const canRemove = useComputed$(() => roleCan(state.value, role.value, "members.remove"));
  const editableAny = useComputed$(
    () => canInvite.value || canManageRoles.value || canRemove.value,
  );
  const allowedRoles = useComputed$(() =>
    canManageRoles.value ? assignableRolesFor(role.value) : [],
  );
  const allowedInviteRoles = useComputed$(() => inviteRolesFor(state.value, role.value));
  const effectiveInviteRole = useComputed$<WorkspaceRole>(() =>
    allowedInviteRoles.value.includes(inviteRole.value)
      ? inviteRole.value
      : (allowedInviteRoles.value[0] ?? "member"),
  );
  const members = useComputed$(() => state.value.members);
  const filtered = useComputed$(() => {
    const q = query.value.trim().toLowerCase();
    const list = state.value.members;
    if (!q) return list;
    return list.filter((member) =>
      [member.name, `@${member.handle}`, member.title ?? "", ROLE_LABELS[member.role]]
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  });
  const pendingInvites = useComputed$(() => state.value.invites);

  // Clear a pending removal step when the preview role or member list changes.
  useTask$(({ track }) => {
    track(() => role.value);
    track(() => state.value.members.length);
    pendingRemoveId.value = null;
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
          title={`Member directory is restricted for ${ROLE_LABELS[role.value]}`}
          message="Guests can't open the member directory. Switch the preview role to Member or above to see and manage people."
        />
      ) : (
        <>
          {!editableAny.value ? (
            <PanelNotice
              tone="locked"
              title={`Read-only while previewing ${ROLE_LABELS[role.value]}`}
              message={
                role.value === "moderator"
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
              {filtered.value.length === 0 ? (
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
                  {filtered.value.map((member) => {
                    const isOwnerRow = member.role === "owner";
                    const isSelf = member.id === currentUser.id;
                    const selectable = allowedRoles.value.includes(member.role as WorkspaceRole);
                    const removeCheck = canRemoveMember(state.value, role.value, member.id);
                    const confirming = pendingRemoveId.value === member.id;
                    return (
                      <li key={member.id} class="px-4 py-3">
                        <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
                          <div class="flex min-w-[176px] flex-1 items-center gap-3">
                            <Avatar
                              name={member.name}
                              size={32}
                              presence={member.presence}
                              presenceRing="ring-[var(--surface-1)]"
                            />
                            <div class="min-w-0">
                              <div class="flex flex-wrap items-center gap-1.5">
                                <span class="truncate text-[13px] leading-tight font-semibold text-[var(--text-primary)]">
                                  {member.name}
                                </span>
                                {isSelf ? (
                                  <span class="font-mono text-[10px] text-[var(--text-tertiary)]">
                                    you
                                  </span>
                                ) : null}
                                <RoleBadge
                                  role={member.role}
                                  tone={state.value.roles[member.role].tone}
                                  locked={isOwnerRow}
                                />
                              </div>
                              <p class="m-0 mt-0.5 truncate text-[11.5px] text-[var(--text-tertiary)]">
                                @{member.handle}
                                {member.title ? `, ${member.title}` : ""}
                              </p>
                            </div>
                          </div>

                          <div class="ml-auto flex shrink-0 items-center gap-2">
                            {selectable ? (
                              <div class="relative">
                                <select
                                  aria-label={`Change role for ${member.name}`}
                                  value={member.role}
                                  onChange$={(event) => {
                                    const raw = (event.target as HTMLSelectElement).value;
                                    if (!isAssignableRole(raw)) return;
                                    const result = setMemberRole(
                                      state.value,
                                      role.value,
                                      member.id,
                                      raw,
                                    );
                                    if (!result.ok) {
                                      feedbackError.value = true;
                                      feedback.value =
                                        result.error ?? "Couldn't change that member's role.";
                                      return;
                                    }
                                    if (result.changed) {
                                      state.value = saveWorkspaceState(result.state);
                                      feedbackError.value = false;
                                      feedback.value = `${member.name} is now ${ROLE_LABELS[raw]}.`;
                                    }
                                  }}
                                  class={cx(selectClass, "w-[118px]")}
                                >
                                  {allowedRoles.value.map((option) => (
                                    <option key={option} value={option}>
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
                            ) : (
                              <span
                                title={
                                  isOwnerRow
                                    ? "The Owner role is locked. Transfer ownership in Danger zone first."
                                    : role.value === "admin" && member.role === "admin"
                                      ? "Only the workspace Owner can change an Admin's role."
                                      : "Your preview role can't change this role."
                                }
                                class="inline-flex size-8 items-center justify-center text-[var(--text-tertiary)]"
                              >
                                <Icon name="lock" size={13} />
                                <span class="sr-only">
                                  {isOwnerRow
                                    ? "Owner role locked"
                                    : "Role can't be changed by this preview role"}
                                </span>
                              </span>
                            )}

                            {canRemove.value && !isOwnerRow ? (
                              <button
                                type="button"
                                disabled={!removeCheck.ok}
                                title={removeCheck.ok ? `Remove ${member.name}` : removeCheck.reason}
                                aria-label={
                                  removeCheck.ok
                                    ? `Remove ${member.name}`
                                    : `Can't remove ${member.name}: ${removeCheck.reason}`
                                }
                                onClick$={() => {
                                  pendingRemoveId.value =
                                    pendingRemoveId.value === member.id ? null : member.id;
                                }}
                                class={cx(
                                  iconButton,
                                  "text-[var(--text-tertiary)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-[var(--text-tertiary)]",
                                )}
                              >
                                <Icon name="trash-2" size={14} />
                              </button>
                            ) : null}
                          </div>
                        </div>

                        {confirming ? (
                          <div
                            role="group"
                            aria-label={`Confirm removing ${member.name}`}
                            class="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-2)] px-3 py-2.5"
                          >
                            <p class="m-0 max-w-[42ch] text-[12px] leading-snug text-[var(--text-primary)]">
                              Remove {member.name} from the workspace? They lose access right away
                              in this preview.
                            </p>
                            <div class="flex items-center gap-1.5">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick$={() => (pendingRemoveId.value = null)}
                              >
                                Cancel
                              </Button>
                              <Button
                                variant="danger"
                                size="sm"
                                onClick$={() => {
                                  const result = removeMember(state.value, role.value, member.id);
                                  pendingRemoveId.value = null;
                                  if (!result.ok) {
                                    feedbackError.value = true;
                                    feedback.value = result.error ?? "Couldn't remove that member.";
                                    return;
                                  }
                                  state.value = saveWorkspaceState(result.state);
                                  feedbackError.value = false;
                                  feedback.value = `${member.name} was removed from the workspace preview.`;
                                }}
                              >
                                Remove member
                              </Button>
                            </div>
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </PanelCard>
          </div>

          {allowedInviteRoles.value.length > 0 ? (
            <PanelCard
              title="Invite people"
              description="Preview invites stay pending below. No email is sent and no account is created."
            >
              <form
                class="flex flex-col gap-3"
                preventdefault:submit
                onSubmit$={() => {
                  if (!canInvite.value) return;
                  const invitee = email.value;
                  const nextRole = effectiveInviteRole.value;
                  const result = inviteMember(state.value, role.value, invitee, nextRole);
                  if (!result.ok) {
                    feedbackError.value = true;
                    feedback.value = result.error ?? "Couldn't create that invite.";
                    return;
                  }
                  state.value = saveWorkspaceState(result.state);
                  feedbackError.value = false;
                  feedback.value = `Pending invite created for ${invitee.trim().toLowerCase()} as ${ROLE_LABELS[nextRole]}.`;
                  email.value = "";
                }}
              >
                <div class="grid gap-3 sm:grid-cols-[minmax(0,1fr)_160px]">
                  <Input
                    label="Email address"
                    type="email"
                    placeholder="name@studio.example"
                    value={email.value}
                    onValue$={(value) => {
                      email.value = value;
                    }}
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
                        value={effectiveInviteRole.value}
                        onChange$={(event) => {
                          const raw = (event.target as HTMLSelectElement).value;
                          if (isAssignableRole(raw)) inviteRole.value = raw;
                        }}
                        class={selectClass}
                      >
                        {allowedInviteRoles.value.map((option) => (
                          <option key={option} value={option}>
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
                      {role.value === "owner"
                        ? "Owners can invite as Admin, Moderator, Member or Guest."
                        : allowedInviteRoles.value.includes("moderator")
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
                    disabled={email.value.trim().length === 0}
                  >
                    <Icon name="user-plus" size={13} />
                    Create invite
                  </Button>
                </div>
              </form>
            </PanelCard>
          ) : null}

          {editableAny.value && !canInvite.value ? (
            <PanelNotice
              tone="locked"
              title="Inviting is turned off for this role"
              message="Admins can't create or revoke invites while the “Invite members” permission is off. Turn it on in Roles and permissions or switch to Owner to invite people."
            />
          ) : null}

          <PanelCard
            title="Pending invites"
            description="People who haven't joined yet. Invites are mock data and can be revoked."
          >
            {pendingInvites.value.length === 0 ? (
              <p class="m-0 py-2 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                No pending invites.{" "}
                {allowedInviteRoles.value.length > 0
                  ? "Use the form above to create one."
                  : "Inviting is turned off for this preview role."}
              </p>
            ) : (
              <ul class="m-0 list-none divide-y divide-[var(--border-subtle)] p-0">
                {pendingInvites.value.map((invite) => (
                  <li
                    key={invite.id}
                    class="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 first:pt-0 last:pb-0"
                  >
                    <div class="min-w-[180px] flex-1">
                      <div class="flex flex-wrap items-center gap-1.5">
                        <span class="text-[12.5px] font-medium break-all text-[var(--text-primary)]">
                          {invite.email}
                        </span>
                        <RoleBadge
                          role={invite.role}
                          tone={state.value.roles[invite.role].tone}
                        />
                        <Badge tone="warning">Pending</Badge>
                      </div>
                      <p class="m-0 mt-0.5 text-[11.5px] text-[var(--text-tertiary)]">
                        Invited by {invite.invitedBy},{" "}
                        <span class="font-mono">{invite.at}</span>
                      </p>
                    </div>
                    {canInvite.value ? (
                      <button
                        type="button"
                        title={`Revoke invite for ${invite.email}`}
                        aria-label={`Revoke invite for ${invite.email}`}
                        onClick$={() => {
                          const result = revokeInvite(state.value, role.value, invite.id);
                          if (!result.ok) {
                            feedbackError.value = true;
                            feedback.value = result.error ?? "Couldn't revoke that invite.";
                            return;
                          }
                          state.value = saveWorkspaceState(result.state);
                          feedbackError.value = false;
                          feedback.value = `Invite for ${invite.email} was revoked.`;
                        }}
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

          <p class="m-0 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
            Preview only: roles, invites and removals are stored in this browser and recorded in
            the audit log. Reset them from Danger zone.
          </p>
        </>
      )}
    </div>
  );
});
