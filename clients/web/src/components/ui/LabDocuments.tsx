import { $, component$, useSignal } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { RichContent } from "~/components/chat/RichContent";
import { Button } from "./Button";
import { cx } from "./cx";
import { LabSection, Specimen } from "./LabShell";
import { useT } from "~/data/i18n/qwik";
import "~/styles/docs.css";

const SAMPLE_DOCUMENT = `# Launch checklist

A short handbook for the week before **Design review** opens to the whole workspace.

## Before the announcement

- Freeze new copy on Tuesday at 18:00
- Verify invites with @Mina Park and #design-review
- Keep the [rollback notes](https://chat.example.com/docs/rollback) close by

> Calm, specific messages beat a loud launch. Say what changed, who it affects and where to ask.

## Day one

1. Post the checklist in #design-review
2. Pair with support on the first ten conversations
3. Collect questions in the shared document

\`Status: ready for review\` — edit this page to keep the team aligned.`;

const SAMPLE_TITLE = "Launch checklist";

type DocMode = "read" | "edit";
type DocEvent = "" | "saved" | "keep" | "reload" | "write";

const EVENT_KEYS = {
  saved: "documents.saved",
  keep: "documents.keepMine",
  reload: "documents.reload",
  write: "documents.writeDocument",
} as const;

