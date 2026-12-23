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
import { Button } from "~/components/ui/Button";
import { Switch } from "~/components/ui/Switch";
import type {
  CallerPermissions,
  Label,
  LabelTone,
  Project,
  ProjectMember,
  ProjectSection,
  TaskComment,
  TaskDetail,
  TaskLink,
  TaskLinkKind,
} from "~/core/projects/types.ts";
import { TASK_TITLE_MAX } from "~/core/projects/types.ts";
import { KeyBadge } from "./badges";
import type { TaskPatch } from "./types";
import { nextPriority, taskKey } from "./ui";
import { TaskAttachmentsSection } from "./task-detail/TaskAttachmentsSection";
import { TaskChecklistSection } from "./task-detail/TaskChecklistSection";
import { TaskCommentComposer } from "./task-detail/TaskCommentComposer";
import { TaskCommentsSection } from "./task-detail/TaskCommentsSection";
import { TaskLabelsSection } from "./task-detail/TaskLabelsSection";
import { TaskLinksSection } from "./task-detail/TaskLinksSection";
import { TaskPropertiesSection } from "./task-detail/TaskPropertiesSection";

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
  onUpdateTask$: QRL<
    (taskId: string, patch: TaskPatch, baseVersion?: number) => void
  >;
  onMoveTask$: QRL<
    (
      taskId: string,
      targetSectionId: string,
      afterTaskId?: string | null,
    ) => void
  >;
  onDeleteTask$: QRL<(taskId: string) => void>;
  onToggleWatch$: QRL<(taskId: string, watching: boolean) => void>;
  onAddChecklist$: QRL<(taskId: string, text: string) => void>;
  onUpdateChecklist$: QRL<
    (
      itemId: string,
      patch: { text?: string; done?: boolean },
      baseVersion: number,
    ) => void
  >;
  onDeleteChecklist$: QRL<(itemId: string) => void>;
  onCreateComment$: QRL<(taskId: string, bodyMarkdown: string) => void>;
  onUpdateComment$: QRL<
    (commentId: string, bodyMarkdown: string, baseVersion: number) => void
  >;
  onDeleteComment$: QRL<(commentId: string, baseVersion: number) => void>;
  onLoadMoreComments$?: QRL<() => void>;
  onAddLink$: QRL<
    (
      taskId: string,
      input: {
        kind: Exclude<TaskLinkKind, "unspecified">;
        refId?: string;
        url?: string;
      },
    ) => void
  >;
  onRemoveLink$: QRL<(linkId: string) => void>;
  onUnbindAttachment$: QRL<(taskId: string, attachmentId: string) => void>;
  onUploadAttachment$?: QRL<(taskId: string) => void>;
  onCreateLabel$: QRL<(name: string, tone: LabelTone) => void>;
  onOpenLink$?: QRL<(link: TaskLink) => void>;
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

  /* labels */
  const labelsOpen = useSignal(false);

  /* links */
  const linkOpen = useSignal(false);

  const panelRef = useSignal<HTMLElement>();
  const announcement = useSignal("");
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    const previous = document.activeElement as HTMLElement | null;
    const heading = panelRef.value?.querySelector<HTMLElement>(
      "[data-pm-panel-heading]",
    );
    heading?.focus();
    cleanup(() => {
      if (previous && typeof previous.focus === "function") previous.focus();
    });
  });

  useOnDocument(
    "keydown",
    $((event) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable === true;
      if (
        event.key === "Escape" &&
        !typing &&
        !editingTitle.value &&
        !editingDesc.value &&
        !labelsOpen.value &&
        !linkOpen.value
      ) {
        props.onClose$();
        return;
      }
      if (
        (event.key === "p" || event.key === "P") &&
        !typing &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !readOnly
      ) {
        event.preventDefault();
        props.onUpdateTask$(
          task.id,
          { priority: nextPriority(task.priority) },
          task.version,
        );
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
    props.onUpdateTask$(
      task.id,
      { descriptionMarkdown: descDraft.value },
      task.version,
    );
  });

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
  const setLabelsOpen$ = $((open: boolean) => {
    labelsOpen.value = open;
  });
  const setLinkOpen$ = $((open: boolean) => {
    linkOpen.value = open;
  });
  const announce$ = $((message: string) => {
    announcement.value = message;
  });

  return (
    <aside
      ref={panelRef}
      role="complementary"
      aria-label="Task details"
      data-task-id={task.id}
      class="flex h-full w-full min-w-0 shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--surface-1)] lg:w-[400px] xl:w-[420px]"
      onKeyDown$={(event) => {
        if (event.key === "Escape" && event.target === event.currentTarget)
          props.onClose$();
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
                onInput$={(event) =>
                  (titleDraft.value = (event.target as HTMLInputElement).value)
                }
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
            <p class="text-[12.5px] text-[var(--text-tertiary)]">
              No description yet.
            </p>
          )}
        </section>

        {/* Checklist */}
        <TaskChecklistSection
          taskId={task.id}
          checklist={task.checklist}
          readOnly={readOnly}
          onAddChecklist$={props.onAddChecklist$}
          onUpdateChecklist$={props.onUpdateChecklist$}
          onDeleteChecklist$={props.onDeleteChecklist$}
          onAnnounce$={announce$}
        />
        {/* Properties */}
        <section class="mt-4 border-t border-[var(--border-subtle)] pt-3">
          <h3 class="mb-1 font-mono text-[10px] tracking-[0.08em] text-[var(--text-tertiary)] uppercase">
            Properties
          </h3>
          <div class="flex flex-col gap-0.5">
            <TaskPropertiesSection
              task={task}
              sections={props.sections}
              members={props.members}
              viewerId={props.viewerId}
              today={props.today}
              readOnly={readOnly}
              onMoveTask$={props.onMoveTask$}
              onUpdateTask$={props.onUpdateTask$}
            />
            <TaskLabelsSection
              taskId={task.id}
              taskVersion={task.version}
              labels={props.labels}
              taskLabels={taskLabels}
              readOnly={readOnly}
              canCreateLabel={props.permissions.editTasks}
              open={labelsOpen.value}
              onOpenChange$={setLabelsOpen$}
              onUpdateTask$={props.onUpdateTask$}
              onCreateLabel$={props.onCreateLabel$}
            />
          </div>
        </section>

        {/* Links */}
        <TaskLinksSection
          taskId={task.id}
          links={task.links}
          readOnly={readOnly}
          open={linkOpen.value}
          onOpenChange$={setLinkOpen$}
          onAddLink$={props.onAddLink$}
          onRemoveLink$={props.onRemoveLink$}
          onOpenLink$={props.onOpenLink$}
        />

        {/* Attachments */}
        <TaskAttachmentsSection
          taskId={task.id}
          attachments={task.attachments}
          readOnly={readOnly}
          onUploadAttachment$={props.onUploadAttachment$}
          onUnbindAttachment$={props.onUnbindAttachment$}
        />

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
            You're automatically watching tasks you create, are assigned to, or
            comment on.
          </p>
        </section>

        {/* Comments */}
        <TaskCommentsSection
          commentCount={task.commentCount}
          comments={props.comments}
          commentsNextCursor={props.commentsNextCursor}
          loadingComments={props.loadingComments}
          members={props.members}
          viewerId={props.viewerId}
          archived={props.archived}
          permissions={props.permissions}
          onLoadMoreComments$={props.onLoadMoreComments$}
          onUpdateComment$={props.onUpdateComment$}
          onDeleteComment$={props.onDeleteComment$}
        />
      </div>

      {/* Composer */}
      <TaskCommentComposer
        taskId={task.id}
        canComment={props.permissions.comment}
        archived={props.archived}
        onCreateComment$={props.onCreateComment$}
      />
    </aside>
  );
});
