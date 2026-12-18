/* SSR-safe localStorage persistence for document snapshots and local drafts. */

import type { DocumentRecord } from "~/core/documents";

export const DOCUMENT_STORAGE_VERSION = 1;

export interface DocumentDraft {
  baseRevision: number;
  title: string;
  bodyMarkdown: string;
}

interface DocumentEnvelope {
  version: number;
  document: DocumentRecord;
}

interface DraftEnvelope {
  version: number;
  roomId: string;
  draft: DocumentDraft;
}

export function documentStorageKey(roomId: string): string {
  return `chat.document.v1.${roomId}`;
}

export function documentDraftKey(roomId: string): string {
  return `chat.document.draft.v1.${roomId}`;
}

function defaultStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function validateDocumentRecord(
  value: unknown,
  roomId: string,
): DocumentRecord | null {
  if (!isRecord(value)) return null;
  if (value.roomId !== roomId) return null;
  if (
    typeof value.title !== "string" ||
    typeof value.bodyMarkdown !== "string" ||
    typeof value.updatedBy !== "string" ||
    typeof value.updatedAt !== "string"
  ) {
    return null;
  }
  if (
    typeof value.revision !== "number" ||
    !Number.isSafeInteger(value.revision) ||
    value.revision < 1
  ) {
    return null;
  }
  return {
    roomId,
    title: value.title,
    bodyMarkdown: value.bodyMarkdown,
    revision: value.revision,
    updatedBy: value.updatedBy,
    updatedAt: value.updatedAt,
    ...(typeof value.updatedAtLabel === "string"
      ? { updatedAtLabel: value.updatedAtLabel }
      : {}),
  };
}

export function restoreDocumentRecord(
  raw: string | null,
  roomId: string,
): DocumentRecord | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      !isRecord(parsed) ||
      parsed.version !== DOCUMENT_STORAGE_VERSION ||
      parsed.document === undefined
    ) {
      return null;
    }
    return validateDocumentRecord(parsed.document, roomId);
  } catch {
    return null;
  }
}

export function loadDocumentRecord(
  roomId: string,
  storage: Storage | null = defaultStorage(),
): DocumentRecord | null {
  if (!storage) return null;
  try {
    return restoreDocumentRecord(storage.getItem(documentStorageKey(roomId)), roomId);
  } catch {
    return null;
  }
}

export function saveDocumentRecord(
  record: DocumentRecord,
  storage: Storage | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    const envelope: DocumentEnvelope = {
      version: DOCUMENT_STORAGE_VERSION,
      document: record,
    };
    storage.setItem(documentStorageKey(record.roomId), JSON.stringify(envelope));
  } catch {
    // Quota/private-mode failures keep the in-memory mock usable.
  }
}

export function clearDocumentRecord(
  roomId: string,
  storage: Storage | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(documentStorageKey(roomId));
  } catch {
    // ignore
  }
}

export function restoreDocumentDraft(
  raw: string | null,
  roomId: string,
): DocumentDraft | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      !isRecord(parsed) ||
      parsed.version !== DOCUMENT_STORAGE_VERSION ||
      parsed.roomId !== roomId ||
      !isRecord(parsed.draft)
    ) {
      return null;
    }
    const draft = parsed.draft;
    if (
      typeof draft.baseRevision !== "number" ||
      !Number.isSafeInteger(draft.baseRevision) ||
      draft.baseRevision < 1 ||
      typeof draft.title !== "string" ||
      typeof draft.bodyMarkdown !== "string"
    ) {
      return null;
    }
    return {
      baseRevision: draft.baseRevision,
      title: draft.title,
      bodyMarkdown: draft.bodyMarkdown,
    };
  } catch {
    return null;
  }
}

export function loadDocumentDraft(
  roomId: string,
  storage: Storage | null = defaultStorage(),
): DocumentDraft | null {
  if (!storage) return null;
  try {
    return restoreDocumentDraft(storage.getItem(documentDraftKey(roomId)), roomId);
  } catch {
    return null;
  }
}

export function saveDocumentDraft(
  roomId: string,
  draft: DocumentDraft,
  storage: Storage | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    const envelope: DraftEnvelope = { version: DOCUMENT_STORAGE_VERSION, roomId, draft };
    storage.setItem(documentDraftKey(roomId), JSON.stringify(envelope));
  } catch {
    // ignore
  }
}

export function clearDocumentDraft(
  roomId: string,
  storage: Storage | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(documentDraftKey(roomId));
  } catch {
    // ignore
  }
}
