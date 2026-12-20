/* Create project, quick-create task, and section add/rename/delete dialogs. */
import { $, component$, useSignal, useVisibleTask$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Button } from "~/components/ui/Button";
import { Dialog } from "~/components/ui/Dialog";
import { Input } from "~/components/ui/Input";
import { cx } from "~/components/ui/cx";
import type { Label, ProjectMember, ProjectSection, SectionKind, TaskPriority } from "~/core/projects/types.ts";
import { PRIORITY_OPTIONS, priorityMeta, sectionKindMeta, utf8Bytes } from "./ui";
import type { CreateTaskDraft } from "./types";

export type SubmitResult = { ok: boolean; field?: string; message?: string };

/* ---------------- Create project ---------------- */

export interface CreateProjectDialogProps {
  existingKeys?: string[];
  offline?: boolean;
  onClose$: QRL<() => void>;
  onCreate$: QRL<
    (input: {
      name: string;
      key?: string;
      descriptionMarkdown?: string;
      visibility: "workspace" | "private";
    }) => Promise<SubmitResult>
  >;
}

function projectKeyPreview(name: string, manualKey: string, keyEdited: boolean): string {
  if (keyEdited) return manualKey.trim().toUpperCase();
  const ascii = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  const letters = ascii.replace(/^[^A-Z]+/, "");
  return letters.slice(0, 3) || "";
}

function validateCreateProject(input: {
  name: string;
  key: string;
  keyEdited: boolean;
  description: string;
  existingKeys: string[];
}): SubmitResult | null {
  const cleanName = input.name.trim();
  if (!cleanName) return { ok: false, field: "name", message: "Project name is required" };
  if (Array.from(cleanName).length > 80) {
    return { ok: false, field: "name", message: "Project name must be 1–80 characters" };
  }
  const derived = projectKeyPreview(cleanName, input.key, input.keyEdited);
  if (!/^[A-Z][A-Z0-9]{1,5}$/.test(derived)) {
    return {
      ok: false,
      field: "key",
      message: "Project key must be 2–6 characters: A–Z, then A–Z or 0–9",
    };
  }
  if (input.existingKeys.some((k) => k.toUpperCase() === derived)) {
    return { ok: false, field: "key", message: "That key is already used in this workspace" };
  }
  if (utf8Bytes(input.description) > 4000) {
    return { ok: false, field: "description", message: "Description exceeds 4,000 bytes" };
  }
  return null;
}

