/* PM v1 input validation + limits (docs/13 §3, docs/10 §3.13). Pure TS.
 * Validators return an error message (string) or null when valid; field
 * checks mirror server-side rules so the UI can disable/pre-validate. */
import {
  CHECKLIST_TEXT_MAX,
  COMMENT_BODY_MAX_BYTES,
  EXTERNAL_URL_MAX_BYTES,
  LABEL_NAME_MAX,
  PROJECT_DESCRIPTION_MAX_BYTES,
  PROJECT_KEY_PATTERN,
  PROJECT_NAME_MAX,
  SECTION_NAME_MAX,
  TASK_DESCRIPTION_MAX_BYTES,
  TASK_TITLE_MAX,
  type LabelTone,
  type ProjectVisibility,
  type SectionKind,
  type TaskPriority,
} from "./types.ts";
import { LABEL_TONES, TASK_PRIORITIES } from "./types.ts";

const encoder = new TextEncoder();

export function utf8ByteLength(value: string): number {
  return encoder.encode(value).length;
}

/** Count Unicode code points (not UTF-16 code units). */
export function codePointLength(value: string): number {
  return Array.from(value).length;
}

export function trimNfc(value: string): string {
  return value.normalize("NFC").trim();
}

/** C0 control check; optionally allow \n and \t. */
export function hasDisallowedControls(value: string, allowNewlines = false): boolean {
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if (code === 0) return true;
    if (code < 0x20) {
      if (allowNewlines && (code === 0x0a || code === 0x09)) continue;
      return true;
    }
    if (code === 0x7f) return true;
  }
  return false;
}

export function normalizeProjectKey(value: string): string {
  return value.trim().toUpperCase();
}

export function validateProjectKey(value: unknown): string | null {
  if (typeof value !== "string" || !PROJECT_KEY_PATTERN.test(value)) {
    return "Project key must be 2–6 characters: A–Z, then A–Z or 0–9";
  }
  return null;
}

export function validateProjectName(value: unknown): string | null {
  if (typeof value !== "string") return "Project name is required";
  const trimmed = trimNfc(value);
  const len = codePointLength(trimmed);
  if (len < 1 || len > PROJECT_NAME_MAX) {
    return `Project name must be 1–${PROJECT_NAME_MAX} characters`;
  }
  if (hasDisallowedControls(trimmed)) return "Project name cannot contain control characters";
  return null;
}

export function validateProjectDescription(value: unknown): string | null {
  if (typeof value !== "string") return "Description must be text";
  if (hasDisallowedControls(value, true)) {
    return "Description cannot contain control characters";
  }
  if (utf8ByteLength(value) > PROJECT_DESCRIPTION_MAX_BYTES) {
    return `Description exceeds ${PROJECT_DESCRIPTION_MAX_BYTES} bytes`;
  }
  return null;
}

export function validateVisibility(value: unknown): string | null {
  if (value === "workspace" || value === "private") return null;
  return "Visibility must be workspace or private";
}

/** Derive a project key from a name when omitted (2–6 chars, A–Z0–9). */
export function deriveProjectKey(name: string): string {
  const ascii = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  const letters = ascii.replace(/^[^A-Z]+/, "");
  if (letters.length === 0) return "PRJ";
  return letters.slice(0, 3);
}

export function validateSectionName(value: unknown): string | null {
  if (typeof value !== "string") return "Section name is required";
  const trimmed = trimNfc(value);
  const len = codePointLength(trimmed);
  if (len < 1 || len > SECTION_NAME_MAX) {
    return `Section name must be 1–${SECTION_NAME_MAX} characters`;
  }
  if (hasDisallowedControls(trimmed)) return "Section name cannot contain control characters";
  return null;
}

export function isSectionKind(value: unknown): value is Exclude<SectionKind, "unspecified"> {
  return value === "todo" || value === "in_progress" || value === "done";
}

export function validateSectionKind(value: unknown): string | null {
  return isSectionKind(value) ? null : "Invalid section kind";
}

export function validateLabelName(value: unknown): string | null {
  if (typeof value !== "string") return "Label name is required";
  const trimmed = trimNfc(value);
  const len = codePointLength(trimmed);
  if (len < 1 || len > LABEL_NAME_MAX) {
    return `Label name must be 1–${LABEL_NAME_MAX} characters`;
  }
  if (hasDisallowedControls(trimmed)) return "Label name cannot contain control characters";
  return null;
}

