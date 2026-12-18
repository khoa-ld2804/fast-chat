/* Derived document view model for the Document room UI. Pure TS. */

import type { DocState } from "./types.ts";
import { DOCUMENT_BODY_BYTES_LIMIT, DOCUMENT_TITLE_CODE_POINTS_LIMIT, DOCUMENT_UNTITLED } from "./types.ts";
import {
  documentCodePointLength,
  documentUtf8Bytes,
  validateDocumentBody,
  validateDocumentTitle,
} from "./validation.ts";

export interface DocumentView {
  state: DocState;
  /** Saved title with the untitled fallback. */
  displayTitle: string;
  /** Draft title with the untitled fallback (edit/preview). */
  draftDisplayTitle: string;
  isEmpty: boolean;
  dirty: boolean;
  canEdit: boolean;
  canSave: boolean;
  titleLength: number;
  titleLimit: number;
  bodyBytes: number;
  bodyLimit: number;
  titleError: string | null;
  bodyError: string | null;
  conflict: boolean;
  pending: boolean;
  saved: boolean;
  updatedLabel: string;
}

export function selectDocumentView(state: DocState): DocumentView {
  const titleError = validateDocumentTitle(state.draftTitle);
  const bodyError = validateDocumentBody(state.draftBodyMarkdown);
  return {
    state,
    displayTitle: state.title.length > 0 ? state.title : DOCUMENT_UNTITLED,
    draftDisplayTitle:
      state.draftTitle.length > 0 ? state.draftTitle : DOCUMENT_UNTITLED,
    isEmpty: state.title.trim() === "" && state.bodyMarkdown.trim() === "",
    dirty: state.dirty,
    canEdit: state.canEdit,
    canSave:
      state.canEdit &&
      !state.saving &&
      state.status !== "conflict" &&
      titleError === null &&
      bodyError === null,
    titleLength: documentCodePointLength(state.draftTitle),
    titleLimit: DOCUMENT_TITLE_CODE_POINTS_LIMIT,
    bodyBytes: documentUtf8Bytes(state.draftBodyMarkdown),
    bodyLimit: DOCUMENT_BODY_BYTES_LIMIT,
    titleError: titleError
      ? titleError.reason === "document_title_too_long"
        ? `Title is ${documentCodePointLength(state.draftTitle)} characters — max ${DOCUMENT_TITLE_CODE_POINTS_LIMIT}.`
        : "Title contains characters that are not allowed."
      : null,
    bodyError: bodyError
      ? bodyError.reason === "document_body_too_long"
        ? `Document is ${documentUtf8Bytes(state.draftBodyMarkdown).toLocaleString("en-US")} bytes — max ${DOCUMENT_BODY_BYTES_LIMIT.toLocaleString("en-US")}.`
        : "Document contains control characters that are not allowed."
      : null,
    conflict: state.error?.reason === "conflict",
    pending: state.saving || state.status === "pending",
    saved: state.status === "saved",
    updatedLabel: `Edited by ${state.updatedBy} · ${state.updatedAtLabel ?? "just now"}`,
  };
}

export function documentStatusMessage(state: DocState): string {
  if (state.saving) return "Saving…";
  if (state.error?.reason === "conflict") {
    const revision = state.error.currentRevision;
    return revision !== undefined
      ? `Newer revision ${revision} is on the server. Your draft is kept.`
      : "A newer revision is on the server. Your draft is kept.";
  }
  if (state.error) {
    if (state.error.reason === "document_title_too_long") return "Title is too long.";
    if (state.error.reason === "document_body_too_long") return "Document is too long.";
    if (state.error.reason === "permission_denied") return "You have read-only access.";
    return "Could not save. Check the document and try again.";
  }
  if (state.status === "saved") return "Saved";
  if (state.dirty) return "Unsaved changes";
  return "";
}
