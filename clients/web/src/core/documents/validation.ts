/* Client-side validation for the docs/10 §3.9 document limits. Pure TS. */

import {
  documentError,
  DOCUMENT_BODY_BYTES_LIMIT,
  DOCUMENT_TITLE_CODE_POINTS_LIMIT,
  type DocumentError,
} from "./types.ts";

const encoder = new TextEncoder();

export function documentUtf8Bytes(value: string): number {
  return encoder.encode(value).length;
}

export function documentCodePointLength(value: string): number {
  return Array.from(value).length;
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      i++;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

/** NUL/C0 controls rejected. Bodies permit \n and \t; titles permit neither. */
function hasControl(value: string, allowWhitespaceControls: boolean): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (allowWhitespaceControls && (code === 0x09 || code === 0x0a)) continue;
    if (code <= 0x1f) return true;
  }
  return false;
}

/**
 * Title: valid UTF-8, 0–160 code points, no NUL/C0 controls or newlines.
 * Empty is allowed (renders "Untitled document"). Never trimmed or normalized.
 */
export function validateDocumentTitle(raw: string): DocumentError | null {
  if (
    typeof raw !== "string" ||
    hasUnpairedSurrogate(raw) ||
    hasControl(raw, false)
  ) {
    return documentError("invalid_argument", "document_title_invalid", {
      field: "title",
    });
  }
  if (documentCodePointLength(raw) > DOCUMENT_TITLE_CODE_POINTS_LIMIT) {
    return documentError("invalid_argument", "document_title_too_long", {
      field: "title",
      limit: DOCUMENT_TITLE_CODE_POINTS_LIMIT,
    });
  }
  return null;
}

/**
 * Body: valid UTF-8, 0–100,000 bytes, controls except \n and \t rejected.
 * Empty is allowed; content is never trimmed or normalized.
 */
export function validateDocumentBody(raw: string): DocumentError | null {
  if (
    typeof raw !== "string" ||
    hasUnpairedSurrogate(raw) ||
    hasControl(raw, true)
  ) {
    return documentError("invalid_argument", "document_body_invalid", {
      field: "body_markdown",
    });
  }
  if (documentUtf8Bytes(raw) > DOCUMENT_BODY_BYTES_LIMIT) {
    return documentError("invalid_argument", "document_body_too_long", {
      field: "body_markdown",
      limit: DOCUMENT_BODY_BYTES_LIMIT,
    });
  }
  return null;
}

export function validateDocumentUpdate(input: {
  roomId: string;
  baseRevision: number;
  title: string;
  bodyMarkdown: string;
}): DocumentError | null {
  if (!Number.isSafeInteger(input.baseRevision) || input.baseRevision < 1) {
    return documentError("invalid_argument", "invalid_revision", {
      field: "base_revision",
    });
  }
  return (
    validateDocumentTitle(input.title) ??
    validateDocumentBody(input.bodyMarkdown)
  );
}

/** Simulates server conflict detection for optimistic concurrency. */
export function validateBaseRevision(
  currentRevision: number,
  baseRevision: number,
): DocumentError | null {
  if (!Number.isSafeInteger(baseRevision) || baseRevision < 1) {
    return documentError("invalid_argument", "invalid_revision", {
      field: "base_revision",
    });
  }
  if (baseRevision !== currentRevision) {
    return documentError("failed_precondition", "conflict", {
      field: "base_revision",
      currentRevision,
      retryable: false,
    });
  }
  return null;
}
