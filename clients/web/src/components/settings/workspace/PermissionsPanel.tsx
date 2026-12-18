import { $, component$ } from "@qwik.dev/core";
import {
  setChannelOverride,
  setRolePermission,
  type ChannelOverrideTarget,
  type OverrideValue,
  type PermissionMeta,
  type RoleId,
} from "~/core/permissions";
import {
  usePreviewRole,
  useWorkspaceState,
} from "~/data/permissions/qwik";
import { mockOverrideTargets, mockPermissionGroups } from "~/data/permissions/fixtures";
import type { MutationFeedback } from "./shared";
import { persistWorkspaceAccess } from "./persist";
import { PermissionsPanelView } from "./PermissionsPanelView";
import type { PanelProps } from "./shared";

/** Wrapper supplying permission fixtures and persisted state mutations. */
export const PermissionsPanel = component$<PanelProps>((props) => {
  const state = useWorkspaceState();
  const role = usePreviewRole();

  const togglePermission = $(
    (targetRole: RoleId, permission: PermissionMeta, checked: boolean): MutationFeedback => {
      const result = setRolePermission(
        state.value,
        role.value,
        targetRole,
        permission.id,
        checked,
      );
      if (!result.ok) return { ok: false, error: result.error };
      if (result.changed) state.value = persistWorkspaceAccess(result.state);
      return { ok: true, changed: result.changed };
    },
  );

  const applyOverride = $(
    (
      targetRole: RoleId,
      target: ChannelOverrideTarget,
      value: OverrideValue,
    ): MutationFeedback => {
      const result = setChannelOverride(state.value, role.value, targetRole, target.id, value);
      if (!result.ok) return { ok: false, error: result.error };
      if (result.changed) state.value = persistWorkspaceAccess(result.state);
      return { ok: true, changed: result.changed };
    },
  );

  return (
    <PermissionsPanelView
      class={props.class}
      state={state.value}
      role={role.value}
      permissionGroups={mockPermissionGroups}
      overrideTargets={mockOverrideTargets}
      onTogglePermission$={togglePermission}
      onApplyOverride$={applyOverride}
    />
  );
});
