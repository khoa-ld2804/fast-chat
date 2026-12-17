import { Fragment, component$, useComputed$, type QRL } from "@qwik.dev/core";
import { Icon, type IconName } from "~/components/Icon";
import { cx } from "~/components/ui/cx";
import { mockOverrideTargets } from "~/lib/mock";
import {
  ASSIGNABLE_ROLE_IDS,
  OVERRIDE_LABELS,
  OVERRIDE_VALUES,
  ROLE_LABELS,
  canEditRole,
  canManagePermissions,
  getChannelOverride,
  roleCan,
  roleEditBlockedReason,
  type ChannelOverrideTarget,
  type OverrideValue,
  type RoleId,
  type WorkspaceState,
} from "~/lib/permissions";
import { PanelCard, controlRing } from "../shared";

const OVERRIDE_GROUPS: readonly {
  kind: ChannelOverrideTarget["kind"];
  label: string;
  icon: IconName;
}[] = [
  { kind: "channel", label: "Text channels", icon: "hash" },
  { kind: "voice", label: "Voice rooms", icon: "volume-2" },
  { kind: "category", label: "Categories", icon: "list-filter" },
];

/** Targets grouped once at module init; empty groups are dropped. */
const OVERRIDE_SECTIONS = OVERRIDE_GROUPS.map((group) => ({
  ...group,
  targets: mockOverrideTargets.filter((target) => target.kind === group.kind),
})).filter((group) => group.targets.length > 0);

const overrideTone: Record<OverrideValue, string> = {
  inherit: "bg-[var(--surface-2)] text-[var(--text-secondary)]",
  allow: "bg-[var(--success-soft)] text-[var(--success)]",
  deny: "bg-[var(--danger-soft)] text-[var(--danger)]",
};

export interface OverrideMatrixProps {
  state: WorkspaceState;
  actorRole: RoleId;
  onApply$: QRL<(targetRole: RoleId, target: ChannelOverrideTarget, value: OverrideValue) => void>;
}

/** Role × channel/category override matrix; editability computed once per column. */
export const OverrideMatrix = component$<OverrideMatrixProps>((props) => {
  const columns = useComputed$(() =>
    ASSIGNABLE_ROLE_IDS.map((columnRole) => ({
      role: columnRole,
      editable: canEditRole(props.state, props.actorRole, columnRole),
      reason: roleEditBlockedReason(props.state, props.actorRole, columnRole),
    })),
  );
  const actorCanEdit = useComputed$(() => canManagePermissions(props.state, props.actorRole));
  const adminEditing = useComputed$(
    () => props.actorRole === "admin" && actorCanEdit.value,
  );
  const canManageOverrides = useComputed$(
    () => roleCan(props.state, props.actorRole, "channels.overrides"),
  );

  return (
    <section class="flex flex-col gap-3" aria-labelledby="channel-overrides-heading">
      <div>
        <h3
          id="channel-overrides-heading"
          class="m-0 font-display text-[16px] leading-tight font-bold tracking-[-0.02em] text-[var(--text-primary)]"
        >
          Channel overrides
        </h3>
        <p class="mt-1 max-w-[64ch] text-[12px] leading-relaxed text-[var(--text-secondary)]">
          Fine-tune who can open a channel or category. Inherit follows the role's “View channels”
          permission, Allow opens it even when that permission is off, and Deny hides it.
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
                {columns.value.map((column) => (
                  <th
                    key={column.role}
                    scope="col"
                    class="px-1.5 py-2 text-[11.5px] font-semibold text-[var(--text-secondary)]"
                  >
                    <span
                      class="inline-flex items-center gap-1"
                      title={column.editable ? undefined : column.reason}
                    >
                      {ROLE_LABELS[column.role]}
                      {!column.editable ? (
                        <Icon
                          name="lock"
                          size={11}
                          class="shrink-0 text-[var(--text-tertiary)]"
                        />
                      ) : null}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {OVERRIDE_SECTIONS.map((group) => (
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
                  {group.targets.map((target) => (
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
                      {columns.value.map((column) => {
                        const value = getChannelOverride(props.state, column.role, target.id);
                        return (
                          <td key={column.role} class="px-1.5 py-1 align-middle">
                            <select
                              aria-label={`${target.label} access for ${ROLE_LABELS[column.role]}`}
                              value={value}
                              disabled={!column.editable}
                              title={column.editable ? undefined : column.reason}
                              onChange$={(event) => {
                                const raw = (event.target as HTMLSelectElement).value;
                                if (raw !== "inherit" && raw !== "allow" && raw !== "deny") return;
                                props.onApply$(column.role, target, raw);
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
              ))}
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
            Previewing {ROLE_LABELS[props.actorRole]}: overrides are read-only
            {canManageOverrides.value
              ? "."
              : " because this role can't manage channel overrides."}
          </li>
        ) : null}
      </ul>
    </section>
  );
});
