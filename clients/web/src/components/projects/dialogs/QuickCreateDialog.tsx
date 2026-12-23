/* Quick-create task dialog: title, section, assignee, priority, due date, labels, description. */
import { $, component$, useSignal, type QRL } from "@qwik.dev/core";
import { Button } from "~/components/ui/Button";
import { Dialog } from "~/components/ui/Dialog";
import { cx } from "~/components/ui/cx";
import type {
  Label,
  ProjectMember,
  ProjectSection,
  TaskPriority,
} from "~/core/projects/types.ts";
import { PRIORITY_OPTIONS, priorityMeta } from "../ui";
import type { CreateTaskDraft } from "../types";
import type { SubmitResult } from "./CreateProjectDialog.tsx";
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
    props.initialSectionId ??
      props.sections.find((s) => s.kind === "todo")?.id ??
      props.sections[0]?.id ??
      "",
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
      descriptionMarkdown: description.value.trim()
        ? description.value
        : undefined,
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
          <p
            role="alert"
            class="rounded-[var(--radius-sm)] bg-[var(--danger-soft)] px-3 py-2 text-[12.5px] text-[var(--text-primary)]"
          >
            {error.value}
          </p>
        ) : null}
        <div class="flex flex-col gap-1.5">
          <label
            for="pm-quick-title"
            class="text-[12.5px] leading-none font-medium text-[var(--text-primary)]"
          >
            Title
          </label>
          <input
            id="pm-quick-title"
            type="text"
            value={title.value}
            maxLength={200}
            aria-invalid={titleError.value ? "true" : undefined}
            aria-describedby={
              titleError.value ? "pm-quick-title-error" : undefined
            }
            placeholder="What needs to be done?"
            autoFocus
            disabled={submitting.value}
            onInput$={(event) => {
              title.value = (event.target as HTMLInputElement).value;
              titleError.value = "";
            }}
            onKeyDown$={(event) => {
              if (
                event.key === "Enter" &&
                event.shiftKey &&
                !event.metaKey &&
                !event.ctrlKey
              ) {
                event.preventDefault();
                void submit(true);
              } else if (
                event.key === "Enter" &&
                (event.metaKey || event.ctrlKey)
              ) {
                event.preventDefault();
                void submit(false);
              } else if (
                event.key === "ArrowDown" &&
                !expanded.value &&
                title.value.trim()
              ) {
                event.preventDefault();
                expanded.value = true;
              }
            }}
            class="h-9 w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent-border)] focus:outline-none"
          />
          {titleError.value ? (
            <p
              id="pm-quick-title-error"
              role="alert"
              class="text-[11.5px] text-[var(--danger)]"
            >
              {titleError.value}
            </p>
          ) : null}
        </div>

        <div class="grid grid-cols-2 gap-2.5">
          <label class="flex flex-col gap-1 text-[11.5px] text-[var(--text-tertiary)]">
            Section
            <select
              value={sectionId.value}
              onChange$={(event) =>
                (sectionId.value = (event.target as HTMLSelectElement).value)
              }
              class="h-8 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 text-[12.5px] text-[var(--text-primary)] focus:border-[var(--accent-border)] focus:outline-none"
            >
              {props.sections.map((section) => (
                <option
                  key={section.id}
                  value={section.id}
                  selected={section.id === sectionId.value}
                >
                  {section.name}
                </option>
              ))}
            </select>
          </label>
          <label class="flex flex-col gap-1 text-[11.5px] text-[var(--text-tertiary)]">
            Assignee
            <select
              value={assigneeId.value}
              onChange$={(event) =>
                (assigneeId.value = (event.target as HTMLSelectElement).value)
              }
              class="h-8 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 text-[12.5px] text-[var(--text-primary)] focus:border-[var(--accent-border)] focus:outline-none"
            >
              <option value="" selected={assigneeId.value === ""}>
                Unassigned
              </option>
              {props.members.map((member) => (
                <option
                  key={member.userId}
                  value={member.userId}
                  selected={member.userId === assigneeId.value}
                >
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
              onChange$={(event) =>
                (priority.value = (event.target as HTMLSelectElement)
                  .value as TaskPriority)
              }
              class="h-8 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 text-[12.5px] text-[var(--text-primary)] focus:border-[var(--accent-border)] focus:outline-none"
            >
              {PRIORITY_OPTIONS.map((option) => (
                <option
                  key={option}
                  value={option}
                  selected={option === priority.value}
                >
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
              onChange$={(event) =>
                (dueDate.value = (event.target as HTMLInputElement).value)
              }
              class="h-8 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 text-[12.5px] text-[var(--text-primary)] focus:border-[var(--accent-border)] focus:outline-none"
            />
          </label>
        </div>

        {props.labels.length > 0 ? (
          <div class="flex flex-col gap-1">
            <span class="text-[11.5px] text-[var(--text-tertiary)]">
              Labels (up to 5)
            </span>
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
                      label.tone === "danger" &&
                        !selected &&
                        "text-[var(--text-secondary)]",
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
            onInput$={(event) =>
              (description.value = (event.target as HTMLTextAreaElement).value)
            }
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
          <Button
            size="sm"
            variant="secondary"
            disabled={submitting.value}
            onClick$={() => props.onClose$()}
          >
            Cancel
          </Button>
          <Button
            size="sm"
            type="submit"
            loading={submitting.value}
            disabled={submitting.value || props.offline === true}
          >
            Create task
          </Button>
        </div>
      </form>
    </Dialog>
  );
});
