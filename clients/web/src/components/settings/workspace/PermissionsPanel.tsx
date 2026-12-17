import { $, Fragment, component$, useComputed$, useSignal } from "@qwik.dev/core";
import { Icon, type IconName } from "~/components/Icon";
import { Switch } from "~/components/ui/Switch";
import { cx } from "~/components/ui/cx";
import { mockOverrideTargets, mockPermissionGroups } from "~/lib/mock";
import {
  ALL_PERMISSION_IDS,
  ASSIGNABLE_ROLE_IDS,
  OVERRIDE_LABELS,
  OVERRIDE_VALUES,
  ROLE_IDS,
  ROLE_LABELS,
  canEditRole,
  canManagePermissions,
  getChannelOverride,
  roleAssignmentNote,
  roleCan,
  roleEditBlockedReason,
  saveWorkspaceState,
  setChannelOverride,
  setRolePermission,
  usePreviewRole,
  useWorkspaceState,
  type ChannelOverrideTarget,
  type OverrideValue,
  type PermissionId,
  type RoleId,
} from "~/lib/permissions";
import {
  PanelCard,
  PanelHeader,
  PanelNotice,
  RoleBadge,
  StatusLine,
  controlRing,
  type PanelProps,
} from "./shared";

const OVERRIDE_GROUPS: readonly {
  kind: ChannelOverrideTarget["kind"];
  label: string;
  icon: IconName;
}[] = [
  { kind: "channel", label: "Text channels", icon: "hash" },
  { kind: "voice", label: "Voice rooms", icon: "volume-2" },
  { kind: "category", label: "Categories", icon: "list-filter" },
];

const overrideTone: Record<OverrideValue, string> = {
  inherit: "bg-[var(--surface-2)] text-[var(--text-secondary)]",
  allow: "bg-[var(--success-soft)] text-[var(--success)]",
  deny: "bg-[var(--danger-soft)] text-[var(--danger)]",
};

const roleChip =
  "inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border px-2.5 text-[12px] font-semibold transition-colors duration-150 disabled:cursor-not-allowed";

const actorNoticeFor = (
  actorRole: RoleId,
  canEdit: boolean,
): { tone: "info" | "warning" | "locked"; title: string; message: string } | null => {
  if (actorRole === "owner") return null;
  if (actorRole === "admin") {
    return canEdit
      ? {
          tone: "info",
          title: "Editing as Admin",
          message:
            "Admins can edit Moderator, Member and Guest roles and overrides. The Admin role and Owner role are locked for Admins.",
        }
      : {
          tone: "warning",
          title: "Admin editing is turned off",
          message:
            "The “Change member roles” permission is off for Admins, so this view is read-only. Switch to Owner or turn the permission back on to edit.",
        };
  }
  if (actorRole === "moderator") {
    return {
      tone: "warning",
      title: "Read-only preview",
      message:
        "Moderators can review roles, permissions and channel overrides, but only Owners and Admins can edit them. Switch the preview role to Owner or Admin to make changes.",
    };
  }
  if (actorRole === "member") {
    return {
      tone: "locked",
      title: "Restricted preview",
      message:
        "You're previewing Member. Roles, permissions and overrides are read-only and editing is restricted to Owners and Admins. Switch to Owner or Admin to try changes.",
    };
  }
  return {
    tone: "locked",
    title: "Restricted preview",
    message:
      "You're previewing Guest. Roles, permissions and overrides are read-only, and most workspace controls are hidden for Guests. Switch to Owner or Admin to try changes.",
  };
};

