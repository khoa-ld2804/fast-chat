/* Project settings dialog: General, Members, Archive / Delete. */
import { $, component$ } from "@qwik.dev/core";
import type { QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Button } from "~/components/ui/Button";
import { Dialog } from "~/components/ui/Dialog";
import { cx } from "~/components/ui/cx";
import type {
  CallerPermissions,
  Project,
  ProjectMember,
  ProjectRole,
} from "~/core/projects/types.ts";
import { roleLabel, visibilityLabel } from "./ui";
import type { SubmitResult } from "./Dialogs";
import { useSignal } from "@qwik.dev/core";

export interface ProjectSettingsDialogProps {
  project: Project;
  permissions: CallerPermissions;
  members: ProjectMember[];
  viewerId: string;
  offline?: boolean;
  onClose$: QRL<() => void>;
  onSaveGeneral$: QRL<
    (
      patch: { name?: string; descriptionMarkdown?: string; visibility?: "workspace" | "private"; leadId?: string },
      baseVersion: number,
    ) => Promise<SubmitResult>
  >;
  onArchive$: QRL<(archive: boolean) => Promise<SubmitResult>>;
  onDelete$: QRL<(confirmKey: string) => Promise<SubmitResult>>;
  onSetMember$: QRL<(userId: string, role: "viewer" | "editor" | "lead") => Promise<SubmitResult>>;
  onRemoveMember$: QRL<(userId: string) => Promise<SubmitResult>>;
  onBackToProjects$: QRL<() => void>;
}

type SettingsTab = "general" | "members" | "danger";

