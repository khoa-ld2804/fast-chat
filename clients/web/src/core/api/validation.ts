/* Shared validation helpers pure enough for UI forms and the mock backend. */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HANDLE_RE = /^[a-z0-9_]+$/;
const encoder = new TextEncoder();

export function utf8ByteLength(value: string): number {
  return encoder.encode(value).length;
}

export function codePointLength(value: string): number {
  return [...value].length;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function validateEmail(email: string): string | null {
  const normalized = normalizeEmail(email);
  const bytes = utf8ByteLength(normalized);
  if (bytes < 3 || bytes > 254) return "Email must be between 3 and 254 bytes";
  if (!EMAIL_RE.test(normalized)) return "Enter a valid email address";
  return null;
}

export function validatePassword(password: string): string | null {
  const bytes = utf8ByteLength(password);
  if (bytes < 12) return "Password must be at least 12 characters";
  if (bytes > 128) return "Password must be at most 128 bytes";
  return null;
}

export function normalizeHandle(handle: string): string {
  return handle.trim().toLowerCase();
}

export function validateHandle(handle: string): string | null {
  const normalized = normalizeHandle(handle);
  if (normalized.length < 3 || normalized.length > 32) {
    return "Handle must be 3–32 characters";
  }
  if (!HANDLE_RE.test(normalized)) {
    return "Handle may only use lowercase letters, numbers, and underscores";
  }
  return null;
}

export function validateDisplayName(name: string | undefined): string | null {
  if (name === undefined) return null;
  const trimmed = name.trim();
  if (trimmed.length === 0) return "Display name cannot be empty";
  if (codePointLength(trimmed) > 80) return "Display name must be at most 80 characters";
  return null;
}

export function validateDeviceId(deviceId: string): string | null {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(deviceId)) {
    return "Device id must be 1–64 letters, digits, underscores, or hyphens";
  }
  return null;
}

export function validateTotpCode(code: string): string | null {
  if (!/^\d{6}$/.test(code)) return "Enter the 6-digit code";
  return null;
}

export function validateDocumentTitle(title: string): string | null {
  if (codePointLength(title) > 160) return "Title must be at most 160 characters";
  return null;
}

export function validateDocumentBody(bodyMarkdown: string): string | null {
  if (utf8ByteLength(bodyMarkdown) > 100_000) {
    return "Document body must be at most 100,000 bytes";
  }
  return null;
}

export function validateForumTitle(title: string): string | null {
  const trimmed = title.trim();
  if (trimmed.length === 0) return "Title is required";
  if (codePointLength(trimmed) > 200) return "Title must be at most 200 characters";
  return null;
}

export function validateForumBody(body: string): string | null {
  const trimmed = body.trim();
  if (trimmed.length === 0) return "Post body is required";
  if (utf8ByteLength(trimmed) > 40_000) return "Post body must be at most 40,000 bytes";
  return null;
}

export function validateForumComment(body: string): string | null {
  const trimmed = body.trim();
  if (trimmed.length === 0) return "Comment is required";
  if (utf8ByteLength(trimmed) > 10_000) return "Comment must be at most 10,000 bytes";
  return null;
}
