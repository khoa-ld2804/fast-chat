/* Section add / rename / delete dialog with target-section selection on delete. */
import {
  $,
  component$,
  useSignal,
  useVisibleTask$,
  type QRL,
} from "@qwik.dev/core";
import { Button } from "~/components/ui/Button";
import { Dialog } from "~/components/ui/Dialog";
import { cx } from "~/components/ui/cx";
import type { ProjectSection, SectionKind } from "~/core/projects/types.ts";
import { sectionKindMeta } from "../ui";
import type { SubmitResult } from "./CreateProjectDialog.tsx";
export interface SectionDialogProps {
  mode: "add" | "rename" | "delete";
  section?: ProjectSection;
  sections: ProjectSection[];
  /** Number of tasks currently in the section being deleted. */
  sectionTaskCount?: number;
  afterSectionId?: string | null;
  onClose$: QRL<() => void>;
  onAdd$: QRL<
    (
      name: string,
      kind: Exclude<SectionKind, "unspecified">,
    ) => Promise<SubmitResult>
  >;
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
      const mustChooseTarget =
        others.length > 0 &&
        ((props.sectionTaskCount ?? 0) > 0 || props.section?.kind === "done");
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
    props.mode === "add"
      ? "Add section"
      : props.mode === "rename"
        ? "Rename section"
        : "Delete section";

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
          <p
            role="alert"
            class="rounded-[var(--radius-sm)] bg-[var(--danger-soft)] px-3 py-2 text-[12.5px] text-[var(--text-primary)]"
          >
            {error.value}
          </p>
        ) : null}
        {props.mode === "delete" ? (
          <>
            {others.length === 0 ? (
              <p class="text-[12.5px] text-[var(--text-secondary)]">
                A project needs at least one section, so this section can't be
                deleted.
              </p>
            ) : (props.sectionTaskCount ?? 0) === 0 &&
              props.section?.kind !== "done" ? (
              <p class="text-[12.5px] text-[var(--text-secondary)]">
                This section has no tasks. Deleting it removes the column from
                the board.
              </p>
            ) : (
              <div class="flex flex-col gap-1.5">
                <span class="text-[12.5px] font-medium text-[var(--text-primary)]">
                  Move tasks to
                </span>
                <div
                  role="radiogroup"
                  aria-label="Target section"
                  class="flex flex-col gap-1"
                >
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
                        <span
                          class={cx(
                            "size-1.5 rounded-full",
                            sectionKindMeta(section.kind).dotClass,
                          )}
                        />
                        {section.name}
                        <span class="ml-auto font-mono text-[10px] text-[var(--text-tertiary)]">
                          {section.kind === "done"
                            ? "Done"
                            : section.kind === "in_progress"
                              ? "In progress"
                              : "To do"}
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
              <label
                for="pm-section-name"
                class="text-[12.5px] leading-none font-medium text-[var(--text-primary)]"
              >
                Name
              </label>
              <input
                ref={nameRef}
                id="pm-section-name"
                type="text"
                value={name.value}
                maxLength={48}
                disabled={submitting.value}
                onInput$={(event) =>
                  (name.value = (event.target as HTMLInputElement).value)
                }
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
                <span class="text-[12.5px] font-medium text-[var(--text-primary)]">
                  Kind
                </span>
                <div
                  role="radiogroup"
                  aria-label="Section kind"
                  class="grid grid-cols-3 gap-1 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-2)] p-1"
                >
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
                        <span
                          class={cx(
                            "size-1.5 rounded-full",
                            sectionKindMeta(option).dotClass,
                          )}
                        />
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
            variant={props.mode === "delete" ? "danger" : "primary"}
            loading={submitting.value}
            disabled={
              submitting.value ||
              (props.mode === "delete" && others.length === 0)
            }
          >
            {props.mode === "delete"
              ? "Delete section"
              : props.mode === "add"
                ? "Add section"
                : "Save"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
});
