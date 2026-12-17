import { $, component$, useComputed$, useSignal } from "@qwik.dev/core";
import { cx } from "~/components/ui/cx";
import {
  ALL_PERMISSION_IDS,
  OVERRIDE_LABELS,
  ROLE_LABELS,
  canEditRole,
  canManagePermissions,
  roleEditBlockedReason,
  saveWorkspaceState,
  setChannelOverride,
  setRolePermission,
  usePreviewRole,
  useWorkspaceState,
  type ChannelOverrideTarget,
  type OverrideValue,
  type PermissionMeta,
  type RoleId,
} from "~/lib/permissions";
import { PanelHeader, PanelNotice, StatusLine, type PanelProps } from "./shared";
import { OverrideMatrix } from "./permissions/OverrideMatrix";
import { PermissionGroups } from "./permissions/PermissionGroups";
import { RoleSelector } from "./permissions/RoleSelector";
import { actorNoticeFor } from "./permissions/actorNotice";

/** Role list, grouped permission switches and the role × channel override matrix. */
export const PermissionsPanel = component$<PanelProps>((props) => {
  const state = useWorkspaceState();
  const role = usePreviewRole();

  const selectedRole = useSignal<RoleId>("member");
  const feedback = useSignal("");
  const feedbackError = useSignal(false);

  const actorCanEdit = useComputed$(() => canManagePermissions(state.value, role.value));
  const selectedDef = useComputed$(() => state.value.roles[selectedRole.value]);
  const selectedEditable = useComputed$(() =>
    canEditRole(state.value, role.value, selectedRole.value),
  );
  const selectedBlocked = useComputed$(() =>
    roleEditBlockedReason(state.value, role.value, selectedRole.value),
  );
  const enabledCount = useComputed$(() => {
    const permissions = state.value.roles[selectedRole.value].permissions;
    let count = 0;
    for (const id of ALL_PERMISSION_IDS) if (permissions[id]) count++;
    return count;
  });
  const actorNotice = useComputed$(() => actorNoticeFor(role.value, actorCanEdit.value));

  const selectRole = $((next: RoleId) => {
    selectedRole.value = next;
    feedback.value = "";
  });

  const applyPermission = $((permission: PermissionMeta, checked: boolean) => {
    const targetRole = selectedRole.value;
    const result = setRolePermission(state.value, role.value, targetRole, permission.id, checked);
    if (!result.ok) {
      feedbackError.value = true;
      feedback.value = result.error ?? "Couldn't update that permission.";
      return;
    }
    if (result.changed) {
      state.value = saveWorkspaceState(result.state);
      feedbackError.value = false;
      feedback.value = `${permission.label} is now ${checked ? "on" : "off"} for ${ROLE_LABELS[targetRole]}.`;
    }
  });

  const applyOverride = $(
    (targetRole: RoleId, target: ChannelOverrideTarget, value: OverrideValue) => {
      const result = setChannelOverride(state.value, role.value, targetRole, target.id, value);
      if (!result.ok) {
        feedbackError.value = true;
        feedback.value = result.error ?? "Couldn't update that channel override.";
        return;
      }
      if (result.changed) {
        state.value = saveWorkspaceState(result.state);
        feedbackError.value = false;
        feedback.value = `${ROLE_LABELS[targetRole]} access to ${target.label} is now ${OVERRIDE_LABELS[value]}.`;
      }
    },
  );

  return (
    <div class={cx("flex flex-col gap-5", props.class)}>
      <PanelHeader
        title="Roles and permissions"
        description="Decide what each role can do, then fine-tune specific channels with overrides. Changes save right away for this preview and appear in the audit log."
      />

      {actorNotice.value ? (
        <PanelNotice
          tone={actorNotice.value.tone}
          title={actorNotice.value.title}
          message={actorNotice.value.message}
        />
      ) : null}

      <StatusLine message={feedback.value} tone={feedbackError.value ? "error" : "ok"} />

      <section class="flex flex-col gap-3" aria-labelledby="permission-roles-heading">
        <RoleSelector
          selectedRole={selectedRole.value}
          selectedDef={selectedDef.value}
          enabledCount={enabledCount.value}
          totalPermissions={ALL_PERMISSION_IDS.length}
          selectedBlocked={selectedBlocked.value}
          actorCanEdit={actorCanEdit.value}
          onSelect$={selectRole}
        />
        <PermissionGroups
          selectedRole={selectedRole.value}
          permissions={selectedDef.value.permissions}
          editable={selectedEditable.value}
          onToggle$={applyPermission}
        />
      </section>

      <OverrideMatrix state={state.value} actorRole={role.value} onApply$={applyOverride} />

      <p class="m-0 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
        Preview only: edits apply to this browser and append entries to the audit log. Nothing is
        sent to a server.
      </p>
    </div>
  );
});
