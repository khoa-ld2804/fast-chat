/* Document (DOCUMENT room) domain types and hard limits. Pure TS, no Qwik/DOM. */

export const DOCUMENT_TITLE_CODE_POINTS_LIMIT = 160;
export const DOCUMENT_BODY_BYTES_LIMIT = 100_000;
export const DOCUMENT_UNTITLED = "Untitled document";

export type DocumentMode = "read" | "edit" | "preview";
export type DocumentSaveStatus = "idle" | "pending" | "saved" | "error" | "conflict";

export interface DocumentRecord {
  roomId: string;
  title: string;
  bodyMarkdown: string;
  /** Monotonic, starts at 1, increments by 1 on each applied save. */
  revision: number;
  updatedBy: string;
  updatedAt: string;
  updatedAtLabel?: string;
}

export interface DocumentError {
  code:
    | "invalid_argument"
    | "failed_precondition"
    | "permission_denied"
    | "not_found";
  reason: string;
  field?: "title" | "body_markdown" | "base_revision" | "room_id";
  limit?: number;
  currentRevision?: number;
  retryable?: boolean;
}

export interface DocumentPendingSave {
  baseRevision: number;
  title: string;
  bodyMarkdown: string;
}

export interface DocState {
  roomId: string;
  /** Last saved document snapshot shown in read mode and for concurrency. */
  title: string;
  bodyMarkdown: string;
  revision: number;
  updatedBy: string;
  updatedAt: string;
  updatedAtLabel?: string;
  mode: DocumentMode;
  draftTitle: string;
  draftBodyMarkdown: string;
  dirty: boolean;
  saving: boolean;
  status: DocumentSaveStatus;
  error: DocumentError | null;
  canEdit: boolean;
  pending?: DocumentPendingSave;
}

export interface DocumentUpdateInput {
  roomId: string;
  baseRevision: number;
  title: string;
  bodyMarkdown: string;
}

export interface DocumentUpdateResult {
  ok: boolean;
  document?: DocumentRecord;
  error?: DocumentError;
}

export interface DocumentInitOptions {
  mode?: DocumentMode;
  updatedBy?: string;
  updatedAt?: string;
  updatedAtLabel?: string;
  /** Read-only viewers keep read mode and cannot save. */
  canEdit?: boolean;
  title?: string;
  bodyMarkdown?: string;
  revision?: number;
}

export function documentError(
  code: DocumentError["code"],
  reason: string,
  extra: Partial<Omit<DocumentError, "code" | "reason">> = {},
): DocumentError {
  return { code, reason, ...extra };
}
