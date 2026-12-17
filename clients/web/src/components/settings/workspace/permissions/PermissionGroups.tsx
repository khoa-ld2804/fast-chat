import { component$, type QRL } from "@qwik.dev/core";
import { Switch } from "~/components/ui/Switch";
import { cx } from "~/components/ui/cx";
import { mockPermissionGroups } from "~/lib/mock";
import type { PermissionId, PermissionMeta, RoleId } from "~/lib/permissions";
import { ROLE_LABELS } from "~/lib/permissions";
import { PanelCard } from "../shared";

export interface PermissionGroupsProps {
  selectedRole: RoleId;
  permissions: Readonly<Record<PermissionId, boolean>>;
  editable: boolean;
  onToggle$: QRL<(permission: PermissionMeta, next: boolean) => void>;
}

/** Grouped permission switches for the selected role; ownership transfer stays owner-only. */
export const PermissionGroups = component$<PermissionGroupsProps>((props) => (
  <>
    {mockPermissionGroups.map((group) => (
      <PanelCard key={group.id} title={group.label} description={group.description}>
        <ul class="m-0 list-none divide-y divide-[var(--border-subtle)] p-0">
          {group.permissions.map((permission, index) => {
            const isTransfer = permission.id === "workspace.transfer";
            const toggleable = props.editable && !isTransfer;
            const checked =
              isTransfer && props.selectedRole !== "owner"
                ? false
                : props.permissions[permission.id];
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
                  {isTransfer && props.selectedRole !== "owner" ? (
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
                  aria-label={`${permission.label} for ${ROLE_LABELS[props.selectedRole]}`}
                  onChange$={(next) => props.onToggle$(permission, next)}
                />
              </li>
            );
          })}
        </ul>
      </PanelCard>
    ))}
  </>
));