export const ProjectSettingsDialog = component$<ProjectSettingsDialogProps>((props) => {
  const tab = useSignal<SettingsTab>("general");
  const name = useSignal(props.project.name);
  const description = useSignal(props.project.descriptionMarkdown ?? "");
  const visibility = useSignal<"workspace" | "private">(props.project.visibility);
  const leadId = useSignal(props.project.leadId);
  const saving = useSignal(false);
  const error = useSignal("");
  const saved = useSignal("");

  const newMemberId = useSignal("");
  const newMemberRole = useSignal<"viewer" | "editor" | "lead">("editor");
  const memberBusy = useSignal<string | null>(null);

  const confirmKey = useSignal("");
  const deleteBusy = useSignal(false);

  const canManage = props.permissions.manageProject;
  const canManageMembers = props.permissions.manageMembers;
  const canDelete = props.permissions.deleteProject;
  const archived = props.project.status === "archived";
  const leads = props.members.filter((m) => m.role === "lead");

  const saveGeneral = $(async () => {
    if (saving.value || !canManage) return;
    const clean = name.value.trim();
    if (!clean) {
      error.value = "Project name is required";
      return;
    }
    error.value = "";
    saved.value = "";
    saving.value = true;
    const result = await props.onSaveGeneral$(
      {
        name: clean,
        descriptionMarkdown: description.value,
        visibility: visibility.value,
        leadId: leadId.value || undefined,
      },
      props.project.version,
    );
    saving.value = false;
    if (!result.ok) {
      error.value = result.message ?? "Couldn't save the project.";
      return;
    }
    saved.value = "Saved";
  });

  const toggleArchive = $(async () => {
    if (!canManage) return;
    memberBusy.value = "__archive";
    const result = await props.onArchive$(!archived);
    memberBusy.value = null;
    if (!result.ok) error.value = result.message ?? "Couldn't update the project.";
    else props.onClose$();
  });

  const deleteProject = $(async () => {
    if (deleteBusy.value || !canDelete) return;
    if (confirmKey.value.trim().toUpperCase() !== props.project.key) {
      error.value = `Type ${props.project.key} to confirm deletion`;
      return;
    }
    error.value = "";
    deleteBusy.value = true;
    const result = await props.onDelete$(confirmKey.value.trim());
    deleteBusy.value = false;
    if (!result.ok) {
      error.value = result.message ?? "Couldn't delete the project.";
      return;
    }
    props.onClose$();
  });

  const setMember = $(async (userId: string, role: "viewer" | "editor" | "lead") => {
    if (!canManageMembers) return;
    memberBusy.value = userId;
    error.value = "";
    const result = await props.onSetMember$(userId, role);
    memberBusy.value = null;
    if (!result.ok) error.value = result.message ?? "Couldn't update the member.";
  });

  const removeMember = $(async (userId: string) => {
    if (!canManageMembers) return;
    memberBusy.value = userId;
    error.value = "";
    const result = await props.onRemoveMember$(userId);
    memberBusy.value = null;
    if (!result.ok) error.value = result.message ?? "Couldn't remove the member.";
  });

  const addMember = $(async () => {
    const userId = newMemberId.value.trim();
    if (!userId || !canManageMembers) return;
    if (props.members.some((m) => m.userId === userId || m.handle === userId)) {
      error.value = "That person is already a member.";
      return;
    }
    await setMember(userId, newMemberRole.value);
    newMemberId.value = "";
  });

  const tabs: { id: SettingsTab; label: string; icon: "settings" | "users" | "archive" }[] = [
    { id: "general", label: "General", icon: "settings" },
    { id: "members", label: "Members", icon: "users" },
    { id: "danger", label: "Archive / Delete", icon: "archive" },
  ];

  return (
    <Dialog
      open={true}
      onOpenChange$={(open) => {
        if (!open) props.onClose$();
      }}
      title={`${props.project.key} · Project settings`}
      description="Manage project details, members, and lifecycle."
      size="lg"
    >
      <div class="flex flex-col gap-4">
        <div role="tablist" aria-label="Project settings sections" class="flex flex-wrap items-center gap-1 border-b border-[var(--border-subtle)] pb-2">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab.value === item.id}
              onClick$={() => {
                tab.value = item.id;
                error.value = "";
                saved.value = "";
              }}
              class={cx(
                "inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 text-[12.5px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
                tab.value === item.id
                  ? "bg-[var(--surface-2)] text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
              )}
            >
              <Icon name={item.icon} size={13} />
              {item.label}
            </button>
          ))}
        </div>

        {error.value ? (
          <p role="alert" class="rounded-[var(--radius-sm)] bg-[var(--danger-soft)] px-3 py-2 text-[12.5px] text-[var(--text-primary)]">
            {error.value}
          </p>
        ) : null}

        {tab.value === "general" ? (
          <div class="flex flex-col gap-3.5">
            <div class="flex flex-col gap-1.5">
              <label for="pm-settings-name" class="text-[12.5px] leading-none font-medium text-[var(--text-primary)]">
                Name
              </label>
              <input
                id="pm-settings-name"
                type="text"
                value={name.value}
                maxLength={80}
                disabled={!canManage || saving.value}
                onInput$={(event) => (name.value = (event.target as HTMLInputElement).value)}
                class="h-9 w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 text-[13px] text-[var(--text-primary)] focus:border-[var(--accent-border)] focus:outline-none disabled:opacity-60"
              />
            </div>
            <div class="flex flex-col gap-1.5">
              <label for="pm-settings-desc" class="text-[12.5px] leading-none font-medium text-[var(--text-primary)]">
                Description
              </label>
              <textarea
                id="pm-settings-desc"
                rows={3}
                value={description.value}
                disabled={!canManage || saving.value}
                onInput$={(event) => (description.value = (event.target as HTMLTextAreaElement).value)}
                class="w-full resize-y rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2 text-[13px] leading-relaxed text-[var(--text-primary)] focus:border-[var(--accent-border)] focus:outline-none disabled:opacity-60"
              />
            </div>
            <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div class="flex flex-col gap-1.5">
                <span class="text-[12.5px] font-medium text-[var(--text-primary)]">Visibility</span>
                <div
                  role="radiogroup"
                  aria-label="Project visibility"
                  class="grid grid-cols-2 gap-1 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-2)] p-1"
                >
                  {(["workspace", "private"] as const).map((option) => {
                    const active = visibility.value === option;
                    return (
                      <button
                        key={option}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        disabled={!canManage}
                        onClick$={() => (visibility.value = option)}
                        class={cx(
                          "inline-flex h-8 items-center justify-center rounded-[var(--radius-sm)] text-[12px] font-medium disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
                          active
                            ? "bg-[var(--accent)] text-[var(--text-on-accent)]"
                            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                        )}
                      >
                        {option === "workspace" ? visibilityLabel({ visibility: "workspace" }) : visibilityLabel({ visibility: "private" })}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div class="flex flex-col gap-1.5">
                <span class="text-[12.5px] font-medium text-[var(--text-primary)]">Lead</span>
                <select
                  value={leadId.value}
                  aria-label="Project lead"
                  disabled={!canManage || leads.length === 0}
                  onChange$={(event) => (leadId.value = (event.target as HTMLSelectElement).value)}
                  class="h-9 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 text-[12.5px] text-[var(--text-primary)] focus:border-[var(--accent-border)] focus:outline-none disabled:opacity-60"
                >
                  {(leads.length > 0 ? props.members : props.members.map((m) => ({ ...m, role: m.role }))).map((member) => (
                    <option key={member.userId} value={member.userId} selected={member.userId === leadId.value}>
                      {(member.displayName || member.handle || member.userId) + ` · ${roleLabel(member.role)}`}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div class="flex items-center justify-end gap-2 pt-1">
              {saved.value ? (
                <span role="status" class="mr-auto text-[12px] text-[var(--success)]">
                  {saved.value}
                </span>
              ) : null}
              {!canManage ? (
                <span class="mr-auto text-[11.5px] text-[var(--text-tertiary)]">You don't have permission to edit settings.</span>
              ) : null}
              <Button size="sm" variant="secondary" onClick$={() => props.onClose$()}>
                Close
              </Button>
              <Button size="sm" loading={saving.value} disabled={!canManage || saving.value} onClick$={() => saveGeneral()}>
                Save changes
              </Button>
            </div>
          </div>
        ) : null}

        {tab.value === "members" ? (
          <div class="flex flex-col gap-3">
            <ul class="flex flex-col gap-1">
              {props.members.map((member) => {
                const label = member.displayName || member.handle || member.userId;
                const busy = memberBusy.value === member.userId;
                const isSelf = member.userId === props.viewerId;
                return (
                  <li
                    key={member.userId}
                    class="flex flex-wrap items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-1)] px-2.5 py-2"
                  >
                    <span class="grid size-7 shrink-0 place-items-center rounded-full bg-[var(--surface-3)] font-mono text-[10px] font-semibold text-[var(--text-secondary)]">
                      {label.slice(0, 2).toUpperCase()}
                    </span>
                    <span class="min-w-0 flex-1">
                      <span class="block truncate text-[12.5px] font-medium text-[var(--text-primary)]">
                        {label}
                        {isSelf ? " (you)" : ""}
                      </span>
                      {member.handle ? (
                        <span class="block truncate text-[11px] text-[var(--text-tertiary)]">@{member.handle}</span>
                      ) : null}
                    </span>
                    <select
                      aria-label={`Role for ${label}`}
                      value={member.role}
                      disabled={!canManageMembers || busy}
                      onChange$={(event) =>
                        setMember(member.userId, (event.target as HTMLSelectElement).value as "viewer" | "editor" | "lead")
                      }
                      class="h-8 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 text-[12px] text-[var(--text-primary)] focus:border-[var(--accent-border)] focus:outline-none disabled:opacity-60"
                    >
                      {(["lead", "editor", "viewer"] as ProjectRole[]).map((role) => (
                        <option key={role} value={role} selected={role === member.role}>
                          {roleLabel(role)}
                        </option>
                      ))}
                    </select>
                    {canManageMembers && !isSelf ? (
                      <button
                        type="button"
                        aria-label={`Remove ${label}`}
                        disabled={busy}
                        onClick$={() => removeMember(member.userId)}
                        class="inline-flex size-7 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:opacity-40"
                      >
                        <Icon name="x" size={13} />
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
            {canManageMembers ? (
              <div class="flex flex-wrap items-end gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] p-2.5">
                <label class="flex min-w-[180px] flex-1 flex-col gap-1 text-[11.5px] text-[var(--text-tertiary)]">
                  Add member (user ID or @handle)
                  <input
                    type="text"
                    value={newMemberId.value}
                    placeholder="e.g. maya"
                    onInput$={(event) => (newMemberId.value = (event.target as HTMLInputElement).value)}
                    onKeyDown$={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        void addMember();
                      }
                    }}
                    class="h-8 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 text-[12.5px] text-[var(--text-primary)] focus:border-[var(--accent-border)] focus:outline-none"
                  />
                </label>
                <label class="flex flex-col gap-1 text-[11.5px] text-[var(--text-tertiary)]">
                  Role
                  <select
                    value={newMemberRole.value}
                    onChange$={(event) =>
                      (newMemberRole.value = (event.target as HTMLSelectElement).value as "viewer" | "editor" | "lead")
                    }
                    class="h-8 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 text-[12px] text-[var(--text-primary)] focus:border-[var(--accent-border)] focus:outline-none"
                  >
                    <option value="editor" selected={newMemberRole.value === "editor"}>Editor</option>
                    <option value="viewer" selected={newMemberRole.value === "viewer"}>Viewer</option>
                    <option value="lead" selected={newMemberRole.value === "lead"}>Lead</option>
                  </select>
                </label>
                <Button size="sm" variant="secondary" onClick$={() => addMember()}>
                  Add member
                </Button>
              </div>
            ) : null}
            <div class="flex justify-end">
              <Button size="sm" variant="secondary" onClick$={() => props.onClose$()}>
                Close
              </Button>
            </div>
          </div>
        ) : null}

        {tab.value === "danger" ? (
          <div class="flex flex-col gap-4">
            <section class="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-3.5">
              <h3 class="text-[13px] font-semibold text-[var(--text-primary)]">
                {archived ? "Unarchive project" : "Archive project"}
              </h3>
              <p class="mt-1 text-[12px] leading-relaxed text-[var(--text-secondary)]">
                {archived
                  ? "Restore this project so members can edit tasks again."
                  : "Archived projects are read-only. You can unarchive them any time."}
              </p>
              <div class="mt-2.5 flex items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!canManage || memberBusy.value === "__archive"}
                  loading={memberBusy.value === "__archive"}
                  onClick$={() => toggleArchive()}
                >
                  <Icon name="archive" size={13} />
                  {archived ? "Unarchive" : "Archive"}
                </Button>
                <Button size="sm" variant="ghost" onClick$={() => props.onBackToProjects$()}>
                  Back to Projects
                </Button>
              </div>
            </section>

            <section class="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-3.5">
              <h3 class="text-[13px] font-semibold text-[var(--danger)]">Delete project</h3>
              <p class="mt-1 text-[12px] leading-relaxed text-[var(--text-secondary)]">
                Deleting removes the project from every member's list. Type the project key{" "}
                <span class="font-mono font-semibold text-[var(--text-primary)]">{props.project.key}</span>{" "}
                to confirm.
              </p>
              {canDelete ? (
                <div class="mt-2.5 flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={confirmKey.value}
                    aria-label="Confirm project key"
                    placeholder={props.project.key}
                    maxLength={6}
                    onInput$={(event) => (confirmKey.value = (event.target as HTMLInputElement).value)}
                    class="h-8 w-[120px] rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 font-mono text-[12px] text-[var(--text-primary)] focus:border-[var(--danger)] focus:outline-none"
                  />
                  <Button
                    size="sm"
                    variant="danger"
                    loading={deleteBusy.value}
                    disabled={
                      deleteBusy.value ||
                      confirmKey.value.trim().toUpperCase() !== props.project.key
                    }
                    onClick$={() => deleteProject()}
                  >
                    Delete project
                  </Button>
                </div>
              ) : (
                <p class="mt-2 text-[11.5px] text-[var(--text-tertiary)]">
                  Only the project lead or a workspace admin can delete this project.
                </p>
              )}
            </section>
            <div class="flex justify-end">
              <Button size="sm" variant="secondary" onClick$={() => props.onClose$()}>
                Close
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </Dialog>
  );
});