/** Role list, grouped permission switches and the role × channel override matrix. */
export const PermissionsPanel = component$<PanelProps>((props) => {
  const state = useWorkspaceState();
  const role = usePreviewRole();

  const selectedRole = useSignal<RoleId>("member");
  const feedback = useSignal("");
  const feedbackError = useSignal(false);

  const actorCanEdit = useComputed$(() => canManagePermissions(state.value, role.value));
  const adminEditing = useComputed$(() => role.value === "admin" && actorCanEdit.value);
  const selectedDef = useComputed$(() => state.value.roles[selectedRole.value]);
  const selectedEditable = useComputed$(() =>
    canEditRole(state.value, role.value, selectedRole.value),
  );
  const selectedBlocked = useComputed$(() =>
    roleEditBlockedReason(state.value, role.value, selectedRole.value),
  );
  const enabledCount = useComputed$(
    () => ALL_PERMISSION_IDS.filter((id) => state.value.roles[selectedRole.value].permissions[id]).length,
  );
  const actorNotice = useComputed$(() => actorNoticeFor(role.value, actorCanEdit.value));

  const applyPermission = $((permission: PermissionId, label: string, checked: boolean) => {
    const targetRole = selectedRole.value;
    const result = setRolePermission(state.value, role.value, targetRole, permission, checked);
    if (!result.ok) {
      feedbackError.value = true;
      feedback.value = result.error ?? "Couldn't update that permission.";
      return;
    }
    if (result.changed) {
      state.value = saveWorkspaceState(result.state);
      feedbackError.value = false;
      feedback.value = `${label} is now ${checked ? "on" : "off"} for ${ROLE_LABELS[targetRole]}.`;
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
        <h3
          id="permission-roles-heading"
          class="m-0 font-display text-[15px] leading-tight font-bold tracking-[-0.01em] text-[var(--text-primary)]"
        >
          Role
        </h3>
        <div role="group" aria-label="Role to view and edit" class="flex flex-wrap gap-1.5">
          {ROLE_IDS.map((roleId) => {
            const active = selectedRole.value === roleId;
            return (
              <button
                key={roleId}
                type="button"
                aria-pressed={active}
                onClick$={() => {
                  selectedRole.value = roleId;
                  feedback.value = "";
                }}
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
              role={selectedRole.value}
              tone={selectedDef.value.tone}
              locked={selectedRole.value === "owner"}
            />
            <span class="font-mono text-[10.5px] text-[var(--text-tertiary)]">
              {selectedRole.value === "owner"
                ? `All ${ALL_PERMISSION_IDS.length} permissions on`
                : `${enabledCount.value} of ${ALL_PERMISSION_IDS.length} permissions on`}
            </span>
          </div>
          <p class="m-0 mt-1.5 max-w-[62ch] text-[12px] leading-relaxed text-[var(--text-secondary)]">
            {selectedDef.value.summary}
          </p>
          <p class="m-0 mt-1.5 flex items-start gap-1.5 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
            <Icon name="lock" size={12} class="mt-0.5 shrink-0" />
            <span>{roleAssignmentNote(selectedRole.value)}</span>
          </p>
        </div>

        {selectedRole.value === "owner" ? (
          <PanelNotice
            tone="locked"
            title="Owner role is locked"
            message="The Owner always has every permission, including ownership transfer and workspace deletion. Use Danger zone to transfer ownership."
          />
        ) : selectedBlocked.value && actorCanEdit.value ? (
          <PanelNotice
            tone="warning"
            title={`${ROLE_LABELS[selectedRole.value]} is read-only for this preview`}
            message={selectedBlocked.value}
          />
        ) : null}

        {mockPermissionGroups.map((group) => (
          <PanelCard key={group.id} title={group.label} description={group.description}>
            <ul class="m-0 list-none divide-y divide-[var(--border-subtle)] p-0">
              {group.permissions.map((permission, index) => {
                const isTransfer = permission.id === "workspace.transfer";
                const toggleable = selectedEditable.value && !isTransfer;
                const checked =
                  isTransfer && selectedRole.value !== "owner"
                    ? false
                    : selectedDef.value.permissions[permission.id];
                return (
                  <li
                    key={permission.id}
                    class={cx(
                      "flex items-start justify-between gap-3 py-2.5",
                      index === 0 && "pt-0",
                      index === group.permissions.length - 1 && "pb-0",
                    )}
                  >
                    <div class="min-w-0">
                      <p class="m-0 text-[12.5px] leading-snug font-medium text-[var(--text-primary)]">
                        {permission.label}
                      </p>
                      <p class="m-0 mt-0.5 text-[11.5px] leading-snug text-[var(--text-secondary)]">
                        {permission.description}
                      </p>
                      {isTransfer && selectedRole.value !== "owner" ? (
                        <p class="m-0 mt-0.5 text-[11.5px] leading-snug text-[var(--text-tertiary)]">
                          Always limited to the Owner. Use Danger zone to transfer ownership.
                        </p>
                      ) : null}
                    </div>
                    <Switch
                      size="md"
                      class="shrink-0 py-1.5"
                      checked={checked}
                      disabled={!toggleable}
                      aria-label={`${permission.label} for ${ROLE_LABELS[selectedRole.value]}`}
                      onChange$={(next) => applyPermission(permission.id, permission.label, next)}
                    />
                  </li>
                );
              })}
            </ul>
          </PanelCard>
        ))}
      </section>

      <section class="flex flex-col gap-3" aria-labelledby="channel-overrides-heading">
        <div>
          <h3
            id="channel-overrides-heading"
            class="m-0 font-display text-[16px] leading-tight font-bold tracking-[-0.02em] text-[var(--text-primary)]"
          >
            Channel overrides
          </h3>
          <p class="mt-1 max-w-[64ch] text-[12px] leading-relaxed text-[var(--text-secondary)]">
            Fine-tune who can open a channel or category. Inherit follows the role's “View
            channels” permission, Allow opens it even when that permission is off, and Deny hides
            it.
          </p>
        </div>

        <PanelCard class="overflow-hidden">
          <div class="overflow-x-auto" role="region" aria-label="Channel access overrides by role">
            <table class="w-full min-w-[520px] border-collapse text-left">
              <thead>
                <tr class="border-b border-[var(--border-subtle)]">
                  <th
                    scope="col"
                    class="sticky left-0 z-10 w-[150px] bg-[var(--surface-1)] px-2 py-2 text-[11.5px] font-semibold text-[var(--text-secondary)]"
                  >
                    Channel or category
                  </th>
                  {ASSIGNABLE_ROLE_IDS.map((columnRole) => {
                    const editable = canEditRole(state.value, role.value, columnRole);
                    const reason = roleEditBlockedReason(state.value, role.value, columnRole);
                    return (
                      <th
                        key={columnRole}
                        scope="col"
                        class="px-1.5 py-2 text-[11.5px] font-semibold text-[var(--text-secondary)]"
                      >
                        <span class="inline-flex items-center gap-1" title={editable ? undefined : reason}>
                          {ROLE_LABELS[columnRole]}
                          {!editable ? (
                            <Icon
                              name="lock"
                              size={11}
                              class="shrink-0 text-[var(--text-tertiary)]"
                            />
                          ) : null}
                        </span>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {OVERRIDE_GROUPS.map((group) => {
                  const targets = mockOverrideTargets.filter((target) => target.kind === group.kind);
                  if (targets.length === 0) return null;
                  return (
                    <Fragment key={group.kind}>
                      <tr class="border-b border-[var(--border-subtle)] bg-[var(--surface-2)]">
                        <th
                          scope="colgroup"
                          colSpan={ASSIGNABLE_ROLE_IDS.length + 1}
                          class="px-2 py-1.5 text-left text-[11px] font-semibold text-[var(--text-secondary)]"
                        >
                          <span class="inline-flex items-center gap-1.5">
                            <Icon name={group.icon} size={12} class="text-[var(--text-tertiary)]" />
                            {group.label}
                          </span>
                        </th>
                      </tr>
                      {targets.map((target) => (
                        <tr
                          key={target.id}
                          class="border-b border-[var(--border-subtle)] last:border-b-0"
                        >
                          <th
                            scope="row"
                            class="sticky left-0 z-10 bg-[var(--surface-1)] px-2 py-1.5 text-left text-[12px] font-medium text-[var(--text-primary)]"
                          >
                            {target.label}
                          </th>
                          {ASSIGNABLE_ROLE_IDS.map((columnRole) => {
                            const value = getChannelOverride(state.value, columnRole, target.id);
                            const editable = canEditRole(state.value, role.value, columnRole);
                            const reason = roleEditBlockedReason(state.value, role.value, columnRole);
                            return (
                              <td key={columnRole} class="px-1.5 py-1 align-middle">
                                <select
                                  aria-label={`${target.label} access for ${ROLE_LABELS[columnRole]}`}
                                  value={value}
                                  disabled={!editable}
                                  title={editable ? undefined : reason}
                                  onChange$={(event) => {
                                    const raw = (event.target as HTMLSelectElement).value;
                                    if (raw !== "inherit" && raw !== "allow" && raw !== "deny") return;
                                    applyOverride(columnRole, target, raw);
                                  }}
                                  class={cx(
                                    "h-7 w-full min-w-[86px] rounded-[var(--radius-sm)] border border-[var(--border-subtle)] px-1.5 text-[11.5px] font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-70",
                                    overrideTone[value],
                                    controlRing,
                                  )}
                                >
                                  {OVERRIDE_VALUES.map((option) => (
                                    <option key={option} value={option}>
                                      {OVERRIDE_LABELS[option]}
                                    </option>
                                  ))}
                                </select>
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </PanelCard>

        <ul class="m-0 flex list-none flex-col gap-1 p-0 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
          <li>
            Inherit uses the role's View channels permission. Allow always opens the channel; Deny
            always hides it.
          </li>
          <li>The Owner always has access to every channel and category.</li>
          {adminEditing.value ? (
            <li>
              Only the workspace Owner can edit the Admin role, so the Admin column is locked for
              Admins.
            </li>
          ) : null}
          {!actorCanEdit.value ? (
            <li>
              Previewing {ROLE_LABELS[role.value]}: overrides are read-only
              {roleCan(state.value, role.value, "channels.overrides")
                ? "."
                : " because this role can't manage channel overrides."}
            </li>
          ) : null}
        </ul>
      </section>

      <p class="m-0 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
        Preview only: edits apply to this browser and append entries to the audit log. Nothing is
        sent to a server.
      </p>
    </div>
  );
});