export const CreateProjectDialog = component$<CreateProjectDialogProps>((props) => {
  const name = useSignal("");
  const key = useSignal("");
  const keyEdited = useSignal(false);
  const description = useSignal("");
  const visibility = useSignal<"workspace" | "private">("workspace");
  const submitting = useSignal(false);
  const error = useSignal("");
  const fieldError = useSignal<{ field: string; message: string } | null>(null);

  const submit = $(async () => {
    if (submitting.value) return;
    const invalid = validateCreateProject({
      name: name.value,
      key: key.value,
      keyEdited: keyEdited.value,
      description: description.value,
      existingKeys: props.existingKeys ?? [],
    });
    if (invalid) {
      fieldError.value = { field: invalid.field ?? "name", message: invalid.message ?? "Invalid input" };
      return;
    }
    fieldError.value = null;
    error.value = "";
    submitting.value = true;
    const cleanName = name.value.trim();
    const derived = projectKeyPreview(cleanName, key.value, keyEdited.value);
    const result = await props.onCreate$({
      name: cleanName,
      key: derived,
      descriptionMarkdown: description.value,
      visibility: visibility.value,
    });
    submitting.value = false;
    if (!result.ok) {
      if (result.field) {
        fieldError.value = { field: result.field, message: result.message ?? "Invalid input" };
      } else {
        error.value = result.message ?? "Couldn't create the project. Try again.";
      }
      return;
    }
    props.onClose$();
  });

  return (
    <Dialog
      open={true}
      onOpenChange$={(open) => {
        if (!open) props.onClose$();
      }}
      title="Create project"
      description="Projects keep tasks, sections, and labels close to the conversations that create them."
      size="md"
    >
      <form
        class="flex flex-col gap-4"
        preventdefault:submit
        onSubmit$={(event) => {
          event.preventDefault();
          void submit();
        }}
        onKeyDown$={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
            event.preventDefault();
            void submit();
          }
        }}
      >
        {error.value ? (
          <p role="alert" class="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--danger-soft)] px-3 py-2 text-[12.5px] text-[var(--text-primary)]">
            {error.value}
          </p>
        ) : null}
        <Input
          label="Name"
          placeholder="Website Refresh"
          value={name.value}
          maxLength={80}
          disabled={submitting.value}
          invalid={fieldError.value?.field === "name"}
          error={fieldError.value?.field === "name" ? fieldError.value.message : undefined}
          onValue$={(value) => {
            name.value = value;
            if (!keyEdited.value) key.value = projectKeyPreview(value, "", false);
          }}
        />
        <Input
          label="Key"
          placeholder="WEB"
          value={keyEdited.value ? key.value : projectKeyPreview(name.value, "", false)}
          maxLength={6}
          disabled={submitting.value}
          hint="Used for task IDs like WEB-12 (immutable after create)"
          invalid={fieldError.value?.field === "key"}
          error={fieldError.value?.field === "key" ? fieldError.value.message : undefined}
          onValue$={(value) => {
            keyEdited.value = true;
            key.value = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
          }}
        />
        <div class="flex flex-col gap-1.5">
          <label for="pm-create-project-desc" class="text-[12.5px] leading-none font-medium text-[var(--text-primary)]">
            Description <span class="font-normal text-[var(--text-tertiary)]">(optional Markdown)</span>
          </label>
          <textarea
            id="pm-create-project-desc"
            rows={3}
            value={description.value}
            placeholder="What is this project about?"
            disabled={submitting.value}
            onInput$={(event) => (description.value = (event.target as HTMLTextAreaElement).value)}
            class="w-full resize-y rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2 text-[13px] leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent-border)] focus:outline-none"
          />
          {fieldError.value?.field === "description" ? (
            <p role="alert" class="text-[11.5px] text-[var(--danger)]">
              {fieldError.value.message}
            </p>
          ) : null}
        </div>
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
                  onClick$={() => (visibility.value = option)}
                  class={cx(
                    "inline-flex h-8 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] text-[12px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
                    active
                      ? "bg-[var(--accent)] text-[var(--text-on-accent)]"
                      : "text-[var(--text-secondary)] hover:bg-[var(--surface-1)] hover:text-[var(--text-primary)]",
                  )}
                >
                  {option === "workspace" ? (
                    "Workspace"
                  ) : (
                    <>
                      <Icon name="lock" size={12} />
                      Private
                    </>
                  )}
                </button>
              );
            })}
          </div>
          <p class="text-[11.5px] text-[var(--text-secondary)]">
            {visibility.value === "workspace"
              ? "Everyone in this workspace can view and join."
              : "Only invited members and workspace admins can view this project."}
          </p>
        </div>
        <div class="flex items-center justify-end gap-2 pt-1">
          <Button size="sm" variant="secondary" disabled={submitting.value} onClick$={() => props.onClose$()}>
            Cancel
          </Button>
          <Button size="sm" type="submit" loading={submitting.value} disabled={submitting.value || props.offline === true}>
            Create project
          </Button>
        </div>
        {props.offline ? (
          <p class="text-right text-[11.5px] text-[var(--text-tertiary)]">Needs connection</p>
        ) : null}
      </form>
    </Dialog>
  );
});

/* ---------------- Quick create task ---------------- */

