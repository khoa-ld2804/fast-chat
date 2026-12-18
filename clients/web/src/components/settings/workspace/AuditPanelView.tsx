import { component$, useComputed$ } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Avatar } from "~/components/chat/primitives";
import { Badge, type BadgeTone } from "~/components/ui/Badge";
import { cx } from "~/components/ui/cx";
import {
  ROLE_LABELS,
  canViewAudit,
  type AuditKind,
  type RoleId,
  type WorkspaceState,
} from "~/core/permissions";
import { PanelCard, PanelHeader, PanelNotice } from "./shared";

const KIND_META: Record<AuditKind, { label: string; tone: BadgeTone }> = {
  workspace: { label: "Workspace", tone: "neutral" },
  role: { label: "Role", tone: "accent" },
  permission: { label: "Permission", tone: "accent" },
  override: { label: "Override", tone: "warning" },
  member: { label: "Member", tone: "success" },
  ownership: { label: "Ownership", tone: "warning" },
  danger: { label: "Danger", tone: "danger" },
};

export interface AuditPanelViewProps {
  class?: string;
  state: WorkspaceState;
  role: RoleId;
}

/** Live audit trail of workspace changes, newest first. */
export const AuditPanelView = component$<AuditPanelViewProps>((props) => {
  const canView = useComputed$(() => canViewAudit(props.state, props.role));
  const entries = useComputed$(() => props.state.audit);

  return (
    <div class={cx("flex flex-col gap-5", props.class)}>
      <PanelHeader
        title="Audit log"
        description="Every role, permission, member and workspace change made in this preview, newest first. New entries appear here right away."
        meta={
          canView.value
            ? `${entries.value.length} ${entries.value.length === 1 ? "event" : "events"}`
            : undefined
        }
      />

      {!canView.value ? (
        <PanelNotice
          tone="locked"
          title={`Audit log is restricted for ${ROLE_LABELS[props.role]}`}
          message="This preview role doesn't have the “View audit log” permission. Switch to Owner, Admin or Moderator, or turn the permission on in Roles and permissions to preview it."
        />
      ) : entries.value.length === 0 ? (
        <PanelCard>
          <div class="flex flex-col items-center gap-2 px-4 py-8 text-center">
            <Icon name="list-filter" size={20} class="text-[var(--text-tertiary)]" />
            <p class="m-0 font-display text-[14px] font-bold text-[var(--text-primary)]">
              No activity yet
            </p>
            <p class="m-0 max-w-[42ch] text-[12px] leading-relaxed text-[var(--text-secondary)]">
              Changes to workspace details, roles, permissions, overrides or members will show up
              here automatically.
            </p>
          </div>
        </PanelCard>
      ) : (
        <PanelCard class="overflow-hidden">
          <ol class="m-0 list-none divide-y divide-[var(--border-subtle)] p-0">
            {entries.value.map((entry) => {
              const meta = KIND_META[entry.kind] ?? { label: "Activity", tone: "neutral" as const };
              return (
                <li key={entry.id} class="flex items-start gap-3 px-4 py-3">
                  <Avatar name={entry.actor} size={28} class="mt-0.5" />
                  <div class="min-w-0 flex-1">
                    <p class="m-0 text-[12.5px] leading-snug text-[var(--text-primary)]">
                      <span class="font-semibold">{entry.actor}</span>{" "}
                      <span class="text-[var(--text-secondary)]">{entry.action}</span>
                    </p>
                    {entry.target ? (
                      <p class="m-0 mt-0.5 text-[12px] leading-snug break-words text-[var(--text-secondary)]">
                        {entry.target}
                      </p>
                    ) : null}
                    <div class="mt-1.5 flex flex-wrap items-center gap-2">
                      <Badge tone={meta.tone}>{meta.label}</Badge>
                      <span class="font-mono text-[10.5px] text-[var(--text-tertiary)]">
                        {entry.at}
                      </span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </PanelCard>
      )}

      <p class="m-0 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
        Preview only: the log is stored in this browser and resets when workspace preview data is
        reset.
      </p>
    </div>
  );
});
