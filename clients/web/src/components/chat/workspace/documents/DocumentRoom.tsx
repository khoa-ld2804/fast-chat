/* Document room: read renderer, shared Markdown editor with Write/Preview tabs,
 * explicit optimistic save, conflict recovery and unsaved-changes guards. */

import {
  $,
  component$,
  isBrowser,
  useOnDocument,
  useSignal,
  useVisibleTask$,
  type QRL,
} from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Button } from "~/components/ui/Button";
import { Dialog } from "~/components/ui/Dialog";
import { cx, focusRing } from "~/components/ui/cx";
import { useDocumentRoom } from "~/data/documents";
import type { DocumentRoomActions } from "~/data/documents";
import {
  documentStatusMessage,
  selectDocumentView,
  type DocState,
} from "~/core/documents";
import { MarkdownEditor } from "./MarkdownEditor";
import { SafeMarkdown } from "./SafeMarkdown";

export interface DocumentRoomViewProps {
  state: DocState;
  actions: DocumentRoomActions;
}

function formatNumber(value: number): string {
  return String(Math.max(0, Math.trunc(value))).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function errorMessage(state: DocState): string {
  const error = state.error;
  if (!error) return "";
  switch (error.reason) {
    case "conflict":
      return error.currentRevision !== undefined
        ? `A newer revision (${error.currentRevision}) is on the server. Your draft is kept.`
        : "A newer revision is on the server. Your draft is kept.";
    case "document_title_too_long":
      return "Title is too long — max 160 characters. Your draft is kept.";
    case "document_title_invalid":
      return "Title contains characters that are not allowed. Your draft is kept.";
    case "document_body_too_long":
      return "Document is too large — max 100,000 bytes. Your draft is kept.";
    case "document_body_invalid":
      return "Document contains control characters that are not allowed.";
    case "not_allowed":
      return "You have read-only access to this document.";
    case "document_not_found":
    case "room_not_found":
      return "This document could not be found.";
    default:
      return "Could not save the document. Your draft is kept — try again.";
  }
}

const ReadToolbarButton = component$<{ onEdit$: QRL<() => void>; label?: string }>((props) => (
  <Button
    variant="primary"
    size="md"
    class="h-9 max-sm:h-11"
    onClick$={props.onEdit$}
    aria-label={props.label ?? "Edit document"}
  >
    <Icon name="edit" size={14} />
    {props.label ?? "Edit"}
  </Button>
));

export const DocumentRoomView = component$<DocumentRoomViewProps>((props) => {
  const view = selectDocumentView(props.state);
  const confirm = useSignal<"cancel" | "reload" | null>(null);

  const requestSave = $(() => {
    const state = props.state;
    if (state.mode === "read" || state.saving || !state.canEdit) return;
    if (state.error?.reason === "conflict") return;
    if (!state.dirty && state.status !== "error") return;
    props.actions.onSave$();
  });

  const requestCancel = $(() => {
    const state = props.state;
    if (state.saving) return;
    if (state.dirty) {
      confirm.value = "cancel";
      return;
    }
    props.actions.onCancel$();
  });

  const requestReload = $(() => {
    if (props.state.dirty) {
      confirm.value = "reload";
      return;
    }
    props.actions.onReloadLatest$();
  });

  const confirmAction = $(() => {
    const action = confirm.value;
    confirm.value = null;
    if (action === "reload") props.actions.onReloadLatest$();
    else if (action === "cancel") props.actions.onCancel$();
  });

  useOnDocument(
    "keydown",
    $((event) => {
      const keyboard = event as KeyboardEvent;
      if (
        (keyboard.ctrlKey || keyboard.metaKey) &&
        !keyboard.altKey &&
        keyboard.key.toLowerCase() === "s"
      ) {
        if (props.state.mode === "read") return;
        // eslint-disable-next-line qwik/no-async-prevent-default
        keyboard.preventDefault();
        requestSave();
      }
    }),
  );

  // Guard reload/navigation while edits are dirty; cleared automatically on save.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    if (!isBrowser) return;
    const dirty = track(() => props.state.dirty);
    const mode = track(() => props.state.mode);
    if (!dirty || mode === "read") return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    cleanup(() => window.removeEventListener("beforeunload", onBeforeUnload));
  });

  const editing = props.state.mode !== "read";
  const previewTab = props.state.mode === "preview";
  const saving = props.state.saving;
  const conflict = view.conflict;
  const saveDisabled =
    !view.canSave || (!props.state.dirty && props.state.status !== "error");
  const statusText = editing
    ? stateEditingStatus(props.state)
    : view.updatedLabel;

  const dialogCopy =
    confirm.value === "reload"
      ? {
          title: "Reload latest revision?",
          description:
            "This discards your unsaved local draft and replaces it with the latest saved document on the server. This cannot be undone.",
          action: "Reload latest",
          variant: "primary" as const,
        }
      : {
          title: "Discard unsaved changes?",
          description:
            "Your edits to this document have not been saved. Discarding them returns to the last saved revision.",
          action: "Discard changes",
          variant: "danger" as const,
        };

  return (
    <div class="flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden bg-[var(--surface-0)] text-[var(--text-primary)]">
      <header class="flex shrink-0 flex-col gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-0)] px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-5 sm:py-3">
        <div class="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden="true"
            class="grid size-9 shrink-0 place-items-center rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-1)] text-[var(--text-secondary)]"
          >
            <Icon name="file-text" size={17} />
          </span>
          <div class="min-w-0 flex-1">
            <div class="flex min-w-0 items-center gap-2">
              <h1 class="min-w-0 truncate font-display text-[16px] leading-tight font-extrabold tracking-[-0.02em] text-[var(--text-primary)] sm:text-[18px]">
                {editing ? view.draftDisplayTitle : view.displayTitle}
              </h1>
              <span class="inline-flex h-5 shrink-0 items-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-2)] px-1.5 font-mono text-[9.5px] leading-none font-semibold tracking-[0.08em] text-[var(--text-secondary)]">
                DOC
              </span>
            </div>
            <p
              class="mt-0.5 flex min-w-0 items-center gap-1.5 truncate text-[11px] leading-tight text-[var(--text-tertiary)]"
              aria-live="polite"
            >
              {editing ? (
                <>
                  {saving ? <Dot tone="accent" /> : null}
                  {!saving && props.state.status === "saved" && !props.state.dirty ? (
                    <Dot tone="success" />
                  ) : null}
                  {!saving && props.state.dirty ? <Dot tone="warning" /> : null}
                  <span class="truncate">{statusText}</span>
                </>
              ) : (
                <span class="truncate">{view.updatedLabel}</span>
              )}
            </p>
          </div>
        </div>
        {editing ? (
          <span class="ml-auto hidden shrink-0 items-center gap-1.5 font-mono text-[10px] tabular-nums text-[var(--text-tertiary)] sm:inline-flex">
            rev {props.state.revision}
          </span>
        ) : (
          <div class="ml-auto flex shrink-0 items-center gap-2">
            {view.canEdit ? <ReadToolbarButton onEdit$={props.actions.onEdit$} /> : null}
          </div>
        )}
      </header>

      {!editing ? (
        <div class="min-h-0 min-w-0 flex-1 overflow-y-auto">
          {view.isEmpty ? (
            <div class="mx-auto flex max-w-[520px] flex-col items-center px-5 py-16 text-center sm:py-24">
              <span
                aria-hidden="true"
                class="grid size-12 place-items-center rounded-[var(--radius-xl)] border border-dashed border-[var(--border-strong)] bg-[var(--surface-1)] text-[var(--text-tertiary)]"
              >
                <Icon name="file-text" size={22} />
              </span>
              <h2 class="mt-4 font-display text-[20px] font-extrabold tracking-[-0.02em] text-[var(--text-primary)]">
                This document is empty
              </h2>
              <p class="mt-1.5 max-w-[42ch] text-[13px] leading-relaxed text-[var(--text-secondary)]">
                Start writing to turn this page into the shared source of truth for the room.
              </p>
              {view.canEdit ? (
                <div class="mt-5">
                  <Button
                    variant="primary"
                    size="md"
                    class="h-10 max-sm:h-11"
                    onClick$={props.actions.onEdit$}
                  >
                    <Icon name="edit" size={14} />
                    Write document
                  </Button>
                </div>
              ) : (
                <p class="mt-3 text-[12px] text-[var(--text-tertiary)]">
                  You have read-only access to this page.
                </p>
              )}
            </div>
          ) : (
            <article class="mx-auto min-w-0 w-full max-w-[920px] px-3 py-3.5 sm:px-6 sm:py-5">
              <div class="min-w-0 rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--surface-1)] px-4 py-4 sm:px-7 sm:py-6">
                <SafeMarkdown source={props.state.bodyMarkdown} density="page" />
              </div>
            </article>
          )}
        </div>
      ) : (
        <section class="flex min-h-0 min-w-0 flex-1 flex-col" aria-label="Edit document">
          <div class="min-h-0 min-w-0 flex-1 overflow-y-auto">
            <div class="mx-auto flex w-full max-w-[960px] flex-col gap-3 px-3 py-3.5 sm:gap-4 sm:px-6 sm:py-5">
              <div class="min-w-0">
                <div class="mb-1.5 flex items-center justify-between gap-2">
                  <label
                    for="document-title"
                    class="text-[11px] font-semibold tracking-wide text-[var(--text-secondary)] uppercase"
                  >
                    Title
                  </label>
                  <span
                    class={cx(
                      "font-mono text-[10px] tabular-nums",
                      view.titleLength > view.titleLimit
                        ? "text-[var(--danger)]"
                        : "text-[var(--text-tertiary)]",
                    )}
                  >
                    {view.titleLength}/{view.titleLimit}
                  </span>
                </div>
                <input
                  id="document-title"
                  type="text"
                  value={props.state.draftTitle}
                  placeholder="Untitled document"
                  disabled={saving || !props.state.canEdit}
                  aria-invalid={view.titleError ? "true" : undefined}
                  aria-describedby={view.titleError ? "document-title-error" : undefined}
                  onInput$={(event) => {
                    props.actions.onTitleInput$((event.target as HTMLInputElement).value);
                  }}
                  class={cx(
                    "h-11 w-full min-w-0 rounded-[var(--radius-lg)] border bg-[var(--surface-1)] px-3.5 text-[15px] font-semibold text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] transition-colors duration-150 focus:outline-none disabled:opacity-60",
                    view.titleError
                      ? "border-[var(--danger)]"
                      : "border-[var(--border-subtle)] focus:border-[var(--accent-border)]",
                  )}
                />
                {view.titleError ? (
                  <p
                    id="document-title-error"
                    role="alert"
                    class="mt-1 text-[11.5px] text-[var(--danger)]"
                  >
                    {view.titleError}
                  </p>
                ) : null}
              </div>

              <div class="flex min-h-[340px] min-w-0 flex-col overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--surface-1)] sm:min-h-[420px]">
                <div class="flex min-w-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-1)] px-2 py-1.5 sm:px-3">
                  <div
                    role="tablist"
                    aria-label="Document editor mode"
                    class="inline-flex items-center gap-0.5 rounded-[var(--radius-md)] bg-[var(--surface-2)] p-0.5"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={!previewTab}
                      aria-controls="document-write-panel"
                      onClick$={() => props.actions.onSetMode$("edit")}
                      class={cx(
                        "inline-flex h-9 items-center rounded-[var(--radius-sm)] px-3 text-[12px] font-semibold transition-colors duration-150 sm:h-8",
                        !previewTab
                          ? "bg-[var(--surface-0)] text-[var(--text-primary)] shadow-sm"
                          : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                        focusRing,
                      )}
                    >
                      Write
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={previewTab}
                      aria-controls="document-preview-panel"
                      onClick$={() => props.actions.onSetMode$("preview")}
                      class={cx(
                        "inline-flex h-9 items-center rounded-[var(--radius-sm)] px-3 text-[12px] font-semibold transition-colors duration-150 sm:h-8",
                        previewTab
                          ? "bg-[var(--surface-0)] text-[var(--text-primary)] shadow-sm"
                          : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                        focusRing,
                      )}
                    >
                      Preview
                    </button>
                  </div>
                  <span class="hidden font-mono text-[10px] tabular-nums text-[var(--text-tertiary)] sm:inline">
                    {formatNumber(view.bodyBytes)} / {formatNumber(view.bodyLimit)} bytes
                  </span>
                  <span class="font-mono text-[10px] tabular-nums text-[var(--text-tertiary)] sm:hidden">
                    {formatNumber(view.bodyBytes)} B
                  </span>
                </div>

                {props.state.error ? (
                  <div
                    role="alert"
                    class={cx(
                      "flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-[12px] leading-snug",
                      conflict
                        ? "border-[var(--warning)] bg-[var(--warning-soft)] text-[var(--text-primary)]"
                        : "border-[var(--danger)] bg-[var(--danger-soft)] text-[var(--text-primary)]",
                    )}
                  >
                    <span class="flex min-w-0 flex-1 items-start gap-1.5">
                      <Icon
                        name={conflict ? "alert-circle" : "alert-circle"}
                        size={14}
                        class={cx(
                          "mt-0.5 shrink-0",
                          conflict ? "text-[var(--warning)]" : "text-[var(--danger)]",
                        )}
                      />
                      <span class="min-w-0 break-words">{errorMessage(props.state)}</span>
                    </span>
                    <span class="flex shrink-0 items-center gap-1">
                      {conflict ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          class="h-8"
                          onClick$={requestReload}
                        >
                          Reload latest
                        </Button>
                      ) : (
                        <button
                          type="button"
                          aria-label="Dismiss save error"
                          title="Dismiss"
                          onClick$={props.actions.onDismissError$}
                          class={cx(
                            "grid size-8 place-items-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
                            focusRing,
                          )}
                        >
                          <Icon name="x" size={13} />
                        </button>
                      )}
                    </span>
                  </div>
                ) : null}

                {view.bodyError ? (
                  <p
                    role="alert"
                    class="border-b border-[var(--danger)] bg-[var(--danger-soft)] px-3 py-2 text-[12px] leading-snug text-[var(--text-primary)]"
                  >
                    {view.bodyError}
                  </p>
                ) : null}

                {previewTab ? (
                  <div
                    id="document-preview-panel"
                    role="tabpanel"
                    aria-label="Document preview"
                    class="min-h-0 min-w-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5"
                  >
                    {props.state.draftBodyMarkdown.trim().length > 0 ? (
                      <SafeMarkdown
                        source={props.state.draftBodyMarkdown}
                        density="page"
                      />
                    ) : (
                      <p class="text-[13px] text-[var(--text-tertiary)]">
                        Nothing to preview yet. Switch to Write to add Markdown.
                      </p>
                    )}
                  </div>
                ) : (
                  <div
                    id="document-write-panel"
                    role="tabpanel"
                    aria-label="Markdown source"
                    class="flex min-h-0 min-w-0 flex-1 flex-col"
                  >
                    <MarkdownEditor
                      id="document-markdown"
                      value={props.state.draftBodyMarkdown}
                      onInput$={props.actions.onBodyInput$}
                      label="Document Markdown"
                      placeholder="Write Markdown here…"
                      disabled={saving || !props.state.canEdit}
                      textareaClass="min-h-[260px] sm:min-h-[340px]"
                    />
                  </div>
                )}
              </div>

              {props.state.error && props.state.error.reason !== "conflict" ? (
                <p class="text-[11px] text-[var(--text-tertiary)]">
                  Draft kept locally · last saved revision {props.state.revision}
                </p>
              ) : (
                <p class="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-[var(--text-tertiary)]">
                  <span>Ctrl/⌘+S saves</span>
                  <span aria-hidden="true">·</span>
                  <span>Ctrl/⌘+B bold · I italic · E code · K link</span>
                  <span aria-hidden="true">·</span>
                  <span class="font-mono">rev {props.state.revision}</span>
                </p>
              )}
            </div>
          </div>

          <footer class="sticky bottom-0 z-20 flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-[var(--border-subtle)] bg-[var(--surface-0)] px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:px-6">
            <p
              class="min-w-0 flex-1 basis-40 truncate text-[11.5px] text-[var(--text-secondary)]"
              aria-live="polite"
            >
              {documentStatusMessage(props.state)}
            </p>
            <div class="flex shrink-0 items-center gap-1.5 max-sm:ml-auto">
              <Button
                variant="ghost"
                size="md"
                class="h-9 max-sm:h-11"
                disabled={saving}
                onClick$={requestCancel}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="md"
                class="h-9 max-sm:h-11"
                loading={saving}
                disabled={saveDisabled}
                onClick$={requestSave}
              >
                {saving ? "Saving…" : "Save"}
              </Button>
            </div>
          </footer>
        </section>
      )}

      <Dialog
        open={confirm.value !== null}
        onOpenChange$={(open) => {
          if (!open) confirm.value = null;
        }}
        title={dialogCopy.title}
        description={dialogCopy.description}
        footer={
          <>
            <Button
              variant="ghost"
              size="md"
              class="max-sm:h-11"
              onClick$={() => {
                confirm.value = null;
              }}
            >
              Keep editing
            </Button>
            <Button
              variant={dialogCopy.variant}
              size="md"
              class="max-sm:h-11"
              onClick$={confirmAction}
            >
              {dialogCopy.action}
            </Button>
          </>
        }
      />
    </div>
  );
});

