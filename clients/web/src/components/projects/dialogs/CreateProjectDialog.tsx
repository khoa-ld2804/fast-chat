/* Create-project dialog: inline name/key validation and project creation submit. */
import { $, component$, useSignal, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Button } from "~/components/ui/Button";
import { Dialog } from "~/components/ui/Dialog";
import { Input } from "~/components/ui/Input";
import { cx } from "~/components/ui/cx";
import { utf8Bytes } from "../ui";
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

function projectKeyPreview(
  name: string,
  manualKey: string,
  keyEdited: boolean,
): string {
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
  if (!cleanName)
    return { ok: false, field: "name", message: "Project name is required" };
  if (Array.from(cleanName).length > 80) {
    return {
      ok: false,
      field: "name",
      message: "Project name must be 1–80 characters",
    };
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
    return {
      ok: false,
      field: "key",
      message: "That key is already used in this workspace",
    };
  }
  if (utf8Bytes(input.description) > 4000) {
    return {
      ok: false,
      field: "description",
      message: "Description exceeds 4,000 bytes",
    };
  }
  return null;
}

export const CreateProjectDialog = component$<CreateProjectDialogProps>(
  (props) => {
    const name = useSignal("");
    const key = useSignal("");
    const keyEdited = useSignal(false);
    const description = useSignal("");
    const visibility = useSignal<"workspace" | "private">("workspace");
    const submitting = useSignal(false);
    const error = useSignal("");
    const fieldError = useSignal<{ field: string; message: string } | null>(
      null,
    );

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
        fieldError.value = {
          field: invalid.field ?? "name",
          message: invalid.message ?? "Invalid input",
        };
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
          fieldError.value = {
            field: result.field,
            message: result.message ?? "Invalid input",
          };
        } else {
          error.value =
            result.message ?? "Couldn't create the project. Try again.";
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
            <p
              role="alert"
              class="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--danger-soft)] px-3 py-2 text-[12.5px] text-[var(--text-primary)]"
            >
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
            error={
              fieldError.value?.field === "name"
                ? fieldError.value.message
                : undefined
            }
            onValue$={(value) => {
              name.value = value;
              if (!keyEdited.value)
                key.value = projectKeyPreview(value, "", false);
            }}
          />
          <Input
            label="Key"
            placeholder="WEB"
            value={
              keyEdited.value
                ? key.value
                : projectKeyPreview(name.value, "", false)
            }
            maxLength={6}
            disabled={submitting.value}
            hint="Used for task IDs like WEB-12 (immutable after create)"
            invalid={fieldError.value?.field === "key"}
            error={
              fieldError.value?.field === "key"
                ? fieldError.value.message
                : undefined
            }
            onValue$={(value) => {
              keyEdited.value = true;
              key.value = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
            }}
          />
          <div class="flex flex-col gap-1.5">
            <label
              for="pm-create-project-desc"
              class="text-[12.5px] leading-none font-medium text-[var(--text-primary)]"
            >
              Description{" "}
              <span class="font-normal text-[var(--text-tertiary)]">
                (optional Markdown)
              </span>
            </label>
            <textarea
              id="pm-create-project-desc"
              rows={3}
              value={description.value}
              placeholder="What is this project about?"
              disabled={submitting.value}
              onInput$={(event) =>
                (description.value = (
                  event.target as HTMLTextAreaElement
                ).value)
              }
              class="w-full resize-y rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2 text-[13px] leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent-border)] focus:outline-none"
            />
            {fieldError.value?.field === "description" ? (
              <p role="alert" class="text-[11.5px] text-[var(--danger)]">
                {fieldError.value.message}
              </p>
            ) : null}
          </div>
          <div class="flex flex-col gap-1.5">
            <span class="text-[12.5px] font-medium text-[var(--text-primary)]">
              Visibility
            </span>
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
              Create project
            </Button>
          </div>
          {props.offline ? (
            <p class="text-right text-[11.5px] text-[var(--text-tertiary)]">
              Needs connection
            </p>
          ) : null}
        </form>
      </Dialog>
    );
  },
);
