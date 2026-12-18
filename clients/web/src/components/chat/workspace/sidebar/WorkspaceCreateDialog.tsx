import { $, component$, useSignal, type QRL } from "@qwik.dev/core";
import { Button } from "~/components/ui/Button";
import { Dialog } from "~/components/ui/Dialog";
import { Input } from "~/components/ui/Input";
import type { ChatWorkspace } from "../../primitives";

export interface WorkspaceCreateDialogProps {
  workspaces: ChatWorkspace[];
  onCreate$: QRL<(name: string, initials: string) => void>;
  onClose$: QRL<() => void>;
}

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

/** Create-workspace modal: local validation then a mock workspace insert. */
export const WorkspaceCreateDialog = component$<WorkspaceCreateDialogProps>((props) => {
  const name = useSignal("");
  const error = useSignal("");
  const previewInitials = initialsFor(name.value);

  const submit = $(() => {
    const trimmed = name.value.trim().replace(/\s+/g, " ");
    if (trimmed.length < 2) {
      error.value = "Workspace name needs at least 2 characters.";
      return;
    }
    if (trimmed.length > 40) {
      error.value = "Keep the workspace name under 40 characters.";
      return;
    }
    const duplicate = props.workspaces.some(
      (workspace) => workspace.name.toLowerCase() === trimmed.toLowerCase(),
    );
    if (duplicate) {
      error.value = "You already belong to a workspace with that name.";
      return;
    }
    props.onCreate$(trimmed, previewInitials || trimmed.slice(0, 1).toUpperCase());
  });

  return (
    <Dialog
      open={true}
      onOpenChange$={(open) => {
        if (!open) props.onClose$();
      }}
      title="Create a workspace"
      description="Workspaces group channels, direct messages and members. Everything here stays local to this browser."
    >
      <form
        class="flex flex-col gap-4"
        preventdefault:submit
        onSubmit$={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div class="flex items-center gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3 py-2.5">
          <span
            aria-hidden="true"
            class="grid size-9 shrink-0 place-items-center rounded-[10px] bg-[var(--accent)] font-display text-[14px] font-bold leading-none text-[var(--text-on-accent)]"
          >
            {previewInitials || "?"}
          </span>
          <span class="min-w-0 flex-1">
            <span class="block truncate text-[12.5px] font-semibold text-[var(--text-primary)]">
              {name.value.trim() || "New workspace"}
            </span>
            <span class="block truncate text-[11px] text-[var(--text-secondary)]">
              Starts with the channels and people you already have in this browser.
            </span>
          </span>
        </div>
        <Input
          label="Workspace name"
          placeholder="e.g. Product Studio"
          value={name.value}
          maxLength={40}
          required
          invalid={!!error.value}
          error={error.value || undefined}
          hint={error.value ? undefined : "2–40 characters. You can rename it later in Workspace settings."}
          onValue$={(value) => {
            name.value = value;
            error.value = "";
          }}
        />
        <div class="flex items-center justify-end gap-2 pt-1 max-sm:flex-col-reverse max-sm:items-stretch">
          <Button variant="ghost" size="sm" onClick$={() => props.onClose$()}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="sm">
            Create workspace
          </Button>
        </div>
      </form>
    </Dialog>
  );
});
