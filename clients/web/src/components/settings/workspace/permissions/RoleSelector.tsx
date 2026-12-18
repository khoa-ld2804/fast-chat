import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx } from "~/components/ui/cx";
import type { RoleDefinition, RoleId } from "~/core/permissions";
import { ROLE_IDS, ROLE_LABELS, roleAssignmentNote } from "~/core/permissions";
import { PanelNotice, RoleBadge, controlRing } from "../shared";

const roleChip =
  "inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border px-2.5 text-[12px] font-semibold transition-colors duration-150 disabled:cursor-not-allowed";

export interface RoleSelectorProps {
  selectedRole: RoleId;
  selectedDef: RoleDefinition;
  enabledCount: number;
  totalPermissions: number;
  selectedBlocked: string;
  actorCanEdit: boolean;
  onSelect$: QRL<(role: RoleId) => void>;
}

/** Role tabs, selected-role summary and locked/read-only notices. */
export const RoleSelector = component$<RoleSelectorProps>((props) => (
  <div class="flex flex-col gap-3">
    <h3
      id="permission-roles-heading"
      class="m-0 font-display text-[15px] leading-tight font-bold tracking-[-0.01em] text-[var(--text-primary)]"
    >
      Role
    </h3>
    <div role="group" aria-label="Role to view and edit" class="flex flex-wrap gap-1.5">
      {ROLE_IDS.map((roleId) => {
        const active = props.selectedRole === roleId;
        return (
          <button
            key={roleId}
            type="button"
            aria-pressed={active}
            onClick$={() => props.onSelect$(roleId)}
            class={cx(
              roleChip,
              controlRing,
              active
                ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--text-on-accent)]"
                : "border-[var(--border-subtle)] bg-[var(--surface-1)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
            )}
          >
            {ROLE_LABELS[roleId]}
            {roleId === "owner" ? <Icon name="lock" size={11} class="shrink-0" /> : null}
          </button>
        );
      })}
    </div>

    <div class="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-2)] px-3.5 py-3">
      <div class="flex flex-wrap items-center gap-2">
        <RoleBadge
          role={props.selectedRole}
          tone={props.selectedDef.tone}
          locked={props.selectedRole === "owner"}
        />
        <span class="font-mono text-[10.5px] text-[var(--text-tertiary)]">
          {props.selectedRole === "owner"
            ? `All ${props.totalPermissions} permissions on`
            : `${props.enabledCount} of ${props.totalPermissions} permissions on`}
        </span>
      </div>
      <p class="m-0 mt-1.5 max-w-[62ch] text-[12px] leading-relaxed text-[var(--text-secondary)]">
        {props.selectedDef.summary}
      </p>
      <p class="m-0 mt-1.5 flex items-start gap-1.5 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
        <Icon name="lock" size={12} class="mt-0.5 shrink-0" />
        <span>{roleAssignmentNote(props.selectedRole)}</span>
      </p>
    </div>

    {props.selectedRole === "owner" ? (
      <PanelNotice
        tone="locked"
        title="Owner role is locked"
        message="The Owner always has every permission, including ownership transfer and workspace deletion. Use Danger zone to transfer ownership."
      />
    ) : props.selectedBlocked && props.actorCanEdit ? (
      <PanelNotice
        tone="warning"
        title={`${ROLE_LABELS[props.selectedRole]} is read-only for this preview`}
        message={props.selectedBlocked}
      />
    ) : null}
  </div>
));