export function validateLabelTone(value: unknown): string | null {
  return typeof value === "string" && (LABEL_TONES as readonly string[]).includes(value)
    ? null
    : "Invalid label tone";
}

export function validateTaskTitle(value: unknown): string | null {
  if (typeof value !== "string") return "Task title is required";
  const trimmed = trimNfc(value);
  const len = codePointLength(trimmed);
  if (len < 1 || len > TASK_TITLE_MAX) {
    return `Task title must be 1–${TASK_TITLE_MAX} characters`;
  }
  if (hasDisallowedControls(trimmed)) return "Task title cannot contain control characters";
  return null;
}

export function validateTaskDescription(value: unknown): string | null {
  if (typeof value !== "string") return "Description must be text";
  if (hasDisallowedControls(value, true)) {
    return "Description cannot contain control characters";
  }
  if (utf8ByteLength(value) > TASK_DESCRIPTION_MAX_BYTES) {
    return `Description exceeds ${TASK_DESCRIPTION_MAX_BYTES} bytes`;
  }
  return null;
}

export function isValidPriority(value: unknown): value is TaskPriority {
  return typeof value === "string" && (TASK_PRIORITIES as readonly string[]).includes(value);
}

export function validatePriority(value: unknown): string | null {
  return isValidPriority(value) ? null : "Invalid task priority";
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Validate a real calendar date in 1970-01-01..2100-12-31. */
export function isValidDueDate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = DATE_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1970 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function validateDueDate(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  return isValidDueDate(value) ? null : "Due date must be a real date YYYY-MM-DD (1970–2100)";
}

export function validateChecklistText(value: unknown): string | null {
  if (typeof value !== "string") return "Checklist text is required";
  const trimmed = trimNfc(value);
  const len = codePointLength(trimmed);
  if (len < 1 || len > CHECKLIST_TEXT_MAX) {
    return `Checklist item must be 1–${CHECKLIST_TEXT_MAX} characters`;
  }
  if (hasDisallowedControls(trimmed)) return "Checklist text cannot contain control characters";
  return null;
}

export function validateCommentBody(value: unknown): string | null {
  if (typeof value !== "string") return "Comment body is required";
  if (hasDisallowedControls(value, true)) {
    return "Comment cannot contain control characters";
  }
  const bytes = utf8ByteLength(value);
  if (bytes < 1 || bytes > COMMENT_BODY_MAX_BYTES) {
    return `Comment must be 1–${COMMENT_BODY_MAX_BYTES} bytes`;
  }
  return null;
}

export function validateExternalUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0) return "URL is required";
  if (utf8ByteLength(value) > EXTERNAL_URL_MAX_BYTES) {
    return `URL exceeds ${EXTERNAL_URL_MAX_BYTES} bytes`;
  }
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:") return "URL must use https";
    if (!parsed.hostname) return "URL must include a hostname";
    return null;
  } catch {
    return "Invalid URL";
  }
}

export function validateVisibilityValue(
  value: unknown,
): value is Exclude<ProjectVisibility, "unspecified"> {
  return value === "workspace" || value === "private";
}

export function validateTone(value: unknown): value is LabelTone {
  return typeof value === "string" && (LABEL_TONES as readonly string[]).includes(value);
}

/** Validate a client request id (1–64 letters, digits, _ or -). */
export function isValidClientRequestId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
}

export function validateTaskLabelCount(labelIds: readonly string[]): string | null {
  if (labelIds.length > 5) return "A task can have at most 5 labels";
  if (new Set(labelIds).size !== labelIds.length) return "Duplicate label ids";
  return null;
}

export function validateCommentMentionHandles(body: string): string[] {
  const handles: string[] = [];
  const seen = new Set<string>();
  const re = /(^|[^\w`])@([a-zA-Z0-9][a-zA-Z0-9_.-]{0,31})/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(body)) !== null) {
    const handle = match[2].replace(/[.]+$/, "").toLowerCase();
    if (!handle || seen.has(handle)) continue;
    seen.add(handle);
    handles.push(handle);
  }
  return handles;
}
