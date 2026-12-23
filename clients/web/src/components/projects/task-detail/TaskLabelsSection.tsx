/* Task detail labels field: selected chips, searchable multi-select popover, and inline label creation. */
import {
  $,
  component$,
  useOnDocument,
  useSignal,
  type QRL,
} from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx } from "~/components/ui/cx";
import type { Label, LabelTone } from "~/core/projects/types.ts";
import { LabelChip } from "../badges";
import type { TaskPatch } from "../types";
import { LABEL_TONE_OPTIONS, labelDotClass } from "../ui";

export interface TaskLabelsSectionProps {
  taskId: string;
  taskVersion: number;
  labels: Label[];
  taskLabels: Label[];
  readOnly: boolean;
  canCreateLabel: boolean;
  open: boolean;
  onOpenChange$: QRL<(open: boolean) => void>;
  onUpdateTask$: QRL<
    (taskId: string, patch: TaskPatch, baseVersion?: number) => void
  >;
  onCreateLabel$: QRL<(name: string, tone: LabelTone) => void>;
}

export const TaskLabelsSection = component$<TaskLabelsSectionProps>((props) => {
  const labelQuery = useSignal("");
  const newLabelName = useSignal("");
  const newLabelTone = useSignal<LabelTone>("neutral");
  const labelsRef = useSignal<HTMLDivElement>();

  useOnDocument(
    "click",
    $((event) => {
      if (props.open && !labelsRef.value?.contains(event.target as Node))
        props.onOpenChange$(false);
    }),
  );

  return (
    <>
      {/* Labels */}
      <div ref={labelsRef} class="relative">
        <div class="flex min-h-8 flex-wrap items-center gap-1.5 rounded-[var(--radius-sm)] px-1.5 py-1 max-sm:min-h-11">
          <Icon
            name="tag"
            size={13}
            class="shrink-0 text-[var(--text-tertiary)]"
          />
          <span class="w-[78px] shrink-0 text-[12px] text-[var(--text-tertiary)]">
            Labels
          </span>
          <span class="flex min-w-0 flex-1 flex-wrap items-center gap-1">
            {props.taskLabels.length === 0 ? (
              <span class="text-[12px] text-[var(--text-tertiary)]">None</span>
            ) : (
              props.taskLabels.map((label) => (
                <LabelChip
                  key={label.id}
                  label={label}
                  removable={!props.readOnly}
                  onRemove$={() => {
                    const nextIds = props.taskLabels
                      .filter((l) => l.id !== label.id)
                      .map((l) => l.id);
                    props.onUpdateTask$(
                      props.taskId,
                      nextIds.length === 0
                        ? { labelIds: [], clearLabels: true }
                        : { labelIds: nextIds, clearLabels: false },
                      props.taskVersion,
                    );
                  }}
                />
              ))
            )}
          </span>
          {!props.readOnly ? (
            <button
              type="button"
              aria-label="Add label"
              aria-haspopup="listbox"
              aria-expanded={props.open}
              disabled={props.taskLabels.length >= 5}
              title={
                props.taskLabels.length >= 5 ? "Up to 5 labels" : "Add label"
              }
              onClick$={() => props.onOpenChange$(!props.open)}
              class="inline-flex size-6 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            >
              <Icon name="plus" size={13} />
            </button>
          ) : null}
        </div>
        {props.taskLabels.length >= 5 ? (
          <p class="px-1.5 text-[11px] text-[var(--text-tertiary)]">
            Up to 5 labels
          </p>
        ) : null}
        {props.open ? (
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
              onInput$={(event) =>
                (labelQuery.value = (event.target as HTMLInputElement).value)
              }
              class="mb-1 h-7 w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent-border)] focus:outline-none"
            />
            {props.labels
              .filter((l) =>
                l.name
                  .toLowerCase()
                  .includes(labelQuery.value.trim().toLowerCase()),
              )
              .map((label) => {
                const selected = props.taskLabels.some(
                  (l) => l.id === label.id,
                );
                return (
                  <button
                    key={label.id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick$={() => {
                      const ids = selected
                        ? props.taskLabels
                            .filter((l) => l.id !== label.id)
                            .map((l) => l.id)
                        : [...props.taskLabels.map((l) => l.id), label.id];
                      if (!selected && props.taskLabels.length >= 5) return;
                      props.onUpdateTask$(
                        props.taskId,
                        ids.length === 0
                          ? { labelIds: [], clearLabels: true }
                          : { labelIds: ids, clearLabels: false },
                        props.taskVersion,
                      );
                    }}
                    class="flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 py-1.5 text-left text-[12.5px] text-[var(--text-secondary)] hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                  >
                    <span
                      class={cx(
                        "grid size-3.5 shrink-0 place-items-center rounded-[3px] border",
                        selected
                          ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--text-on-accent)]"
                          : "border-[var(--border-strong)]",
                      )}
                    >
                      {selected ? (
                        <Icon name="check" size={10} strokeWidth={3} />
                      ) : null}
                    </span>
                    <span
                      aria-hidden="true"
                      class={cx(
                        "size-2 rounded-full",
                        labelDotClass(label.tone),
                      )}
                    />
                    <span class="min-w-0 flex-1 truncate">{label.name}</span>
                  </button>
                );
              })}
            {props.canCreateLabel ? (
              <div class="mt-1.5 border-t border-[var(--border-subtle)] pt-1.5">
                <div class="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newLabelName.value}
                    aria-label="New label name"
                    placeholder="New label…"
                    maxLength={24}
                    onInput$={(event) =>
                      (newLabelName.value = (
                        event.target as HTMLInputElement
                      ).value)
                    }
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
                <div
                  class="mt-1.5 flex items-center gap-1.5 px-0.5"
                  role="radiogroup"
                  aria-label="Label tone"
                >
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
                        newLabelTone.value === tone
                          ? "border-[var(--text-primary)]"
                          : "border-transparent",
                      )}
                    />
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </>
  );
});
