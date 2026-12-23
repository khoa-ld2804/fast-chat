/* Task detail checklist section: progress summary, item toggle/edit/delete, and inline add input. */
import { $, component$, useSignal, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Checkbox } from "~/components/ui/Checkbox";
import { ProgressBar } from "~/components/ui/ProgressBar";
import { cx } from "~/components/ui/cx";
import type { ChecklistItem } from "~/core/projects/types.ts";

export interface TaskChecklistSectionProps {
  taskId: string;
  checklist: ChecklistItem[];
  readOnly: boolean;
  onAddChecklist$: QRL<(taskId: string, text: string) => void>;
  onUpdateChecklist$: QRL<
    (
      itemId: string,
      patch: { text?: string; done?: boolean },
      baseVersion: number,
    ) => void
  >;
  onDeleteChecklist$: QRL<(itemId: string) => void>;
  onAnnounce$: QRL<(message: string) => void>;
}

export const TaskChecklistSection = component$<TaskChecklistSectionProps>(
  (props) => {
    const newChecklist = useSignal("");
    const checklistInput = useSignal<HTMLInputElement>();
    const editingChecklistId = useSignal<string | null>(null);
    const checklistDraft = useSignal("");

    const checklistTotal = props.checklist.length;
    const checklistDone = props.checklist.filter((c) => c.done).length;

    const submitChecklist = $((preserveFocus: boolean) => {
      const text = newChecklist.value.trim();
      if (!text || props.readOnly) return;
      props.onAddChecklist$(props.taskId, text);
      newChecklist.value = "";
      props.onAnnounce$("Checklist item added");
      if (preserveFocus) checklistInput.value?.focus();
    });

    return (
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
          <ProgressBar
            value={(checklistDone / checklistTotal) * 100}
            tone="success"
            size="md"
            track="muted"
            label={`${checklistDone} of ${checklistTotal} checklist items done`}
            class="mt-1.5"
          />
        ) : null}
        <ul class="mt-2 flex flex-col gap-0.5">
          {props.checklist.map((item: ChecklistItem) => (
            <li
              key={item.id}
              class="group flex items-start gap-2 rounded-[var(--radius-sm)] px-1 py-1 hover:bg-[var(--surface-2)]"
            >
              <Checkbox
                checked={item.done}
                tone="success"
                aria-label={`Mark ${item.text} ${item.done ? "not done" : "done"}`}
                disabled={props.readOnly}
                onChange$={(next) =>
                  props.onUpdateChecklist$(
                    item.id,
                    { done: next },
                    item.version,
                  )
                }
                class="mt-0.5 shrink-0"
              />
              {editingChecklistId.value === item.id ? (
                <input
                  type="text"
                  value={checklistDraft.value}
                  aria-label="Checklist item text"
                  maxLength={200}
                  autoFocus
                  onInput$={(event) =>
                    (checklistDraft.value = (
                      event.target as HTMLInputElement
                    ).value)
                  }
                  onKeyDown$={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      const next = checklistDraft.value.trim();
                      if (next && next !== item.text) {
                        props.onUpdateChecklist$(
                          item.id,
                          { text: next },
                          item.version,
                        );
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
                  disabled={props.readOnly}
                  onClick$={() => {
                    editingChecklistId.value = item.id;
                    checklistDraft.value = item.text;
                  }}
                  class={cx(
                    "min-w-0 flex-1 text-left text-[12.5px] leading-snug break-words focus-visible:outline-none",
                    item.done
                      ? "text-[var(--text-tertiary)] line-through"
                      : "text-[var(--text-primary)]",
                  )}
                >
                  {item.text}
                </button>
              )}
              {!props.readOnly ? (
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
        {!props.readOnly ? (
          <div class="mt-1 flex items-center gap-1.5 rounded-[var(--radius-sm)] px-1">
            <Icon
              name="plus"
              size={12}
              class="shrink-0 text-[var(--text-tertiary)]"
            />
            <input
              ref={checklistInput}
              type="text"
              value={newChecklist.value}
              aria-label="Add checklist item"
              placeholder="Add checklist item"
              maxLength={200}
              onInput$={(event) =>
                (newChecklist.value = (event.target as HTMLInputElement).value)
              }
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
    );
  },
);
