/* Pure document state transitions: drafts, explicit save, revision conflict. Pure TS. */

import type {
  DocState,
  DocumentError,
  DocumentInitOptions,
  DocumentMode,
  DocumentPendingSave,
  DocumentRecord,
  DocumentUpdateInput,
} from "./types.ts";
import { DOCUMENT_UNTITLED, documentError } from "./types.ts";
import {
  validateDocumentBody,
  validateDocumentTitle,
} from "./validation.ts";

export function createDocumentRecord(
  roomId: string,
  overrides: Partial<DocumentRecord> = {},
): DocumentRecord {
  return {
    roomId,
    title: "",
    bodyMarkdown: "",
    revision: 1,
    updatedBy: "Alex Kim",
    updatedAt: "2026-12-18T09:30:00.000Z",
    updatedAtLabel: "just now",
    ...overrides,
  };
}

export function docStateFromRecord(
  record: DocumentRecord,
  options: DocumentInitOptions = {},
): DocState {
  return {
    roomId: record.roomId,
    title: record.title,
    bodyMarkdown: record.bodyMarkdown,
    revision: record.revision,
    updatedBy: record.updatedBy,
    updatedAt: record.updatedAt,
    ...(record.updatedAtLabel ? { updatedAtLabel: record.updatedAtLabel } : {}),
    mode: options.mode ?? "read",
    draftTitle: record.title,
    draftBodyMarkdown: record.bodyMarkdown,
    dirty: false,
    saving: false,
    status: "idle",
    error: null,
    canEdit: options.canEdit ?? true,
  };
}

export function createDocState(
  roomId: string,
  recordOverrides: Partial<DocumentRecord> = {},
  options: DocumentInitOptions = {},
): DocState {
  const record = createDocumentRecord(roomId, {
    ...recordOverrides,
    ...(options.title !== undefined ? { title: options.title } : {}),
    ...(options.bodyMarkdown !== undefined ? { bodyMarkdown: options.bodyMarkdown } : {}),
    ...(options.revision !== undefined ? { revision: options.revision } : {}),
    ...(options.updatedBy !== undefined ? { updatedBy: options.updatedBy } : {}),
    ...(options.updatedAt !== undefined ? { updatedAt: options.updatedAt } : {}),
    ...(options.updatedAtLabel !== undefined ? { updatedAtLabel: options.updatedAtLabel } : {}),
  });
  return docStateFromRecord(record, options);
}

export function documentDisplayTitle(stateOrTitle: Pick<DocState, "title"> | string): string {
  const title = typeof stateOrTitle === "string" ? stateOrTitle : stateOrTitle.title;
  return title.length > 0 ? title : DOCUMENT_UNTITLED;
}

function recomputeDirty(
  state: DocState,
  draftTitle: string,
  draftBodyMarkdown: string,
): Pick<DocState, "draftTitle" | "draftBodyMarkdown" | "dirty"> {
  return {
    draftTitle,
    draftBodyMarkdown,
    dirty: draftTitle !== state.title || draftBodyMarkdown !== state.bodyMarkdown,
  };
}

function withError(state: DocState, error: DocumentError, status: DocState["status"]): DocState {
  return { ...state, error, status, saving: false };
}

function errorStatus(error: DocumentError): DocState["status"] {
  return error.reason === "conflict" ? "conflict" : "error";
}

/** Read → edit (or preview → edit). Never allowed for read-only viewers. */
export function enterDocumentEdit(state: DocState): DocState {
  if (!state.canEdit) {
    return withError(
      state,
      documentError("permission_denied", "not_allowed"),
      state.status,
    );
  }
  if (state.mode === "edit") return state;
  // Opening edit starts from the last saved snapshot; stale drafts are kept
  // only while an edit session is already active (preview round-trips).
  return {
    ...state,
    ...(state.mode === "read"
      ? recomputeDirty(state, state.title, state.bodyMarkdown)
      : null),
    mode: "edit",
    error: null,
    status: state.status === "conflict" ? "conflict" : "idle",
  };
}

