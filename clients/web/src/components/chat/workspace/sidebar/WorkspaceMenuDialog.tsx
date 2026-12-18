import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Button } from "~/components/ui/Button";
import { Dialog } from "~/components/ui/Dialog";
import { cx } from "~/components/ui/cx";
import type { ChatWorkspace } from "../../primitives";
import type { SettingsSectionId } from "~/preview-settings";

export interface WorkspaceMenuDialogProps {
  workspaces: ChatWorkspace[];
  activeWorkspaceId: string;
  activeWorkspaceName: string;
  onSelectWorkspace$: QRL<(id: string) => void>;
  onCreateWorkspace$: QRL<() => void>;
  onOpenSettings$: QRL<(section?: SettingsSectionId) => void>;
  onClose$: QRL<() => void>;
}

/** Workspace switcher: switch workspace, create one, or jump to workspace settings. */
export const WorkspaceMenuDialog = component$<WorkspaceMenuDialogProps>((props) => {
  return (
    <Dialog
      open={true}
      onOpenChange$={(open) => {
        if (!open) props.onClose$();
      }}
      title="Workspaces"
      description={`You're in ${props.activeWorkspaceName}. Switch workspaces or start a new one.`}
    >
      <div class="flex flex-col gap-3">
        <ul class="m-0 flex max-h-[min(360px,42dvh)] list-none flex-col gap-1 overflow-y-auto p-0">
          {props.workspaces.map((workspace) => {
            const active = workspace.id === props.activeWorkspaceId;
            return (
              <li key={workspace.id}>
                <button
                  type="button"
                  aria-current={active ? "true" : undefined}
                  onClick$={() => {
                    if (!active) props.onSelectWorkspace$(workspace.id);
                    props.onClose$();
                  }}
                  class={cx(
                    "flex w-full min-w-0 items-center gap-3 rounded-[var(--radius-md)] border px-2.5 py-2 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
                    active
                      ? "border-[var(--accent-border)] bg-[var(--accent-soft)]"
                      : "border-[var(--border-subtle)] bg-[var(--surface-0)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-2)]",
                  )}
                >
                  <span
                    aria-hidden="true"
                    class={cx(
                      "flex size-8 shrink-0 items-center justify-center rounded-[9px] font-display text-[13px] font-bold leading-none",
                      active
                        ? "bg-[var(--accent)] text-[var(--text-on-accent)]"
                        : "bg-[var(--surface-2)] text-[var(--text-secondary)]",
                    )}
                  >
                    {workspace.initials}
                  </span>
                  <span class="min-w-0 flex-1">
                    <span class="block truncate text-[12.5px] font-semibold text-[var(--text-primary)]">
                      {workspace.name}
                    </span>
                    <span class="block truncate text-[11px] text-[var(--text-secondary)]">
                      {active ? "Current workspace" : workspace.unread ? "Unread activity" : "Workspace"}
                    </span>
                  </span>
                  {active && <Icon name="check" size={14} class="shrink-0 text-[var(--accent-text)]" />}
                </button>
              </li>
            );
          })}
        </ul>

        <Button
          variant="secondary"
          size="sm"
          fullWidth
          onClick$={() => {
            props.onClose$();
            props.onCreateWorkspace$();
          }}
        >
          <Icon name="plus" size={13} />
          Create workspace
        </Button>

        <div class="flex flex-wrap items-center gap-1.5 border-t border-[var(--border-subtle)] pt-3">
          <Button
            variant="ghost"
            size="sm"
            onClick$={() => {
              props.onClose$();
              props.onOpenSettings$("general");
            }}
          >
            <Icon name="settings" size={13} />
            Workspace settings
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick$={() => {
              props.onClose$();
              props.onOpenSettings$("members");
            }}
          >
            <Icon name="users" size={13} />
            Members
          </Button>
        </div>
      </div>
    </Dialog>
  );
});