export interface QuickCreateDialogProps {
  sections: ProjectSection[];
  members: ProjectMember[];
  labels: Label[];
  initialSectionId?: string;
  defaultOpen?: boolean;
  offline?: boolean;
  viewerId?: string;
  onClose$: QRL<() => void>;
  onSubmit$: QRL<(draft: CreateTaskDraft) => Promise<SubmitResult>>;
}

export const QuickCreateDialog = component$<QuickCreateDialogProps>((props) => {
  const title = useSignal("");
  const sectionId = useSignal(
    props.initialSectionId ?? props.sections.find((s) => s.kind === "todo")?.id ?? props.sections[0]?.id ?? "",
  );
  const assigneeId = useSignal("");
  const priority = useSignal<TaskPriority>("none");
  const dueDate = useSignal("");
  const labelIds = useSignal<string[]>([]);
  const description = useSignal("");
  const expanded = useSignal(false);
  const submitting = useSignal(false);
  const error = useSignal("");
  const titleError = useSignal("");

  const submit = $(async (openAfter: boolean) => {
    if (submitting.value) return;
    const clean = title.value.trim();
    if (!clean) {
      titleError.value = "Task title is required";
      return;
    }
    titleError.value = "";
    error.value = "";
    submitting.value = true;
    const result = await props.onSubmit$({
      title: clean,
      sectionId: sectionId.value || undefined,
      assigneeId: assigneeId.value || null,
      priority: priority.value,
      dueDate: dueDate.value || null,
      labelIds: labelIds.value,
      descriptionMarkdown: description.value.trim() ? description.value : undefined,
      open: openAfter,
    });
    submitting.value = false;
    if (!result.ok) {
      error.value = result.message ?? "Couldn't create the task. Try again.";
      return;
    }
    props.onClose$();
  });

  return (
    <Dialog
      open={true}
      onOpenChange$={(open) => {
        if (!open) props.onClose$();
      }}
      title="New task"
      description="Create a task in this project. Press Ctrl/⌘+Enter to create, Shift+Enter to create and open."
      size="md"
    >
      <form
        class="flex flex-col gap-3.5"
        preventdefault:submit
        onSubmit$={(event) => {
          event.preventDefault();
          void submit(false);
        }}
      >
        {error.value ? (
          <p role="alert" class="rounded-[var(--radius-sm)] bg-[var(--danger-soft)] px-3 py-2 text-[12.5px] text-[var(--text-primary)]">
            {error.value}
          </p>
        ) : null}
        <div class="flex flex-col gap-1.5">
          <label for="pm-quick-title" class="text-[12.5px] leading-none font-medium text-[var(--text-primary)]">
            Title
          </label>
          <input
            id="pm-quick-title"
            type="text"
            value={title.value}
            maxLength={200}
            aria-invalid={titleError.value ? "true" : undefined}
            aria-describedby={titleError.value ? "pm-quick-title-error" : undefined}
            placeholder="What needs to be done?"
            autoFocus
            disabled={submitting.value}
            onInput$={(event) => {
              title.value = (event.target as HTMLInputElement).value;
              titleError.value = "";
            }}
            onKeyDown$={(event) => {
              if (event.key === "Enter" && event.shiftKey && !event.metaKey && !event.ctrlKey) {
                event.preventDefault();
                void submit(true);
              } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                void submit(false);
              } else if (event.key === "ArrowDown" && !expanded.value && title.value.trim()) {
                event.preventDefault();
                expanded.value = true;
              }
            }}
            class="h-9 w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent-border)] focus:outline-none"
          />
          {titleError.value ? (
            <p id="pm-quick-title-error" role="alert" class="text-[11.5px] text-[var(--danger)]">
              {titleError.value}
            </p>
          ) : null}
        </div>

        <div class="grid grid-cols-2 gap-2.5">
          <label class="flex flex-col gap-1 text-[11.5px] text-[var(--text-tertiary)]">
            Section
            <select
              value={sectionId.value}
              onChange$={(event) => (sectionId.value = (event.target as HTMLSelectElement).value)}
              class="h-8 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 text-[12.5px] text-[var(--text-primary)] focus:border-[var(--accent-border)] focus:outline-none"
            >
              {props.sections.map((section) => (
                <option key={section.id} value={section.id} selected={section.id === sectionId.value}>
                  {section.name}
                </option>
              ))}
            </select>
          </label>
          <label class="flex flex-col gap-1 text-[11.5px] text-[var(--text-tertiary)]">
            Assignee
            <select
              value={assigneeId.value}
              onChange$={(event) => (assigneeId.value = (event.target as HTMLSelectElement).value)}
              class="h-8 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 text-[12.5px] text-[var(--text-primary)] focus:border-[var(--accent-border)] focus:outline-none"
            >
              <option value="" selected={assigneeId.value === ""}>Unassigned</option>
              {props.members.map((member) => (
                <option key={member.userId} value={member.userId} selected={member.userId === assigneeId.value}>
                  {(member.displayName || member.handle || member.userId) +
                    (member.userId === props.viewerId ? " (me)" : "")}
                </option>
              ))}
            </select>
          </label>
          <label class="flex flex-col gap-1 text-[11.5px] text-[var(--text-tertiary)]">
            Priority
            <select
              value={priority.value}
              onChange$={(event) => (priority.value = (event.target as HTMLSelectElement).value as TaskPriority)}
              class="h-8 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 text-[12.5px] text-[var(--text-primary)] focus:border-[var(--accent-border)] focus:outline-none"
            >
              {PRIORITY_OPTIONS.map((option) => (
                <option key={option} value={option} selected={option === priority.value}>
                  {priorityMeta(option).label}
                </option>
              ))}
            </select>
          </label>
          <label class="flex flex-col gap-1 text-[11.5px] text-[var(--text-tertiary)]">
            Due date
            <input
              type="date"
              value={dueDate.value}
              min="1970-01-01"
              max="2100-12-31"
              onChange$={(event) => (dueDate.value = (event.target as HTMLInputElement).value)}
              class="h-8 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 text-[12.5px] text-[var(--text-primary)] focus:border-[var(--accent-border)] focus:outline-none"
            />
          </label>
        </div>

        {props.labels.length > 0 ? (
          <div class="flex flex-col gap-1">
            <span class="text-[11.5px] text-[var(--text-tertiary)]">Labels (up to 5)</span>
            <div class="flex flex-wrap gap-1.5">
              {props.labels.map((label) => {
                const selected = labelIds.value.includes(label.id);
                return (
                  <button
                    key={label.id}
                    type="button"
                    aria-pressed={selected}
                    disabled={!selected && labelIds.value.length >= 5}
                    onClick$={() =>
                      (labelIds.value = selected
                        ? labelIds.value.filter((id) => id !== label.id)
                        : [...labelIds.value, label.id])
                    }
                    class={cx(
                      "inline-flex h-6 items-center gap-1 rounded-[var(--radius-sm)] border px-2 text-[11.5px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:opacity-40",
                      selected
                        ? "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-1)] text-[var(--text-secondary)]",
                      label.tone === "danger" && !selected && "text-[var(--text-secondary)]",
                    )}
                  >
                    {label.name}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {expanded.value ? (
          <textarea
            rows={3}
            value={description.value}
            aria-label="Description"
            placeholder="Add a Markdown description…"
            onInput$={(event) => (description.value = (event.target as HTMLTextAreaElement).value)}
            class="w-full resize-y rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2 text-[13px] leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent-border)] focus:outline-none"
          />
        ) : (
          <button
            type="button"
            onClick$={() => (expanded.value = true)}
            class="self-start text-[12px] font-medium text-[var(--accent-text)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          >
            + Add description
          </button>
        )}

        <div class="flex items-center justify-end gap-2 pt-1">
          <Button size="sm" variant="secondary" disabled={submitting.value} onClick$={() => props.onClose$()}>
            Cancel
          </Button>
          <Button size="sm" type="submit" loading={submitting.value} disabled={submitting.value || props.offline === true}>
            Create task
          </Button>
        </div>
      </form>
    </Dialog>
  );
});

/* ---------------- Section dialog (add / rename / delete) ---------------- */

export interface SectionDialogProps {
  mode: "add" | "rename" | "delete";
  section?: ProjectSection;
  sections: ProjectSection[];
  /** Number of tasks currently in the section being deleted. */
  sectionTaskCount?: number;
  afterSectionId?: string | null;
  onClose$: QRL<() => void>;
  onAdd$: QRL<(name: string, kind: Exclude<SectionKind, "unspecified">) => Promise<SubmitResult>>;
  onRename$: QRL<(name: string) => Promise<SubmitResult>>;
  onDelete$: QRL<(targetSectionId?: string) => Promise<SubmitResult>>;
}

export const SectionDialog = component$<SectionDialogProps>((props) => {
  const name = useSignal(props.section?.name ?? "");
  const kind = useSignal<Exclude<SectionKind, "unspecified">>("todo");
  const targetSectionId = useSignal("");
  const submitting = useSignal(false);
  const error = useSignal("");
  const fieldError = useSignal("");
  const nameRef = useSignal<HTMLInputElement>();

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(() => {
    if (props.mode !== "delete") nameRef.value?.focus();
  });

  const submit = $(async () => {
    if (submitting.value) return;
    error.value = "";
    fieldError.value = "";
    if (props.mode === "delete") {
      const others = props.sections.filter((s) => s.id !== props.section?.id);
      const mustChooseTarget = others.length > 0 && ((props.sectionTaskCount ?? 0) > 0 || props.section?.kind === "done");
      if (mustChooseTarget && !targetSectionId.value) {
        fieldError.value = "Choose a section for the tasks in this section";
        return;
      }
      submitting.value = true;
      const result = await props.onDelete$(targetSectionId.value || undefined);
      submitting.value = false;
      if (!result.ok) {
        error.value = result.message ?? "Couldn't delete the section.";
        return;
      }
      props.onClose$();
      return;
    }
    const clean = name.value.trim();
    if (!clean) {
      fieldError.value = "Section name is required";
      return;
    }
    if (Array.from(clean).length > 48) {
      fieldError.value = "Section name must be 48 characters or fewer";
      return;
    }
    submitting.value = true;
    const result =
      props.mode === "add"
        ? await props.onAdd$(clean, kind.value)
        : await props.onRename$(clean);
    submitting.value = false;
    if (!result.ok) {
      if (result.field) fieldError.value = result.message ?? "Invalid name";
      else error.value = result.message ?? "Couldn't save the section.";
      return;
    }
    props.onClose$();
  });

  const others = props.sections.filter((s) => s.id !== props.section?.id);
  const title =
    props.mode === "add" ? "Add section" : props.mode === "rename" ? "Rename section" : "Delete section";

  return (
    <Dialog
      open={true}
      onOpenChange$={(open) => {
        if (!open) props.onClose$();
      }}
      title={title}
      description={
        props.mode === "delete"
          ? `Delete “${props.section?.name}”. Tasks in this section move to the target section you choose.`
          : props.mode === "add"
            ? "Sections are ordered columns on the board. Pick a kind to drive the visual tone."
            : undefined
      }
    >
      <form
        class="flex flex-col gap-4"
        preventdefault:submit
        onSubmit$={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        {error.value ? (
          <p role="alert" class="rounded-[var(--radius-sm)] bg-[var(--danger-soft)] px-3 py-2 text-[12.5px] text-[var(--text-primary)]">
            {error.value}
          </p>
        ) : null}
        {props.mode === "delete" ? (
          <>
            {others.length === 0 ? (
              <p class="text-[12.5px] text-[var(--text-secondary)]">
                A project needs at least one section, so this section can't be deleted.
              </p>
            ) : (props.sectionTaskCount ?? 0) === 0 && props.section?.kind !== "done" ? (
              <p class="text-[12.5px] text-[var(--text-secondary)]">
                This section has no tasks. Deleting it removes the column from the board.
              </p>
            ) : (
              <div class="flex flex-col gap-1.5">
                <span class="text-[12.5px] font-medium text-[var(--text-primary)]">
                  Move tasks to
                </span>
                <div role="radiogroup" aria-label="Target section" class="flex flex-col gap-1">
                  {others.map((section) => {
                    const selected = targetSectionId.value === section.id;
                    return (
                      <button
                        key={section.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick$={() => (targetSectionId.value = section.id)}
                        class={cx(
                          "flex min-h-9 items-center gap-2 rounded-[var(--radius-sm)] border px-2.5 py-1.5 text-left text-[12.5px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
                          selected
                            ? "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
                            : "border-[var(--border-subtle)] bg-[var(--surface-1)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                        )}
                      >
                        <span class={cx("size-1.5 rounded-full", sectionKindMeta(section.kind).dotClass)} />
                        {section.name}
                        <span class="ml-auto font-mono text-[10px] text-[var(--text-tertiary)]">
                          {section.kind === "done" ? "Done" : section.kind === "in_progress" ? "In progress" : "To do"}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {fieldError.value ? (
                  <p role="alert" class="text-[11.5px] text-[var(--danger)]">
                    {fieldError.value}
                  </p>
                ) : null}
              </div>
            )}
          </>
        ) : (
          <>
            <div class="flex flex-col gap-1.5">
              <label for="pm-section-name" class="text-[12.5px] leading-none font-medium text-[var(--text-primary)]">
                Name
              </label>
              <input
                ref={nameRef}
                id="pm-section-name"
                type="text"
                value={name.value}
                maxLength={48}
                disabled={submitting.value}
                onInput$={(event) => (name.value = (event.target as HTMLInputElement).value)}
                class="h-9 w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 text-[13px] text-[var(--text-primary)] focus:border-[var(--accent-border)] focus:outline-none"
              />
              {fieldError.value ? (
                <p role="alert" class="text-[11.5px] text-[var(--danger)]">
                  {fieldError.value}
                </p>
              ) : null}
            </div>
            {props.mode === "add" ? (
              <div class="flex flex-col gap-1.5">
                <span class="text-[12.5px] font-medium text-[var(--text-primary)]">Kind</span>
                <div role="radiogroup" aria-label="Section kind" class="grid grid-cols-3 gap-1 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-2)] p-1">
                  {(["todo", "in_progress", "done"] as const).map((option) => {
                    const active = kind.value === option;
                    return (
                      <button
                        key={option}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick$={() => (kind.value = option)}
                        class={cx(
                          "inline-flex h-8 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] text-[12px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
                          active
                            ? "bg-[var(--surface-1)] text-[var(--text-primary)] shadow-[var(--shadow-1)]"
                            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                        )}
                      >
                        <span class={cx("size-1.5 rounded-full", sectionKindMeta(option).dotClass)} />
                        {sectionKindMeta(option).label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </>
        )}
        <div class="flex items-center justify-end gap-2 pt-1">
          <Button size="sm" variant="secondary" disabled={submitting.value} onClick$={() => props.onClose$()}>
            Cancel
          </Button>
          <Button
            size="sm"
            type="submit"
            variant={props.mode === "delete" ? "danger" : "primary"}
            loading={submitting.value}
            disabled={submitting.value || (props.mode === "delete" && others.length === 0)}
          >
            {props.mode === "delete" ? "Delete section" : props.mode === "add" ? "Add section" : "Save"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
});
