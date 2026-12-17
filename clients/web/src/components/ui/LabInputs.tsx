import { $, component$, useSignal } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Button } from "./Button";
import { IconButton } from "./IconButton";
import { Input } from "./Input";
import { Kbd } from "./Kbd";
import { Tooltip } from "./Tooltip";
import { LabSection, Specimen } from "./LabShell";

const MAX_CHARS = 2000;

/** 03 — Text fields and the message composer. */
export const LabInputs = component$(() => {
  const draft = useSignal("");
  const sent = useSignal(0);

  const sendDraft = $(() => {
    if (draft.value.trim().length === 0) return;
    draft.value = "";
    sent.value += 1;
  });

  const canSend = draft.value.trim().length > 0;

  return (
    <LabSection
      id="inputs"
      index="03"
      title="Inputs"
      intro="Fields pair a quiet recessed well with a clear focus ring and reserved space for hints and errors, so validation never shifts the layout. The composer is the one place where typing should feel immediate."
    >
      <Specimen
        label="input"
        caption="Label above, hint or error below. The wrapper owns the border and focus ring; the inner field stays transparent."
      >
        <div class="grid gap-x-4 gap-y-3.5 sm:grid-cols-2">
          <Input
            label="Display name"
            name="display-name"
            defaultValue="Mina Park"
            hint="Shown to members of your workspace."
          />
          <Input
            label="Workspace slug"
            name="workspace-slug"
            defaultValue="design team"
            error="Use lowercase letters, numbers and dashes only."
          />
          <Input
            type="search"
            name="search"
            aria-label="Search messages, people and files"
            placeholder="Search messages, people and files"
            leading={<Icon name="search" size={16} />}
            trailing={<Kbd>⌘K</Kbd>}
            class="sm:col-span-2"
          />
          <Input
            variant="filled"
            label="Status message"
            name="status"
            defaultValue="Heads down until 14:00"
            hint="Filled fields sit on surface-2 with no border until focus."
          />
          <Input
            label="Workspace ID"
            name="workspace-id"
            defaultValue="ws_7f3a91"
            disabled
            hint="Only workspace owners can change this."
          />
        </div>
      </Specimen>

      <Specimen
        label="composer"
        caption="Two comfortable rows; longer drafts scroll inside the field. Enter or the Send button sends, Shift+Enter breaks the line, and the counter tracks the 2,000 character limit."
      >
        <div class="rounded-[var(--radius-2xl)] bg-[var(--surface-inset)] p-3">
          <div class="rounded-[var(--radius-2xl)] border border-[var(--border-strong)] bg-[var(--surface-1)] transition-[border-color,box-shadow] duration-150 focus-within:border-[var(--accent-border)] focus-within:ring-2 focus-within:ring-[color:var(--focus-ring)]">
            <textarea
              rows={2}
              maxLength={MAX_CHARS}
              value={draft.value}
              aria-label="Message #design-review"
              placeholder="Message #design-review"
              onInput$={(event) => {
                draft.value = (event.target as HTMLTextAreaElement).value;
              }}
              onKeyDown$={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
                  event.preventDefault();
                  sendDraft();
                }
              }}
              class="block w-full resize-none bg-transparent px-3.5 pt-3 pb-1 text-[13.5px] leading-relaxed text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)]"
            />
            <div class="flex items-center justify-between gap-2 px-2 pb-2">
              <div class="flex items-center gap-0.5">
                <Tooltip content="Attach a file">
                  <IconButton label="Attach a file" size="sm">
                    <Icon name="paperclip" size={16} />
                  </IconButton>
                </Tooltip>
                <Tooltip content="Add an emoji">
                  <IconButton label="Add an emoji" size="sm">
                    <Icon name="smile" size={16} />
                  </IconButton>
                </Tooltip>
                <Tooltip content="Mention someone">
                  <IconButton label="Mention someone" size="sm">
                    <Icon name="at-sign" size={16} />
                  </IconButton>
                </Tooltip>
              </div>
              <div class="flex items-center gap-2.5">
                <span class="font-mono text-[11px] text-[var(--text-tertiary)] tabular-nums">
                  {draft.value.length}/{MAX_CHARS}
                </span>
                <Button size="sm" disabled={!canSend} onClick$={() => sendDraft()}>
                  Send
                  <Icon name="send" size={14} />
                </Button>
              </div>
            </div>
          </div>
          <div class="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-1 text-[12px] text-[var(--text-tertiary)]">
            <span class="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
              <span class="inline-flex items-center gap-1.5">
                <Kbd>Enter</Kbd> to send
              </span>
              <span class="inline-flex items-center gap-1.5">
                <Kbd>⇧ Enter</Kbd> for a new line
              </span>
            </span>
            <span class="text-[11.5px] tabular-nums" aria-live="polite">
              {sent.value > 0 ? `Sent ${sent.value}, draft cleared` : "Nothing sent yet"}
            </span>
          </div>
        </div>
      </Specimen>
    </LabSection>
  );
});
