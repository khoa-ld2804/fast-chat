/* Task detail property pickers: section, priority, assignee, and due-date controls. */
import { component$, type QRL } from "@qwik.dev/core";
import type {
  ProjectMember,
  ProjectSection,
  TaskDetail,
  TaskPriority,
} from "~/core/projects/types.ts";
import { PropertyPicker } from "../Picker";
import type { TaskPatch } from "../types";
import { dueLabel, priorityMeta } from "../ui";
import { memberName } from "./helpers.ts";

export interface TaskPropertiesSectionProps {
  task: TaskDetail;
  sections: ProjectSection[];
  members: ProjectMember[];
  viewerId: string;
  today: string;
  readOnly: boolean;
  onMoveTask$: QRL<
    (
      taskId: string,
      targetSectionId: string,
      afterTaskId?: string | null,
    ) => void
  >;
  onUpdateTask$: QRL<
    (taskId: string, patch: TaskPatch, baseVersion?: number) => void
  >;
}

export const TaskPropertiesSection = component$<TaskPropertiesSectionProps>(
  (props) => {
    const task = props.task;
    const activeSection = props.sections.find((s) => s.id === task.sectionId);
    const assigneeId = task.assigneeId ?? null;
    const assigneeLabel = assigneeId
      ? memberName(props.members, assigneeId) || assigneeId
      : "Unassigned";

    return (
      <>
        <PropertyPicker
          label="Section"
          icon="columns"
          value={activeSection?.name ?? "No section"}
          disabled={props.readOnly}
          options={props.sections.map((section) => ({
            id: section.id,
            label: section.name,
            kind: section.kind,
            selected: section.id === task.sectionId,
          }))}
          onSelect$={(sectionId) => props.onMoveTask$(task.id, sectionId, null)}
        />
        <PropertyPicker
          label="Priority"
          icon="flag"
          value={priorityMeta(task.priority).label}
          disabled={props.readOnly}
          options={(
            ["none", "low", "medium", "high", "urgent"] as TaskPriority[]
          ).map((p) => ({
            id: p,
            label: priorityMeta(p).label,
            selected: p === task.priority,
          }))}
          onSelect$={(id) =>
            props.onUpdateTask$(
              task.id,
              { priority: id as TaskPriority },
              task.version,
            )
          }
        />
        <PropertyPicker
          label="Assignee"
          icon="users"
          value={assigneeLabel}
          disabled={props.readOnly}
          options={[
            { id: "__none", label: "Unassigned", selected: !assigneeId },
            ...props.members.map((member) => ({
              id: member.userId,
              label:
                (member.displayName || member.handle || member.userId) +
                (member.userId === props.viewerId ? " (me)" : ""),
              selected: member.userId === assigneeId,
            })),
          ]}
          onSelect$={(id) => {
            if (id === "__none") {
              props.onUpdateTask$(
                task.id,
                { assigneeId: null, clearAssignee: true },
                task.version,
              );
            } else {
              props.onUpdateTask$(
                task.id,
                { assigneeId: id, clearAssignee: false },
                task.version,
              );
            }
          }}
        />
        <PropertyPicker
          label="Due date"
          icon="calendar"
          value={task.dueDate ? dueLabel(task.dueDate, props.today) : ""}
          placeholder="Set due date"
          disabled={props.readOnly}
          options={[
            { id: "__none", label: "Clear due date", selected: !task.dueDate },
            { id: props.today, label: "Today" },
          ]}
          onSelect$={(id) => {
            if (id === "__none") {
              props.onUpdateTask$(
                task.id,
                { dueDate: null, clearDueDate: true },
                task.version,
              );
            } else {
              props.onUpdateTask$(
                task.id,
                { dueDate: id, clearDueDate: false },
                task.version,
              );
            }
          }}
        >
          <label class="flex items-center gap-2 px-2 py-1.5 text-[12px] text-[var(--text-secondary)]">
            <span class="shrink-0">Pick date</span>
            <input
              type="date"
              value={task.dueDate ?? ""}
              aria-label="Choose due date"
              min="1970-01-01"
              max="2100-12-31"
              onChange$={(event) => {
                const value = (event.target as HTMLInputElement).value;
                if (value) {
                  props.onUpdateTask$(
                    task.id,
                    { dueDate: value, clearDueDate: false },
                    task.version,
                  );
                }
              }}
              class="h-7 min-w-0 flex-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-1.5 text-[12px] text-[var(--text-primary)] focus:border-[var(--accent-border)] focus:outline-none"
            />
          </label>
        </PropertyPicker>
      </>
    );
  },
);
