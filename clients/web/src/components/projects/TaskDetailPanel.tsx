/* Task detail panel: title, Markdown description, checklist, properties,
 * links, attachments, watcher switch, comments + composer. */
import {
  $,
  component$,
  useOnDocument,
  useSignal,
  useVisibleTask$,
  type QRL,
} from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { RichContent } from "~/components/chat/RichContent";
import { MarkdownEditor } from "~/components/chat/workspace/documents/MarkdownEditor";
import { Avatar } from "~/components/ui/Avatar";
import { Button } from "~/components/ui/Button";
import { Switch } from "~/components/ui/Switch";
import { cx } from "~/components/ui/cx";
import type {
  CallerPermissions,
  ChecklistItem,
  Label,
  LabelTone,
  Project,
  ProjectMember,
  ProjectSection,
  TaskComment,
  TaskDetail,
  TaskLink,
  TaskLinkKind,
  TaskPriority,
} from "~/core/projects/types.ts";
import { TASK_TITLE_MAX } from "~/core/projects/types.ts";
import { KeyBadge, LabelChip } from "./badges";
import { PropertyPicker } from "./Picker";
import type { TaskPatch } from "./types";
import {
  LABEL_TONE_OPTIONS,
  dueLabel,
  formatBytes,
  formatDateTime,
  formatRelativeTime,
  labelDotClass,
  nextPriority,
  priorityMeta,
  taskKey,
  utf8Bytes,
} from "./ui";

export interface TaskDetailPanelProps {
  task: TaskDetail;
  project: Project;
  sections: ProjectSection[];
  labels: Label[];
  members: ProjectMember[];
  comments: TaskComment[];
  commentsNextCursor?: string;
  permissions: CallerPermissions;
  archived?: boolean;
  viewerId: string;
  viewerName: string;
  today: string;
  loadingComments?: boolean;
  onClose$: QRL<() => void>;
  onUpdateTask$: QRL<(taskId: string, patch: TaskPatch, baseVersion?: number) => void>;
  onMoveTask$: QRL<(taskId: string, targetSectionId: string, afterTaskId?: string | null) => void>;
  onDeleteTask$: QRL<(taskId: string) => void>;
  onToggleWatch$: QRL<(taskId: string, watching: boolean) => void>;
  onAddChecklist$: QRL<(taskId: string, text: string) => void>;
  onUpdateChecklist$: QRL<(itemId: string, patch: { text?: string; done?: boolean }, baseVersion: number) => void>;
  onDeleteChecklist$: QRL<(itemId: string) => void>;
  onCreateComment$: QRL<(taskId: string, bodyMarkdown: string) => void>;
  onUpdateComment$: QRL<(commentId: string, bodyMarkdown: string, baseVersion: number) => void>;
  onDeleteComment$: QRL<(commentId: string, baseVersion: number) => void>;
  onLoadMoreComments$?: QRL<() => void>;
  onAddLink$: QRL<(taskId: string, input: { kind: Exclude<TaskLinkKind, "unspecified">; refId?: string; url?: string }) => void>;
  onRemoveLink$: QRL<(linkId: string) => void>;
  onUnbindAttachment$: QRL<(taskId: string, attachmentId: string) => void>;
  onUploadAttachment$?: QRL<(taskId: string) => void>;
  onCreateLabel$: QRL<(name: string, tone: LabelTone) => void>;
  onOpenLink$?: QRL<(link: TaskLink) => void>;
}

const LINK_KIND_META: Record<Exclude<TaskLinkKind, "unspecified">, { label: string; icon: "message-square" | "hash" | "file-text" | "link" }> = {
  message: { label: "Message", icon: "message-square" },
  room: { label: "Room", icon: "hash" },
  document_room: { label: "Document", icon: "file-text" },
  forum_post: { label: "Forum post", icon: "message-square" },
  external_url: { label: "Link", icon: "link" },
};

function authorName(comment: TaskComment, members: ProjectMember[]): string {
  if (comment.authorName) return comment.authorName;
  if (comment.authorHandle) return `@${comment.authorHandle}`;
  const member = members.find((m) => m.userId === comment.authorId);
  return member?.displayName || member?.handle || comment.authorId;
}

function memberName(members: ProjectMember[], userId: string | null | undefined): string {
  if (!userId) return "";
  const member = members.find((m) => m.userId === userId);
  return member?.displayName || member?.handle || userId;
}