function stateEditingStatus(state: DocState): string {
  if (state.saving) return "Saving…";
  if (state.error?.reason === "conflict") {
    const revision = state.error.currentRevision;
    return revision !== undefined
      ? `Newer revision ${revision} available`
      : "Newer revision available";
  }
  if (state.error) return "Save failed — draft kept";
  if (state.status === "saved" && !state.dirty) return "Saved";
  if (state.dirty) return "Unsaved changes";
  return `Editing · revision ${state.revision}`;
}

const Dot = component$<{ tone: "accent" | "success" | "warning" }>((props) => (
  <span
    aria-hidden="true"
    class={cx(
      "inline-block size-1.5 shrink-0 rounded-full",
      props.tone === "accent" && "bg-[var(--accent)]",
      props.tone === "success" && "bg-[var(--success)]",
      props.tone === "warning" && "bg-[var(--warning)]",
    )}
  />
));

export interface DocumentRoomProps {
  roomId: string;
  viewerName?: string;
  canEdit?: boolean;
  empty?: boolean;
  title?: string;
  bodyMarkdown?: string;
  revision?: number;
  updatedBy?: string;
  updatedAt?: string;
  updatedAtLabel?: string;
}

/** Live document room slice: controller + view, ready for Workspace mounting. */
export const DocumentRoom = component$<DocumentRoomProps>((props) => {
  const controller = useDocumentRoom(props.roomId, {
    canEdit: props.canEdit,
    empty: props.empty,
    title: props.title,
    bodyMarkdown: props.bodyMarkdown,
    revision: props.revision,
    updatedBy: props.updatedBy,
    updatedAt: props.updatedAt,
    updatedAtLabel: props.updatedAtLabel,
    viewerName: props.viewerName,
  });
  return <DocumentRoomView state={controller.view} actions={controller.actions} />;
});
