import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Avatar } from "~/components/chat/primitives";
import { Button } from "~/components/ui/Button";
import { cx } from "~/components/ui/cx";
import type {
  PermissionCheck,
  RoleId,
  RoleTone,
  WorkspaceMember,
  WorkspaceRole,
} from "~/core/permissions";
import { ROLE_LABELS, isAssignableRole } from "~/core/permissions";
import { RoleBadge, controlRing, selectClass } from "../shared";

const iconButton = cx(
  "inline-flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] transition-colors duration-150",
  controlRing,
);

export interface MemberRowProps {
  member: WorkspaceMember;
  roleTone: RoleTone;
  actorRole: RoleId;
  isOwnerRow: boolean;
  isSelf: boolean;
  selectable: boolean;
  allowedRoles: readonly WorkspaceRole[];
  removeCheck: PermissionCheck;
  confirming: boolean;
  canRemove: boolean;
  onRoleChange$: QRL<(member: WorkspaceMember, nextRole: WorkspaceRole) => void>;
  onToggleRemove$: QRL<(memberId: string) => void>;
  onCancelRemove$: QRL<() => void>;
  onConfirmRemove$: QRL<(member: WorkspaceMember) => void>;
}

/** One member row: identity, role assignment (or lock) and guarded removal. */
export const MemberRow = component$<MemberRowProps>((props) => {
  const member = props.member;
  const lockTitle = props.isOwnerRow
    ? "The Owner role is locked. Transfer ownership in Danger zone first."
    : props.actorRole === "admin" && member.role === "admin"
      ? "Only the workspace Owner can change an Admin's role."
      : "Your preview role can't change this role.";

  return (
    <li class="px-4 py-3">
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
              {props.isSelf ? (
                <span class="font-mono text-[10px] text-[var(--text-tertiary)]">you</span>
              ) : null}
              <RoleBadge role={member.role} tone={props.roleTone} locked={props.isOwnerRow} />
            </div>
            <p class="m-0 mt-0.5 truncate text-[11.5px] text-[var(--text-tertiary)]">
              @{member.handle}
              {member.title ? `, ${member.title}` : ""}
            </p>
          </div>
        </div>

        <div class="ml-auto flex shrink-0 items-center gap-2">
          {props.selectable ? (
            <div class="relative">
              <select
                aria-label={`Change role for ${member.name}`}
                value={member.role}
                onChange$={(event) => {
                  const raw = (event.target as HTMLSelectElement).value;
                  if (!isAssignableRole(raw)) return;
                  props.onRoleChange$(member, raw);
                }}
                class={cx(selectClass, "w-[118px]")}
              >
                {props.allowedRoles.map((option) => (
                  <option key={option} value={option} selected={option === member.role}>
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
              title={lockTitle}
              class="inline-flex size-8 items-center justify-center text-[var(--text-tertiary)]"
            >
              <Icon name="lock" size={13} />
              <span class="sr-only">
                {props.isOwnerRow
                  ? "Owner role locked"
                  : "Role can't be changed by this preview role"}
              </span>
            </span>
          )}

          {props.canRemove && !props.isOwnerRow ? (
            <button
              type="button"
              disabled={!props.removeCheck.ok}
              title={props.removeCheck.ok ? `Remove ${member.name}` : props.removeCheck.reason}
              aria-label={
                props.removeCheck.ok
                  ? `Remove ${member.name}`
                  : `Can't remove ${member.name}: ${props.removeCheck.reason}`
              }
              onClick$={() => props.onToggleRemove$(member.id)}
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

      {props.confirming ? (
        <div
          role="group"
          aria-label={`Confirm removing ${member.name}`}
          class="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-2)] px-3 py-2.5"
        >
          <p class="m-0 max-w-[42ch] text-[12px] leading-snug text-[var(--text-primary)]">
            Remove {member.name} from the workspace? They lose access right away in this preview.
          </p>
          <div class="flex items-center gap-1.5">
            <Button variant="ghost" size="sm" onClick$={() => props.onCancelRemove$()}>
              Cancel
            </Button>
            <Button variant="danger" size="sm" onClick$={() => props.onConfirmRemove$(member)}>
              Remove member
            </Button>
          </div>
        </div>
      ) : null}
    </li>
  );
});
