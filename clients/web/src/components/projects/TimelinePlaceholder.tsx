/* Timeline placeholder + project-level Activity feed (PM v1). */
import { component$, useSignal, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import type { Label, ProjectMember, TaskComment, TaskSummary } from "~/core/projects/types.ts";
import { formatDateTime } from "./ui";

export const TimelinePlaceholder = component$<{ onOpenBoard$?: QRL<() => void> }>((props) => {
  return (
    <div class="flex min-h-0 flex-1 items-center justify-center p-6">
      <div class="flex max-w-[420px] flex-col items-center gap-3 rounded-[var(--radius-2xl)] border border-dashed border-[var(--border-subtle)] bg-[var(--surface-1)] px-6 py-10 text-center">
        <span class="grid size-11 place-items-center rounded-[var(--radius-md)] bg-[var(--surface-2)] text-[var(--text-tertiary)]">
          <Icon name="clock" size={20} />
        </span>
        <h2 class="font-display text-[17px] font-semibold tracking-[-0.01em]">Timeline is coming soon</h2>
        <p class="text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
          A calendar-style timeline for your tasks is planned for a future release. Use Board or
          List to track work in the meantime.
        </p>
        {props.onOpenBoard$ ? (
          <button
            type="button"
            onClick$={() => props.onOpenBoard$?.()}
            class="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--accent)] px-3 text-[12.5px] font-medium text-[var(--text-on-accent)] hover:bg-[var(--accent-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          >
            <Icon name="columns" size={13} />
            Open board
          </button>
        ) : null}
      </div>
    </div>
  );
});

export interface ActivityItem {
  id: string;
  day: string;
  time: string;
  actor: string;
  verb: string;
  subject: string;
  taskId?: string;
  kind: "created" | "updated" | "completed" | "commented" | "checklist";
}

export function deriveActivityItems(
  tasks: readonly TaskSummary[],
  comments: readonly TaskComment[],
  members: readonly ProjectMember[],
  labels: readonly Label[],
): ActivityItem[] {
  const actorName = (id: string) => {
    const member = members.find((m) => m.userId === id);
    return member?.displayName || member?.handle || id;
  };
  const items: ActivityItem[] = [];
  for (const task of tasks) {
    const key = task.taskRef ?? `#${task.number}`;
    if (task.completedAt) {
      items.push({
        id: `task-done-${task.id}`,
        day: task.completedAt.slice(0, 10),
        time: task.completedAt,
        actor: actorName(task.assigneeId ?? task.createdBy),
        verb: "completed",
        subject: `${key} ${task.title}`,
        taskId: task.id,
        kind: "completed",
      });
    }
    items.push({
      id: `task-created-${task.id}`,
      day: task.createdAt.slice(0, 10),
      time: task.createdAt,
      actor: actorName(task.createdBy),
      verb: "created task",
      subject: `${key} ${task.title}`,
      taskId: task.id,
      kind: "created",
    });
    if (task.updatedAt && task.updatedAt !== task.createdAt && !task.completedAt) {
      items.push({
        id: `task-updated-${task.id}`,
        day: task.updatedAt.slice(0, 10),
        time: task.updatedAt,
        actor: actorName(task.assigneeId ?? task.createdBy),
        verb: "updated",
        subject: `${key} ${task.title}`,
        taskId: task.id,
        kind: "updated",
      });
    }
    void labels;
  }
  for (const comment of comments) {
    if (comment.deletedAt) continue;
    items.push({
      id: `comment-${comment.id}`,
      day: comment.createdAt.slice(0, 10),
      time: comment.createdAt,
      actor: comment.authorName || actorName(comment.authorId),
      verb: "commented on",
      subject: comment.bodyMarkdown.slice(0, 80),
      taskId: comment.taskId,
      kind: "commented",
    });
  }
  return items.sort((a, b) => (a.time < b.time ? 1 : a.time > b.time ? -1 : 0));
}

export interface ProjectActivityViewProps {
  tasks: TaskSummary[];
  comments: TaskComment[];
  members: ProjectMember[];
  labels: Label[];
  onOpenTask$: QRL<(taskId: string) => void>;
}

export const ProjectActivityView = component$<ProjectActivityViewProps>((props) => {
  const limit = useSignal(30);
  const items = deriveActivityItems(props.tasks, props.comments, props.members, props.labels);
  const shown = items.slice(0, limit.value);
  const groups: { day: string; items: ActivityItem[] }[] = [];
  for (const item of shown) {
    const existing = groups.find((g) => g.day === item.day);
    if (existing) existing.items.push(item);
    else groups.push({ day: item.day, items: [item] });
  }

  return (
    <div class="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
      <h2 class="mb-3 text-[13px] font-semibold text-[var(--text-primary)]">Project activity</h2>
      {items.length === 0 ? (
        <p class="rounded-[var(--radius-2xl)] border border-dashed border-[var(--border-subtle)] bg-[var(--surface-1)] px-5 py-8 text-center text-[12.5px] text-[var(--text-secondary)]">
          No activity yet. Create a task or leave a comment to start the history.
        </p>
      ) : (
        <div class="flex max-w-[760px] flex-col gap-4">
          {groups.map((group) => (
            <section key={group.day} aria-label={group.day}>
              <h3 class="mb-1.5 font-mono text-[10.5px] tracking-[0.06em] text-[var(--text-tertiary)] uppercase">
                {group.day}
              </h3>
              <ol class="flex flex-col gap-0.5 border-l border-[var(--border-subtle)] pl-3">
                {group.items.map((item) => (
                  <li key={item.id} class="flex flex-wrap items-baseline gap-x-1.5 py-1 text-[12px] text-[var(--text-secondary)]">
                    <span class="font-medium text-[var(--text-primary)]">{item.actor}</span>
                    <span>{item.verb}</span>
                    {item.taskId ? (
                      <button
                        type="button"
                        onClick$={() => props.onOpenTask$(item.taskId!)}
                        class="min-w-0 truncate text-left text-[var(--accent-text)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                      >
                        {item.subject}
                      </button>
                    ) : (
                      <span class="truncate">{item.subject}</span>
                    )}
                    <span class="ml-auto font-mono text-[10.5px] whitespace-nowrap text-[var(--text-tertiary)]">
                      {formatDateTime(item.time).slice(11)}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          ))}
          {items.length > shown.length ? (
            <button
              type="button"
              onClick$={() => (limit.value = items.length)}
              class="self-start rounded-[var(--radius-sm)] px-2 py-1 text-[12px] font-medium text-[var(--accent-text)] hover:bg-[var(--accent-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            >
              Show more
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
});