/** Cancel/leave edit, restoring the last saved snapshot. Guarded in the UI when dirty. */
export function cancelDocumentEdit(state: DocState): DocState {
  return {
    ...state,
    ...recomputeDirty(state, state.title, state.bodyMarkdown),
    mode: "read",
    error: null,
    saving: false,
    status: "idle",
    pending: undefined,
  };
}

/** Edit ↔ Preview (or read → preview when clean). Preview never mutates source. */
export function setDocumentMode(state: DocState, mode: DocumentMode): DocState {
  if (mode === "edit") return enterDocumentEdit(state);
  if (mode === "preview") {
    if (state.mode === "read") {
      if (state.dirty) return state;
      return { ...state, mode: "preview", error: null };
    }
    return { ...state, mode: "preview", error: null };
  }
  // Returning to read mode requires a clean draft; UI confirms discard first.
  if (state.dirty || state.saving) return state;
  return {
    ...state,
    ...recomputeDirty(state, state.title, state.bodyMarkdown),
    mode: "read",
    error: null,
    status: "idle",
    pending: undefined,
  };
}

function clearFieldError(state: DocState, field: "title" | "body_markdown"): DocumentError | null {
  if (!state.error) return null;
  if (state.error.reason === "conflict") return state.error;
  if (state.error.field === field) return null;
  return state.error;
}

export function editDocumentTitle(state: DocState, title: string): DocState {
  if (!state.canEdit || state.mode === "read") return state;
  const draft = recomputeDirty(state, title, state.draftBodyMarkdown);
  const error = clearFieldError(state, "title");
  return {
    ...state,
    ...draft,
    error,
    status:
      state.status === "conflict"
        ? "conflict"
        : state.status === "pending"
          ? state.status
          : draft.dirty
            ? "idle"
            : "idle",
  };
}

export function editDocumentBody(state: DocState, bodyMarkdown: string): DocState {
  if (!state.canEdit || state.mode === "read") return state;
  const draft = recomputeDirty(state, state.draftTitle, bodyMarkdown);
  const error = clearFieldError(state, "body_markdown");
  return {
    ...state,
    ...draft,
    error,
    status:
      state.status === "conflict"
        ? "conflict"
        : state.status === "pending"
          ? state.status
          : "idle",
  };
}

export interface BeginSaveOptions {
  /** Override the base revision (used by retry/idempotency tests). */
  baseRevision?: number;
}

export interface BeginSaveResult {
  state: DocState;
  input: DocumentUpdateInput | null;
}

/**
 * Validates the draft and starts an explicit optimistic save. The caller sends
 * `input` to UpdateDocument and applies `applyDocumentSaved` / `failDocumentSave`.
 */
export function beginDocumentSave(
  state: DocState,
  options: BeginSaveOptions = {},
): BeginSaveResult {
  if (state.saving) return { state, input: null };
  if (!state.canEdit) {
    return {
      state: withError(
        state,
        documentError("permission_denied", "not_allowed"),
        "error",
      ),
      input: null,
    };
  }
  if (state.mode !== "edit") return { state, input: null };
  const baseRevision = options.baseRevision ?? state.revision;
  if (!Number.isSafeInteger(baseRevision) || baseRevision < 1) {
    return {
      state: withError(
        state,
        documentError("invalid_argument", "invalid_revision", {
          field: "base_revision",
        }),
        "error",
      ),
      input: null,
    };
  }
  const titleError = validateDocumentTitle(state.draftTitle);
  if (titleError) {
    return { state: withError(state, titleError, errorStatus(titleError)), input: null };
  }
  const bodyError = validateDocumentBody(state.draftBodyMarkdown);
  if (bodyError) {
    return { state: withError(state, bodyError, errorStatus(bodyError)), input: null };
  }
  const pending: DocumentPendingSave = {
    baseRevision,
    title: state.draftTitle,
    bodyMarkdown: state.draftBodyMarkdown,
  };
  return {
    input: {
      roomId: state.roomId,
      baseRevision,
      title: pending.title,
      bodyMarkdown: pending.bodyMarkdown,
    },
    state: {
      ...state,
      saving: true,
      status: "pending",
      error: null,
      pending,
    },
  };
}