export const LabDocuments = component$(() => {
  const t = useT();
  const mode = useSignal<DocMode>("read");
  const title = useSignal(SAMPLE_TITLE);
  const draft = useSignal(SAMPLE_DOCUMENT);
  const savedDraft = useSignal(SAMPLE_DOCUMENT);
  const savedTitle = useSignal(SAMPLE_TITLE);
  const event = useSignal<DocEvent>("");

  const markSaved = $(() => {
    savedDraft.value = draft.value;
    savedTitle.value = title.value;
    event.value = "saved";
  });

  const keepDraft = $(() => {
    event.value = "keep";
  });

  const reloadLatest = $(() => {
    draft.value = savedDraft.value;
    title.value = savedTitle.value;
    event.value = "reload";
  });

  const isDirty =
    draft.value !== savedDraft.value || title.value !== savedTitle.value;
  const wordCount = draft.value.trim()
    ? draft.value.trim().split(/\s+/).length
    : 0;
  const charCount = draft.value.length;
  const feedback = event.value ? t(EVENT_KEYS[event.value]) : "";

  return (
    <LabSection
      id="documents"
      index="10"
      title={t("documents.title")}
      intro="Document rooms hold one long-form Markdown page instead of a message stream: reading typography, an outline, a clear Edit/Save rhythm and honest conflict handling."
    >
      <Specimen
        label="doc.read"
        caption="Read mode shows the DOC badge, title, last editor and rendered Markdown only. No composer, no message list."
      >
        <div class="overflow-hidden rounded-[var(--radius-2xl)] border border-[var(--border-subtle)] bg-[var(--surface-1)]">
          <header class="flex flex-wrap items-start gap-x-4 gap-y-3 border-b border-[var(--border-subtle)] p-4 sm:px-6 sm:py-5">
            <span
              aria-hidden="true"
              class="inline-flex size-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-2)] text-[var(--text-secondary)]"
            >
              <Icon name="file-text" size={17} />
            </span>
            <div class="min-w-0 flex-1 basis-[180px]">
              <div class="flex flex-wrap items-center gap-2">
                <span class="truncate font-display text-[20px] leading-tight font-bold tracking-[-0.025em] text-[var(--text-primary)]">
                  {savedTitle.value}
                </span>
                <span class="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-2)] px-1.5 py-0.5 font-mono text-[9.5px] font-semibold tracking-[0.08em] text-[var(--text-secondary)]">
                  {t("nav.docBadge")}
                </span>
              </div>
              <p class="mt-1 text-[11.5px] leading-snug text-[var(--text-tertiary)]">
                {t("documents.editedBy", { name: "Mina Park", time: "2h" })}
              </p>
            </div>
            <Button
              size="sm"
              onClick$={() => {
                mode.value = "edit";
              }}
            >
              <Icon name="edit" size={14} />
              {t("documents.edit")}
            </Button>
          </header>

          {mode.value === "read" ? (
            <div class="grid gap-6 p-4 sm:p-6 lg:grid-cols-[minmax(0,1fr)_190px] lg:gap-8">
              <article class="docs-prose min-w-0 max-w-[620px]">
                <RichContent text={SAMPLE_DOCUMENT} />
              </article>
              <aside class="min-w-0 border-t border-[var(--border-subtle)] pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-5">
                <p class="text-[10.5px] font-semibold text-[var(--text-tertiary)]">
                  {t("documents.outline")}
                </p>
                <ul class="mt-2 flex flex-col gap-1.5 text-[12px] leading-snug text-[var(--text-secondary)]">
                  <li>
                    <a
                      class="hover:text-[var(--text-primary)] hover:underline"
                      href="#documents"
                    >
                      Launch checklist
                    </a>
                  </li>
                  <li class="pl-3">
                    <a
                      class="hover:text-[var(--text-primary)] hover:underline"
                      href="#documents"
                    >
                      Before the announcement
                    </a>
                  </li>
                  <li class="pl-3">
                    <a
                      class="hover:text-[var(--text-primary)] hover:underline"
                      href="#documents"
                    >
                      Day one
                    </a>
                  </li>
                </ul>
              </aside>
            </div>
          ) : (
            <div class="grid gap-4 p-4 sm:p-6 lg:grid-cols-2 lg:gap-6">
              <div class="min-w-0">
                <label class="block">
                  <span class="text-[10.5px] font-semibold text-[var(--text-tertiary)]">
                    {t("documents.titlePlaceholder")}
                  </span>
                  <input
                    type="text"
                    value={title.value}
                    onInput$={(_, el) => {
                      title.value = el.value;
                      event.value = "";
                    }}
                    class="mt-1.5 h-9 w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3 text-[13px] font-medium text-[var(--text-primary)] outline-none focus:border-[var(--accent-border)] focus:ring-2 focus:ring-[var(--focus-ring)]"
                  />
                </label>
                <label class="mt-3 block">
                  <span class="text-[10.5px] font-semibold text-[var(--text-tertiary)]">
                    {t("documents.source")}
                  </span>
                  <textarea
                    value={draft.value}
                    rows={10}
                    spellcheck={false}
                    onInput$={(_, el) => {
                      draft.value = el.value;
                      event.value = "";
                    }}
                    class="mt-1.5 block min-h-[220px] w-full resize-y rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] p-3 font-mono text-[12.5px] leading-relaxed text-[var(--text-primary)] outline-none focus:border-[var(--accent-border)] focus:ring-2 focus:ring-[var(--focus-ring)]"
                  />
                </label>
                <div class="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[var(--text-tertiary)]">
                  <span>{t("documents.words", { count: wordCount })}</span>
                  <span>{t("documents.characters", { count: charCount })}</span>
                </div>
              </div>

              <div class="min-w-0 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-0)] p-3 sm:p-4">
                <p class="text-[10.5px] font-semibold text-[var(--text-tertiary)]">
                  {t("documents.preview")}
                </p>
                <div class="docs-prose mt-2 max-w-none">
                  <RichContent text={draft.value} />
                </div>
              </div>

              <div class="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-3 lg:col-span-2">
                <Button
                  size="sm"
                  onClick$={() => {
                    markSaved();
                  }}
                  disabled={!isDirty}
                >
                  <Icon name="check-check" size={14} />
                  {t("documents.save")}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick$={() => {
                    mode.value = "read";
                  }}
                >
                  {t("documents.done")}
                </Button>
                <span
                  aria-live="polite"
                  class={cx(
                    "ml-auto text-[11px] font-medium",
                    isDirty
                      ? "text-[var(--warning)]"
                      : "text-[var(--text-tertiary)]",
                  )}
                >
                  {feedback ||
                    (isDirty ? t("documents.unsaved") : t("documents.saved"))}
                </span>
              </div>
            </div>
          )}
        </div>
      </Specimen>

      <Specimen
        label="doc.states"
        caption="Empty documents lead with one action, and save conflicts keep the draft visible instead of silently overwriting it."
      >
        <div class="grid gap-3 lg:grid-cols-2">
          <div class="flex min-w-0 flex-col items-start gap-2.5 rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--surface-0)] p-4 sm:p-5">
            <span
              aria-hidden="true"
              class="inline-flex size-9 items-center justify-center rounded-[var(--radius-md)] bg-[var(--surface-2)] text-[var(--text-tertiary)]"
            >
              <Icon name="file-text" size={17} />
            </span>
            <h3 class="font-display text-[18px] leading-tight font-bold tracking-[-0.02em] text-[var(--text-primary)]">
              {t("documents.emptyTitle")}
            </h3>
            <p class="max-w-[340px] text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
              {t("documents.emptyBody")}
            </p>
            <Button
              size="sm"
              variant="secondary"
              onClick$={() => {
                mode.value = "edit";
                event.value = "write";
              }}
            >
              <Icon name="edit" size={14} />
              {t("documents.writeDocument")}
            </Button>
          </div>

          <div class="min-w-0 rounded-[var(--radius-xl)] border border-[var(--warning)]/45 bg-[var(--surface-0)] p-4 sm:p-5">
            <div class="flex items-start gap-3">
              <span
                aria-hidden="true"
                class="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--warning-soft)] text-[var(--warning)]"
              >
                <Icon name="alert-circle" size={15} />
              </span>
              <div class="min-w-0">
                <h3 class="text-[13px] font-semibold text-[var(--text-primary)]">
                  {t("documents.conflictTitle")}
                </h3>
                <p class="mt-1 text-[12px] leading-relaxed text-[var(--text-secondary)]">
                  {t("documents.conflictBody")}
                </p>
                <div class="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" onClick$={keepDraft}>
                    {t("documents.keepMine")}
                  </Button>
                  <Button size="sm" variant="secondary" onClick$={reloadLatest}>
                    {t("documents.reload")}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>
        <p
          class="min-h-4 text-[11.5px] text-[var(--text-tertiary)]"
          aria-live="polite"
        >
          {feedback ? t("common.done") + ": " + feedback : ""}
        </p>
      </Specimen>
    </LabSection>
  );
});