export const TaskDetailPanel = component$<TaskDetailPanelProps>((props) => {
  const task = props.task;
  const readOnly = props.archived === true || !props.permissions.editTasks;

  /* title */
  const editingTitle = useSignal(false);
  const titleDraft = useSignal(task.title);
  const titleError = useSignal("");
  const titleInput = useSignal<HTMLInputElement>();

  /* description */
  const editingDesc = useSignal(false);
  const descDraft = useSignal(task.descriptionMarkdown ?? "");

  /* checklist */
  const newChecklist = useSignal("");
  const checklistInput = useSignal<HTMLInputElement>();
  const editingChecklistId = useSignal<string | null>(null);
  const checklistDraft = useSignal("");

  /* labels */
  const labelsOpen = useSignal(false);
  const labelQuery = useSignal("");
  const newLabelName = useSignal("");
  const newLabelTone = useSignal<LabelTone>("neutral");
  const labelsRef = useSignal<HTMLDivElement>();

  /* links */
  const linkOpen = useSignal(false);
  const linkKind = useSignal<Exclude<TaskLinkKind, "unspecified">>("external_url");
  const linkValue = useSignal("");
  const linkError = useSignal("");

  /* comments */
  const commentDraft = useSignal("");
  const commentError = useSignal("");
  const editingCommentId = useSignal<string | null>(null);
  const commentEditDraft = useSignal("");

  const commentsRef = useSignal<HTMLDivElement>();
  const panelRef = useSignal<HTMLElement>();
  const announcement = useSignal("");

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    const previous = document.activeElement as HTMLElement | null;
    const heading = panelRef.value?.querySelector<HTMLElement>("[data-pm-panel-heading]");
    heading?.focus();
    cleanup(() => {
      if (previous && typeof previous.focus === "function") previous.focus();
    });
  });

  useOnDocument(
    "click",
    $((event) => {
      if (labelsOpen.value && !labelsRef.value?.contains(event.target as Node)) labelsOpen.value = false;
    }),
  );

  useOnDocument(
    "keydown",
    $((event) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target?.tagName === "INPUT" || target?.tagName === "TEXTAREA" || target?.isContentEditable === true;
      if (event.key === "Escape" && !typing && !editingTitle.value && !editingDesc.value && !labelsOpen.value && !linkOpen.value) {
        props.onClose$();
        return;
      }
      if ((event.key === "p" || event.key === "P") && !typing && !event.metaKey && !event.ctrlKey && !event.altKey && !readOnly) {
        event.preventDefault();
        props.onUpdateTask$(task.id, { priority: nextPriority(task.priority) }, task.version);
      }
    }),
  );

  const saveTitle = $(() => {
    const next = titleDraft.value.trim();
    if (!next) {
      titleError.value = "Title can't be empty";
      titleDraft.value = task.title;
      editingTitle.value = false;
      return;
    }
    if (next.length > TASK_TITLE_MAX) {
      titleError.value = `Title must be ${TASK_TITLE_MAX} characters or fewer`;
      return;
    }
    titleError.value = "";
    editingTitle.value = false;
    if (next !== task.title) {
      props.onUpdateTask$(task.id, { title: next }, task.version);
      announcement.value = "Title saved";
    }
  });

  const saveDescription = $(() => {
    editingDesc.value = false;
    const next = descDraft.value.trim();
    if (next === (task.descriptionMarkdown ?? "").trim()) return;
    props.onUpdateTask$(task.id, { descriptionMarkdown: descDraft.value }, task.version);
  });

  const submitChecklist = $((preserveFocus: boolean) => {
    const text = newChecklist.value.trim();
    if (!text || readOnly) return;
    props.onAddChecklist$(task.id, text);
    newChecklist.value = "";
    announcement.value = "Checklist item added";
    if (preserveFocus) checklistInput.value?.focus();
  });

  const submitComment = $(() => {
    const body = commentDraft.value.trim();
    if (!body) return;
    if (utf8Bytes(body) > 4000) {
      commentError.value = "Comment is over 4,000 bytes";
      return;
    }
    commentError.value = "";
    props.onCreateComment$(task.id, commentDraft.value);
    commentDraft.value = "";
  });

  const activeSection = props.sections.find((s) => s.id === task.sectionId);
  const assigneeId = task.assigneeId ?? null;
  const assigneeLabel = assigneeId
    ? memberName(props.members, assigneeId) || assigneeId
    : "Unassigned";
  const rawLabels: Label[] =
    task.labels && task.labels.length > 0
      ? task.labels
      : (task.labelIds ?? [])
          .map((id) => props.labels.find((l) => l.id === id))
          .filter((l): l is Label => Boolean(l));
  const seenLabelIds = new Set<string>();
  const taskLabels: Label[] = rawLabels.filter((label) => {
    if (seenLabelIds.has(label.id)) return false;
    seenLabelIds.add(label.id);
    return true;
  });
  const checklistTotal = task.checklist.length;
  const checklistDone = task.checklist.filter((c) => c.done).length;
  const commentBytes = utf8Bytes(commentDraft.value);
  const linkKinds: Exclude<TaskLinkKind, "unspecified">[] = [
    "external_url",
    "message",
    "room",
    "document_room",
    "forum_post",
  ];

  return (
    <aside
      ref={panelRef}
      role="complementary"
      aria-label="Task details"
      data-task-id={task.id}
      class="flex h-full w-full min-w-0 shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--surface-1)] lg:w-[400px] xl:w-[420px]"
      onKeyDown$={(event) => {
        if (event.key === "Escape" && event.target === event.currentTarget) props.onClose$();
      }}
    >
      <header class="flex h-[var(--header-h)] shrink-0 items-center gap-2 border-b border-[var(--border-subtle)] px-3">
        <KeyBadge keyValue={taskKey(task, props.project.key)} />
        <span class="min-w-0 flex-1 truncate font-mono text-[11px] text-[var(--text-tertiary)]">
          Task details
        </span>
        {!readOnly ? (
          <button
            type="button"
            aria-label="Delete task"
            title="Delete task"
            onClick$={() => props.onDeleteTask$(task.id)}
            class="inline-flex size-8 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          >
            <Icon name="trash-2" size={14} />
          </button>
        ) : null}
        <button
          type="button"
          aria-label="Close task details"
          onClick$={() => props.onClose$()}
          class="inline-flex size-8 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
        >
          <Icon name="x" size={16} />
        </button>
      </header>

      <p class="sr-only" aria-live="polite">
        {announcement.value}
      </p>

      <div class="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {/* Inline title */}
        <section>
          {editingTitle.value ? (
            <div class="flex flex-col gap-1.5">
              <input
                ref={titleInput}
                type="text"
                value={titleDraft.value}
                aria-label="Task title"
                maxLength={TASK_TITLE_MAX}
                autoFocus
                onInput$={(event) => (titleDraft.value = (event.target as HTMLInputElement).value)}
                onKeyDown$={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    saveTitle();
                  } else if (event.key === "Escape") {
                    titleDraft.value = task.title;
                    editingTitle.value = false;
                  }
                }}
                onBlur$={() => saveTitle()}
                class="w-full rounded-[var(--radius-sm)] border border-[var(--accent-border)] bg-[var(--surface-inset)] px-2 py-1.5 text-[17px] leading-snug font-semibold text-[var(--text-primary)] focus:outline-none"
              />
              {titleError.value ? (
                <p role="alert" class="text-[11.5px] text-[var(--danger)]">
                  {titleError.value}
                </p>
              ) : null}
            </div>
          ) : (
            <div class="group flex items-start gap-2">
              <h2
                data-pm-panel-heading
                tabIndex={-1}
                class="min-w-0 flex-1 text-[17px] leading-snug font-semibold tracking-[-0.01em] text-[var(--text-primary)] break-words focus-visible:outline-none"
              >
                {task.title}
              </h2>
              {!readOnly ? (
                <button
                  type="button"
                  aria-label="Edit title"
                  onClick$={() => {
                    titleDraft.value = task.title;
                    editingTitle.value = true;
                  }}
                  class="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] opacity-70 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                >
                  <Icon name="edit" size={13} />
                </button>
              ) : null}
            </div>
          )}
          {titleError.value && !editingTitle.value ? (
            <p role="alert" class="mt-1 text-[11.5px] text-[var(--danger)]">
              {titleError.value}
            </p>
          ) : null}
        </section>

        {/* Description */}
        <section class="mt-4 border-t border-[var(--border-subtle)] pt-3">
          <div class="mb-1.5 flex items-center justify-between gap-2">
            <h3 class="font-mono text-[10px] tracking-[0.08em] text-[var(--text-tertiary)] uppercase">
              Description
            </h3>
            {!readOnly && !editingDesc.value ? (
              <button
                type="button"
                onClick$={() => {
                  descDraft.value = task.descriptionMarkdown ?? "";
                  editingDesc.value = true;
                }}
                class="inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] px-2 text-[12px] font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
              >
                <Icon name="edit" size={12} />
                {task.descriptionMarkdown ? "Edit" : "Add description"}
              </button>
            ) : null}
          </div>
          {editingDesc.value ? (
            <div class="flex flex-col gap-2">
              <MarkdownEditor
                value={descDraft.value}
                label="Task description"
                placeholder="Add context, links, or acceptance criteria…"
                onInput$={(value) => (descDraft.value = value)}
                class="rounded-[var(--radius-md)] border border-[var(--border-subtle)]"
                textareaClass="min-h-[140px]"
              />
              <div class="flex items-center justify-end gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick$={() => {
                    descDraft.value = task.descriptionMarkdown ?? "";
                    editingDesc.value = false;
                  }}
                >
                  Cancel
                </Button>
                <Button size="sm" onClick$={() => saveDescription()}>
                  Save
                </Button>
              </div>
            </div>
          ) : task.descriptionMarkdown ? (
            <div class="text-[13px] leading-relaxed text-[var(--text-secondary)]">
              <RichContent text={task.descriptionMarkdown} />
            </div>
          ) : (
            <p class="text-[12.5px] text-[var(--text-tertiary)]">No description yet.</p>
          )}
        </section>

        {/* Checklist */}
        <section class="mt-4 border-t border-[var(--border-subtle)] pt-3">
          <div class="flex items-center gap-2">
            <h3 class="font-mono text-[10px] tracking-[0.08em] text-[var(--text-tertiary)] uppercase">
              Checklist
            </h3>
            {checklistTotal > 0 ? (
              <span
                class="ml-auto font-mono text-[11px] text-[var(--text-secondary)]"
                aria-label={`${checklistDone} of ${checklistTotal} checklist items done`}
              >
                {checklistDone}/{checklistTotal}
              </span>
            ) : null}
          </div>
          {checklistTotal > 0 ? (
            <div class="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-[var(--surface-3)]">
              <div
                class="h-full rounded-full bg-[var(--success)] transition-[width] duration-150"
                style={{ width: `${Math.round((checklistDone / checklistTotal) * 100)}%` }}
              />
            </div>
          ) : null}
          <ul class="mt-2 flex flex-col gap-0.5">
            {task.checklist.map((item: ChecklistItem) => (
              <li key={item.id} class="group flex items-start gap-2 rounded-[var(--radius-sm)] px-1 py-1 hover:bg-[var(--surface-2)]">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={item.done}
                  aria-label={`Mark ${item.text} ${item.done ? "not done" : "done"}`}
                  disabled={readOnly}
                  onClick$={() => props.onUpdateChecklist$(item.id, { done: !item.done }, item.version)}
                  class={cx(
                    "mt-0.5 grid size-4 shrink-0 place-items-center rounded-[3px] border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
                    item.done
                      ? "border-[var(--success)] bg-[var(--success)] text-[var(--surface-0)]"
                      : "border-[var(--border-strong)] hover:border-[var(--accent-border)]",
                  )}
                >
                  {item.done ? <Icon name="check" size={11} strokeWidth={3} /> : null}
                </button>
                {editingChecklistId.value === item.id ? (
                  <input
                    type="text"
                    value={checklistDraft.value}
                    aria-label="Checklist item text"
                    maxLength={200}
                    autoFocus
                    onInput$={(event) => (checklistDraft.value = (event.target as HTMLInputElement).value)}
                    onKeyDown$={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        const next = checklistDraft.value.trim();
                        if (next && next !== item.text) {
                          props.onUpdateChecklist$(item.id, { text: next }, item.version);
                        }
                        editingChecklistId.value = null;
                      } else if (event.key === "Escape") {
                        editingChecklistId.value = null;
                      }
                    }}
                    onBlur$={() => (editingChecklistId.value = null)}
                    class="min-w-0 flex-1 rounded-[var(--radius-sm)] border border-[var(--accent-border)] bg-[var(--surface-inset)] px-1.5 py-0.5 text-[12.5px] text-[var(--text-primary)] focus:outline-none"
                  />
                ) : (
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick$={() => {
                      editingChecklistId.value = item.id;
                      checklistDraft.value = item.text;
                    }}
                    class={cx(
                      "min-w-0 flex-1 text-left text-[12.5px] leading-snug break-words focus-visible:outline-none",
                      item.done ? "text-[var(--text-tertiary)] line-through" : "text-[var(--text-primary)]",
                    )}
                  >
                    {item.text}
                  </button>
                )}
                {!readOnly ? (
                  <button
                    type="button"
                    aria-label={`Delete checklist item ${item.text}`}
                    onClick$={() => props.onDeleteChecklist$(item.id)}
                    class="inline-flex size-6 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] opacity-0 hover:bg-[var(--surface-3)] hover:text-[var(--danger)] group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                  >
                    <Icon name="x" size={12} />
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
          {!readOnly ? (
            <div class="mt-1 flex items-center gap-1.5 rounded-[var(--radius-sm)] px-1">
              <Icon name="plus" size={12} class="shrink-0 text-[var(--text-tertiary)]" />
              <input
                ref={checklistInput}
                type="text"
                value={newChecklist.value}
                aria-label="Add checklist item"
                placeholder="Add checklist item"
                maxLength={200}
                onInput$={(event) => (newChecklist.value = (event.target as HTMLInputElement).value)}
                onKeyDown$={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    submitChecklist(true);
                  } else if (event.key === "Escape") {
                    newChecklist.value = "";
                  }
                }}
                class="h-7 min-w-0 flex-1 bg-transparent text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none"
              />
            </div>
          ) : null}
        </section>

        {/* Properties */}
        <section class="mt-4 border-t border-[var(--border-subtle)] pt-3">
          <h3 class="mb-1 font-mono text-[10px] tracking-[0.08em] text-[var(--text-tertiary)] uppercase">
            Properties
          </h3>
          <div class="flex flex-col gap-0.5">
            <PropertyPicker
              label="Section"
              icon="columns"
              value={activeSection?.name ?? "No section"}
              disabled={readOnly}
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
              disabled={readOnly}
              options={(["none", "low", "medium", "high", "urgent"] as TaskPriority[]).map((p) => ({
                id: p,
                label: priorityMeta(p).label,
                selected: p === task.priority,
              }))}
              onSelect$={(id) => props.onUpdateTask$(task.id, { priority: id as TaskPriority }, task.version)}
            />
            <PropertyPicker
              label="Assignee"
              icon="users"
              value={assigneeLabel}
              disabled={readOnly}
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
                  props.onUpdateTask$(task.id, { assigneeId: null, clearAssignee: true }, task.version);
                } else {
                  props.onUpdateTask$(task.id, { assigneeId: id, clearAssignee: false }, task.version);
                }
              }}
            />
            <PropertyPicker
              label="Due date"
              icon="calendar"
              value={task.dueDate ? dueLabel(task.dueDate, props.today) : ""}
              placeholder="Set due date"
              disabled={readOnly}
              options={[
                { id: "__none", label: "Clear due date", selected: !task.dueDate },
                { id: props.today, label: "Today" },
              ]}
              onSelect$={(id) => {
                if (id === "__none") {
                  props.onUpdateTask$(task.id, { dueDate: null, clearDueDate: true }, task.version);
                } else {
                  props.onUpdateTask$(task.id, { dueDate: id, clearDueDate: false }, task.version);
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
                      props.onUpdateTask$(task.id, { dueDate: value, clearDueDate: false }, task.version);
                    }
                  }}
                  class="h-7 min-w-0 flex-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-1.5 text-[12px] text-[var(--text-primary)] focus:border-[var(--accent-border)] focus:outline-none"
                />
              </label>
            </PropertyPicker>

            {/* Labels */}
            <div ref={labelsRef} class="relative">
              <div class="flex min-h-8 flex-wrap items-center gap-1.5 rounded-[var(--radius-sm)] px-1.5 py-1 max-sm:min-h-11">
                <Icon name="tag" size={13} class="shrink-0 text-[var(--text-tertiary)]" />
                <span class="w-[78px] shrink-0 text-[12px] text-[var(--text-tertiary)]">Labels</span>
                <span class="flex min-w-0 flex-1 flex-wrap items-center gap-1">
                  {taskLabels.length === 0 ? (
                    <span class="text-[12px] text-[var(--text-tertiary)]">None</span>
                  ) : (
                    taskLabels.map((label) => (
                      <LabelChip
                        key={label.id}
                        label={label}
                        removable={!readOnly}
                        onRemove$={() => {
                          const nextIds = taskLabels.filter((l) => l.id !== label.id).map((l) => l.id);
                          props.onUpdateTask$(
                            task.id,
                            nextIds.length === 0
                              ? { labelIds: [], clearLabels: true }
                              : { labelIds: nextIds, clearLabels: false },
                            task.version,
                          );
                        }}
                      />
                    ))
                  )}
                </span>
                {!readOnly ? (
                  <button
                    type="button"
                    aria-label="Add label"
                    aria-haspopup="listbox"
                    aria-expanded={labelsOpen.value}
                    disabled={taskLabels.length >= 5}
                    title={taskLabels.length >= 5 ? "Up to 5 labels" : "Add label"}
                    onClick$={() => (labelsOpen.value = !labelsOpen.value)}
                    class="inline-flex size-6 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                  >
                    <Icon name="plus" size={13} />
                  </button>
                ) : null}
              </div>
              {taskLabels.length >= 5 ? (
                <p class="px-1.5 text-[11px] text-[var(--text-tertiary)]">Up to 5 labels</p>
              ) : null}
              {labelsOpen.value ? (
                <div
                  role="listbox"
                  aria-multiselectable="true"
                  aria-label="Task labels"
                  class="ui-pop-in absolute top-[calc(100%+4px)] right-0 left-0 z-50 max-h-[320px] overflow-y-auto rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface-1)] p-1.5 shadow-[var(--shadow-1)]"
                >
                  <input
                    type="search"
                    value={labelQuery.value}
                    aria-label="Search labels"
                    placeholder="Search labels…"
                    onInput$={(event) => (labelQuery.value = (event.target as HTMLInputElement).value)}
                    class="mb-1 h-7 w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent-border)] focus:outline-none"
                  />
                  {props.labels
                    .filter((l) => l.name.toLowerCase().includes(labelQuery.value.trim().toLowerCase()))
                    .map((label) => {
                      const selected = taskLabels.some((l) => l.id === label.id);
                      return (
                        <button
                          key={label.id}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          onClick$={() => {
                            const ids = selected
                              ? taskLabels.filter((l) => l.id !== label.id).map((l) => l.id)
                              : [...taskLabels.map((l) => l.id), label.id];
                            if (!selected && taskLabels.length >= 5) return;
                            props.onUpdateTask$(
                              task.id,
                              ids.length === 0
                                ? { labelIds: [], clearLabels: true }
                                : { labelIds: ids, clearLabels: false },
                              task.version,
                            );
                          }}
                          class="flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 py-1.5 text-left text-[12.5px] text-[var(--text-secondary)] hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                        >
                          <span
                            class={cx(
                              "grid size-3.5 shrink-0 place-items-center rounded-[3px] border",
                              selected ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--text-on-accent)]" : "border-[var(--border-strong)]",
                            )}
                          >
                            {selected ? <Icon name="check" size={10} strokeWidth={3} /> : null}
                          </span>
                          <span aria-hidden="true" class={cx("size-2 rounded-full", labelDotClass(label.tone))} />
                          <span class="min-w-0 flex-1 truncate">{label.name}</span>
                        </button>
                      );
                    })}
                  {props.permissions.editTasks ? (
                    <div class="mt-1.5 border-t border-[var(--border-subtle)] pt-1.5">
                      <div class="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={newLabelName.value}
                          aria-label="New label name"
                          placeholder="New label…"
                          maxLength={24}
                          onInput$={(event) => (newLabelName.value = (event.target as HTMLInputElement).value)}
                          onKeyDown$={(event) => {
                            if (event.key === "Enter") {
                              event.preventDefault();
                              const name = newLabelName.value.trim();
                              if (name) {
                                props.onCreateLabel$(name, newLabelTone.value);
                                newLabelName.value = "";
                              }
                            }
                          }}
                          class="h-7 min-w-0 flex-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent-border)] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick$={() => {
                            const name = newLabelName.value.trim();
                            if (name) {
                              props.onCreateLabel$(name, newLabelTone.value);
                              newLabelName.value = "";
                            }
                          }}
                          class="inline-flex h-7 items-center rounded-[var(--radius-sm)] bg-[var(--surface-2)] px-2 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                        >
                          Create label
                        </button>
                      </div>
                      <div class="mt-1.5 flex items-center gap-1.5 px-0.5" role="radiogroup" aria-label="Label tone">
                        {LABEL_TONE_OPTIONS.map((tone) => (
                          <button
                            key={tone}
                            type="button"
                            role="radio"
                            aria-checked={newLabelTone.value === tone}
                            aria-label={`Tone ${tone}`}
                            onClick$={() => (newLabelTone.value = tone)}
                            class={cx(
                              "size-4 rounded-full border-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
                              labelDotClass(tone),
                              newLabelTone.value === tone ? "border-[var(--text-primary)]" : "border-transparent",
                            )}
                          />
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        </section>

        {/* Links */}
        <section class="mt-4 border-t border-[var(--border-subtle)] pt-3">
          <div class="flex items-center justify-between gap-2">
            <h3 class="font-mono text-[10px] tracking-[0.08em] text-[var(--text-tertiary)] uppercase">Links</h3>
            {!readOnly ? (
              <button
                type="button"
                onClick$={() => (linkOpen.value = !linkOpen.value)}
                class="inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] px-2 text-[12px] font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
              >
                <Icon name="plus" size={12} />
                Add link
              </button>
            ) : null}
          </div>
          {linkOpen.value ? (
            <div class="mt-1.5 flex flex-col gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] p-2.5">
              <div class="flex items-center gap-2">
                <select
                  aria-label="Link kind"
                  value={linkKind.value}
                  onChange$={(event) => (linkKind.value = (event.target as HTMLSelectElement).value as Exclude<TaskLinkKind, "unspecified">)}
                  class="h-8 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 text-[12px] text-[var(--text-primary)] focus:border-[var(--accent-border)] focus:outline-none"
                >
                  {linkKinds.map((kind) => (
                    <option key={kind} value={kind} selected={kind === linkKind.value}>
                      {LINK_KIND_META[kind].label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={linkValue.value}
                  aria-label={linkKind.value === "external_url" ? "Link URL" : "Referenced ID"}
                  placeholder={linkKind.value === "external_url" ? "https://…" : "Item ID"}
                  onInput$={(event) => (linkValue.value = (event.target as HTMLInputElement).value)}
                  class="h-8 min-w-0 flex-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent-border)] focus:outline-none"
                />
              </div>
              {linkError.value ? (
                <p role="alert" class="text-[11.5px] text-[var(--danger)]">
                  {linkError.value}
                </p>
              ) : null}
              <div class="flex justify-end gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick$={() => {
                    linkOpen.value = false;
                    linkError.value = "";
                  }}
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  onClick$={() => {
                    const value = linkValue.value.trim();
                    if (!value) {
                      linkError.value = "Enter a URL or item ID";
                      return;
                    }
                    if (linkKind.value === "external_url" && !/^https:\/\//i.test(value)) {
                      linkError.value = "Only https:// URLs are supported";
                      return;
                    }
                    props.onAddLink$(
                      task.id,
                      linkKind.value === "external_url"
                        ? { kind: linkKind.value, url: value }
                        : { kind: linkKind.value, refId: value },
                    );
                    linkValue.value = "";
                    linkError.value = "";
                    linkOpen.value = false;
                  }}
                >
                  Add link
                </Button>
              </div>
            </div>
          ) : null}
          {task.links.length === 0 && !linkOpen.value ? (
            <p class="mt-1.5 text-[12px] text-[var(--text-tertiary)]">No linked messages, docs, or links.</p>
          ) : (
            <ul class="mt-1.5 flex flex-col gap-1.5">
              {task.links.map((link) => {
                const meta = LINK_KIND_META[link.kind];
                return (
                  <li
                    key={link.id}
                    class="group flex items-start gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 py-2"
                  >
                    <Icon name={meta.icon} size={14} class="mt-0.5 shrink-0 text-[var(--text-tertiary)]" />
                    <div class="min-w-0 flex-1">
                      {link.accessible ? (
                        <>
                          <div class="flex items-center gap-1.5">
                            {link.url && link.kind === "external_url" ? (
                              <a
                                href={link.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                class="truncate text-[12.5px] font-medium text-[var(--text-primary)] hover:text-[var(--accent-text)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                              >
                                {link.title || link.url}
                              </a>
                            ) : props.onOpenLink$ ? (
                              <button
                                type="button"
                                onClick$={() => props.onOpenLink$?.(link)}
                                class="truncate text-left text-[12.5px] font-medium text-[var(--text-primary)] hover:text-[var(--accent-text)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                              >
                                {link.title || meta.label}
                              </button>
                            ) : (
                              <span class="truncate text-[12.5px] font-medium text-[var(--text-primary)]">
                                {link.title || meta.label}
                              </span>
                            )}
                          </div>
                          {link.subtitle || link.snippet ? (
                            <p class="mt-0.5 line-clamp-2 text-[11.5px] leading-snug text-[var(--text-secondary)]">
                              {link.subtitle || link.snippet}
                            </p>
                          ) : null}
                          <p class="mt-0.5 font-mono text-[10px] text-[var(--text-tertiary)]">
                            {meta.label}
                            {link.authorName ? ` · ${link.authorName}` : ""}
                          </p>
                        </>
                      ) : (
                        <p class="text-[12px] text-[var(--text-tertiary)]">Linked item unavailable</p>
                      )}
                    </div>
                    {!readOnly ? (
                      <button
                        type="button"
                        aria-label="Unlink"
                        onClick$={() => props.onRemoveLink$(link.id)}
                        class="inline-flex size-6 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] opacity-0 hover:bg-[var(--surface-3)] hover:text-[var(--danger)] group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                      >
                        <Icon name="x" size={12} />
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Attachments */}
        <section class="mt-4 border-t border-[var(--border-subtle)] pt-3">
          <div class="flex items-center justify-between gap-2">
            <h3 class="font-mono text-[10px] tracking-[0.08em] text-[var(--text-tertiary)] uppercase">
              Attachments
            </h3>
            {!readOnly && props.onUploadAttachment$ ? (
              <button
                type="button"
                onClick$={() => props.onUploadAttachment$?.(task.id)}
                class="inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] px-2 text-[12px] font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
              >
                <Icon name="paperclip" size={12} />
                Attach file
              </button>
            ) : null}
          </div>
          {task.attachments.length === 0 ? (
            <p class="mt-1.5 text-[12px] text-[var(--text-tertiary)]">No attachments.</p>
          ) : (
            <ul class="mt-1.5 flex flex-col gap-1">
              {task.attachments.map((attachment) => (
                <li
                  key={attachment.id}
                  class="group flex items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 py-1.5"
                >
                  <Icon name="paperclip" size={13} class="shrink-0 text-[var(--text-tertiary)]" />
                  <span class="min-w-0 flex-1 truncate text-[12.5px] text-[var(--text-primary)]">
                    {attachment.filename}
                  </span>
                  <span class="shrink-0 font-mono text-[10.5px] text-[var(--text-tertiary)]">
                    {formatBytes(attachment.sizeBytes)}
                  </span>
                  {!readOnly ? (
                    <button
                      type="button"
                      aria-label={`Remove attachment ${attachment.filename}`}
                      onClick$={() => props.onUnbindAttachment$(task.id, attachment.attachmentId)}
                      class="inline-flex size-6 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] hover:bg-[var(--surface-3)] hover:text-[var(--danger)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                    >
                      <Icon name="x" size={12} />
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Watchers */}
        <section class="mt-4 border-t border-[var(--border-subtle)] pt-3">
          <Switch
            size="sm"
            checked={task.watching}
            disabled={!props.permissions.watch}
            label="Watching"
            description="Get notified about comments and completion"
            aria-label="Watching task"
            onChange$={(checked) => props.onToggleWatch$(task.id, checked)}
          />
          <p class="mt-1 text-[11.5px] text-[var(--text-tertiary)]">
            You're automatically watching tasks you create, are assigned to, or comment on.
          </p>
        </section>

        {/* Comments */}
        <section ref={commentsRef} class="mt-4 border-t border-[var(--border-subtle)] pt-3">
          <h3 class="mb-2 font-mono text-[10px] tracking-[0.08em] text-[var(--text-tertiary)] uppercase">
            Comments {task.commentCount > 0 ? `(${props.comments.filter((c) => !c.deletedAt).length})` : ""}
          </h3>
          {props.commentsNextCursor && props.onLoadMoreComments$ ? (
            <button
              type="button"
              onClick$={() => props.onLoadMoreComments$?.()}
              class="mb-2 inline-flex h-7 items-center rounded-[var(--radius-sm)] px-2 text-[12px] font-medium text-[var(--accent-text)] hover:bg-[var(--accent-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            >
              Show earlier comments
            </button>
          ) : null}
          {props.loadingComments ? (
            <div aria-busy="true" class="flex flex-col gap-2">
              <div class="pm-skeleton h-12 rounded-[var(--radius-md)]" />
              <div class="pm-skeleton h-12 rounded-[var(--radius-md)]" />
            </div>
          ) : props.comments.length === 0 ? (
            <p class="text-[12.5px] text-[var(--text-tertiary)]">No comments yet.</p>
          ) : (
            <ol class="flex flex-col gap-3">
              {props.comments.map((comment) => {
                const canEdit = !comment.deletedAt && comment.authorId === props.viewerId && !props.archived;
                const canDelete =
                  !comment.deletedAt &&
                  !props.archived &&
                  (comment.authorId === props.viewerId || props.permissions.moderateComments);
                const editing = editingCommentId.value === comment.id;
                const pending = Boolean(comment.clientCommentId) && comment.id.startsWith("pending");
                if (comment.deletedAt) {
                  return (
                    <li key={comment.id} class="rounded-[var(--radius-sm)] border border-dashed border-[var(--border-subtle)] px-2.5 py-2 text-[12px] text-[var(--text-tertiary)] italic">
                      Comment deleted
                    </li>
                  );
                }
                return (
                  <li key={comment.id} class={cx("group flex gap-2.5", pending && "opacity-65")}>
                    <Avatar
                      name={authorName(comment, props.members)}
                      size="sm"
                      tone="neutral"
                      class="mt-0.5 shrink-0"
                    />
                    <div class="min-w-0 flex-1">
                      <div class="flex flex-wrap items-baseline gap-1.5">
                        <span class="text-[12.5px] font-semibold text-[var(--text-primary)]">
                          {authorName(comment, props.members)}
                        </span>
                        <span class="text-[11px] text-[var(--text-tertiary)]" title={formatDateTime(comment.createdAt)}>
                          {pending ? "Sending…" : formatRelativeTime(comment.createdAt)}
                        </span>
                        {comment.editedAt ? (
                          <span class="text-[10.5px] text-[var(--text-tertiary)]">(edited)</span>
                        ) : null}
                        <span class="ml-auto flex items-center gap-0.5 opacity-70 group-hover:opacity-100">
                          {canEdit && !editing ? (
                            <button
                              type="button"
                              aria-label="Edit comment"
                              onClick$={() => {
                                editingCommentId.value = comment.id;
                                commentEditDraft.value = comment.bodyMarkdown;
                              }}
                              class="inline-flex size-6 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                            >
                              <Icon name="edit" size={12} />
                            </button>
                          ) : null}
                          {canDelete ? (
                            <button
                              type="button"
                              aria-label="Delete comment"
                              onClick$={() => props.onDeleteComment$(comment.id, comment.version)}
                              class="inline-flex size-6 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] hover:bg-[var(--surface-2)] hover:text-[var(--danger)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                            >
                              <Icon name="trash-2" size={12} />
                            </button>
                          ) : null}
                        </span>
                      </div>
                      {editing ? (
                        <div class="mt-1 flex flex-col gap-1.5">
                          <textarea
                            value={commentEditDraft.value}
                            aria-label="Edit comment"
                            rows={3}
                            onInput$={(event) => (commentEditDraft.value = (event.target as HTMLTextAreaElement).value)}
                            class="w-full resize-y rounded-[var(--radius-sm)] border border-[var(--accent-border)] bg-[var(--surface-inset)] px-2 py-1.5 text-[13px] leading-relaxed text-[var(--text-primary)] focus:outline-none"
                          />
                          <div class="flex justify-end gap-1.5">
                            <Button size="sm" variant="ghost" onClick$={() => (editingCommentId.value = null)}>
                              Cancel
                            </Button>
                            <Button
                              size="sm"
                              onClick$={() => {
                                const next = commentEditDraft.value.trim();
                                if (!next || commentEditDraft.value === comment.bodyMarkdown) {
                                  editingCommentId.value = null;
                                  return;
                                }
                                props.onUpdateComment$(comment.id, commentEditDraft.value, comment.version);
                                editingCommentId.value = null;
                              }}
                            >
                              Save
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div class="mt-0.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                          <RichContent text={comment.bodyMarkdown} />
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </div>

      {/* Composer */}
      {props.permissions.comment && !props.archived ? (
        <div class="shrink-0 border-t border-[var(--border-subtle)] bg-[var(--surface-1)] p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <label for={`pm-comment-${task.id}`} class="sr-only">
            Write a comment
          </label>
          <textarea
            id={`pm-comment-${task.id}`}
            value={commentDraft.value}
            aria-label="Write a comment"
            rows={2}
            placeholder="Write a comment… Use @handle to mention"
            onInput$={(event) => (commentDraft.value = (event.target as HTMLTextAreaElement).value)}
            onKeyDown$={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                event.preventDefault();
                submitComment();
              }
            }}
            class="max-h-32 min-h-[52px] w-full resize-y rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 py-2 text-[13px] leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent-border)] focus:outline-none"
          />
          <div class="mt-1.5 flex items-center gap-2">
            <span class="text-[11px] text-[var(--text-tertiary)]">
              Markdown · @handle mentions
              {commentBytes > 3500 ? ` · ${commentBytes}/4,000` : ""}
            </span>
            {commentError.value ? (
              <span role="alert" class="text-[11px] text-[var(--danger)]">
                {commentError.value}
              </span>
            ) : null}
            <Button
              size="sm"
              disabled={!commentDraft.value.trim() || commentBytes > 4000}
              loading={false}
              onClick$={() => submitComment()}
              class="ml-auto"
              aria-label="Post comment"
            >
              Comment
            </Button>
          </div>
        </div>
      ) : (
        <div class="shrink-0 border-t border-[var(--border-subtle)] px-3 py-2.5 text-[12px] text-[var(--text-tertiary)]">
          {props.archived ? "This project is archived — comments are read-only." : "You don't have permission to comment."}
        </div>
      )}
    </aside>
  );
});