/** Applies an UpdateDocument response; newer draft edits survive an in-flight ack. */
export function applyDocumentSaved(
  state: DocState,
  document: DocumentRecord,
): DocState {
  const submitted = state.pending;
  const savedSnapshot = submitted ?? {
    baseRevision: state.revision,
    title: state.draftTitle,
    bodyMarkdown: state.draftBodyMarkdown,
  };
  const draftUnchanged =
    state.draftTitle === savedSnapshot.title &&
    state.draftBodyMarkdown === savedSnapshot.bodyMarkdown;
  const nextDraft = draftUnchanged
    ? { draftTitle: document.title, draftBodyMarkdown: document.bodyMarkdown, dirty: false }
    : recomputeDirty(state, state.draftTitle, state.draftBodyMarkdown);
  return {
    ...state,
    title: document.title,
    bodyMarkdown: document.bodyMarkdown,
    revision: document.revision,
    updatedBy: document.updatedBy,
    updatedAt: document.updatedAt,
    ...(document.updatedAtLabel ? { updatedAtLabel: document.updatedAtLabel } : {}),
    ...nextDraft,
    mode: state.mode === "read" ? "edit" : state.mode,
    saving: false,
    status: draftUnchanged ? "saved" : "idle",
    error: null,
    pending: undefined,
  };
}

export function failDocumentSave(state: DocState, error: DocumentError): DocState {
  const status = errorStatus(error);
  return {
    ...state,
    saving: false,
    status,
    error,
    pending: undefined,
  };
}

/**
 * Conflict recovery: discard the local draft and load the server snapshot.
 * UI collects explicit confirmation before calling when dirty.
 */
export function reloadLatestDocument(
  state: DocState,
  latest: DocumentRecord,
): DocState {
  const mode: DocumentMode = state.mode === "preview" ? "preview" : "edit";
  return {
    ...state,
    title: latest.title,
    bodyMarkdown: latest.bodyMarkdown,
    revision: latest.revision,
    updatedBy: latest.updatedBy,
    updatedAt: latest.updatedAt,
    ...(latest.updatedAtLabel ? { updatedAtLabel: latest.updatedAtLabel } : {}),
    draftTitle: latest.title,
    draftBodyMarkdown: latest.bodyMarkdown,
    mode,
    dirty: false,
    saving: false,
    status: "idle",
    error: null,
    pending: undefined,
  };
}

/**
 * Applies an external `DOCUMENT_UPDATED` snapshot. Dirty drafts are preserved
 * so a live update never silently overwrites local editing.
 */
export function applyExternalDocument(
  state: DocState,
  document: DocumentRecord,
): DocState {
  if (document.revision <= state.revision) return state;
  if (state.saving || state.dirty) return state;
  return {
    ...state,
    title: document.title,
    bodyMarkdown: document.bodyMarkdown,
    revision: document.revision,
    updatedBy: document.updatedBy,
    updatedAt: document.updatedAt,
    ...(document.updatedAtLabel ? { updatedAtLabel: document.updatedAtLabel } : {}),
    draftTitle: document.title,
    draftBodyMarkdown: document.bodyMarkdown,
    error:
      state.status === "conflict"
        ? null
        : state.error,
    status: state.status === "conflict" ? "idle" : state.status,
  };
}

export function dismissDocumentError(state: DocState): DocState {
  if (!state.error) return state;
  return {
    ...state,
    error: null,
    status: state.status === "error" || state.status === "conflict" ? "idle" : state.status,
  };
}
