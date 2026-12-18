import { $, component$, useSignal, type QRL } from "@qwik.dev/core";
import { Button } from "~/components/ui/Button";
import { Dialog } from "~/components/ui/Dialog";
import { Input } from "~/components/ui/Input";
import { cx } from "~/components/ui/cx";

export type NewChannelKind = "text" | "voice" | "forum" | "document";

export interface CreateChannelDialogProps {
  workspaceName: string;
  existingNames: readonly string[];
  onCreate$: QRL<(name: string, topic: string, kind: NewChannelKind) => void>;
  onClose$: QRL<() => void>;
}

function normalizeChannelName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-_]/g, "")
    .replace(/^[-_]+|[-_]+$/g, "")
    .slice(0, 32);
}

/** Create a text or voice channel in the current workspace (local mock). */
export const CreateChannelDialog = component$<CreateChannelDialogProps>((props) => {
  const name = useSignal("");
  const topic = useSignal("");
  const kind = useSignal<NewChannelKind>("text");
  const error = useSignal("");

  const submit = $(() => {
    const clean = normalizeChannelName(name.value);
    if (clean.length < 2) {
      error.value = "Use at least 2 letters, numbers, hyphens or underscores.";
      return;
    }
    if (props.existingNames.some((existing) => existing.toLowerCase() === clean)) {
      error.value = `#${clean} already exists in this workspace.`;
      return;
    }
    if (topic.value.trim().length > 160) {
      error.value = "Keep the topic under 160 characters.";
      return;
    }
    props.onCreate$(clean, topic.value.trim(), kind.value);
  });

  return (
    <Dialog
      open={true}
      onOpenChange$={(open) => {
        if (!open) props.onClose$();
      }}
      title="Create a channel"
      description={`Channels, forums and docs in ${props.workspaceName} are open to every workspace member.`}
    >
      <form
        class="flex flex-col gap-4"
        preventdefault:submit
        onSubmit$={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div class="flex flex-col gap-1.5">
          <span class="text-[12.5px] font-medium text-[var(--text-primary)]">Channel type</span>
          <div role="group" aria-label="Channel type" class="grid grid-cols-2 gap-1 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-2)] p-1">
            {(["text", "voice", "forum", "document"] as const).map((option) => {
              const active = kind.value === option;
              return (
                <button
                  key={option}
                  type="button"
                  aria-pressed={active}
                  onClick$={() => {
                    kind.value = option;
                  }}
                  class={cx(
                    "inline-flex min-h-8 min-w-0 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] px-2 py-1 text-center text-[12px] font-semibold leading-tight transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
                    active
                      ? "bg-[var(--accent)] text-[var(--text-on-accent)]"
                      : "text-[var(--text-secondary)] hover:bg-[var(--surface-1)] hover:text-[var(--text-primary)]",
                  )}
                >
                  {option === "text" ? "Text channel" : option === "voice" ? "Voice room" : option === "forum" ? "Forum" : "Document"}
                </button>
              );
            })}
          </div>
        </div>
        <Input
          label="Channel name"
          placeholder={
            kind.value === "voice"
              ? "design-standup"
              : kind.value === "forum"
                ? "design-review"
                : kind.value === "document"
                  ? "design-notes"
                  : "release-notes"
          }
          value={name.value}
          maxLength={32}
          required
          invalid={!!error.value}
          error={error.value || undefined}
          hint={
            error.value
              ? undefined
              : kind.value === "voice"
                ? "Shown in the Voice rooms group. Lowercase, numbers and hyphens."
                : kind.value === "forum"
                  ? "A discussion board with posts, votes and nested replies."
                  : kind.value === "document"
                    ? "A shared Markdown document with explicit saves and revision history."
                    : "People join from the channel header. Lowercase, numbers and hyphens."
          }
          onValue$={(value) => {
            name.value = value;
            error.value = "";
          }}
        />
        <Input
          label="Topic (optional)"
          placeholder="What is this channel about?"
          value={topic.value}
          maxLength={160}
          hint={`${topic.value.length}/160 · shown in the channel header and browser.`}
          onValue$={(value) => {
            topic.value = value;
          }}
        />
        <div class="flex items-center justify-end gap-2 pt-1 max-sm:flex-col-reverse max-sm:items-stretch">
          <Button variant="ghost" size="sm" onClick$={() => props.onClose$()}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="sm">
            Create channel
          </Button>
        </div>
      </form>
    </Dialog>
  );
});
