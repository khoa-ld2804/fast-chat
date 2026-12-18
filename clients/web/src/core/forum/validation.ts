/* Client-side enforcement of the docs/10 §3.5 forum limits. Pure TS. */

import {
  FORUM_COMMENT_BODY_BYTES_LIMIT,
  FORUM_MAX_DEPTH,
  FORUM_POST_BODY_BYTES_LIMIT,
  FORUM_POST_TITLE_LIMIT,
  FORUM_TAG_CODE_POINTS_LIMIT,
  FORUM_TAGS_LIMIT,
  forumError,
  type ForumError,
} from "./types.ts";

const textEncoder = new TextEncoder();

/** UTF-8 byte length, matching the server's byte-based limits. */
export function utf8ByteLength(value: string): number {
  return textEncoder.encode(value).length;
}

/** Unicode code point count (not UTF-16 code units). */
export function codePointLength(value: string): number {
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

/** NUL and C0 controls except newline and tab are rejected. */
function hasInvalidControl(value: string, allowNewline = true): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code === 0x09) continue;
    if (code === 0x0a && allowNewline) continue;
    if (code <= 0x1f) return true;
  }
  return false;
}

export interface ValidatedTitle {
  value: string;
  error?: ForumError;
}

/** Post title: trimmed, 1–160 code points, no newlines or controls. */
export function validatePostTitle(raw: string): ValidatedTitle {
  if (hasUnpairedSurrogate(raw) || hasInvalidControl(raw, false)) {
    return {
      value: raw,
      error: forumError("invalid_argument", "invalid_post_title", { field: "title" }),
    };
  }
  const trimmed = raw.trim();
  const length = codePointLength(trimmed);
  if (length < 1) {
    return {
      value: trimmed,
      error: forumError("invalid_argument", "invalid_post_title", { field: "title" }),
    };
  }
  if (length > FORUM_POST_TITLE_LIMIT) {
    return {
      value: trimmed,
      error: forumError("invalid_argument", "post_title_too_long", {
        field: "title",
        limit: FORUM_POST_TITLE_LIMIT,
      }),
    };
  }
  return { value: trimmed };
}

/** Post body: 0–10,000 UTF-8 bytes, controls other than \n and \t rejected. */
export function validatePostBody(raw: string): ForumError | null {
  if (hasUnpairedSurrogate(raw) || hasInvalidControl(raw)) {
    return forumError("invalid_argument", "post_body_invalid", { field: "body_markdown" });
  }
  if (utf8ByteLength(raw) > FORUM_POST_BODY_BYTES_LIMIT) {
    return forumError("invalid_argument", "post_body_too_long", {
      field: "body_markdown",
      limit: FORUM_POST_BODY_BYTES_LIMIT,
    });
  }
  return null;
}

/** Comment body: 1–4,000 UTF-8 bytes, not whitespace-only. Never mutated. */
export function validateCommentBody(raw: string): ForumError | null {
  if (hasUnpairedSurrogate(raw) || hasInvalidControl(raw)) {
    return forumError("invalid_argument", "comment_body_invalid", { field: "body_markdown" });
  }
  if (utf8ByteLength(raw) > FORUM_COMMENT_BODY_BYTES_LIMIT) {
    return forumError("invalid_argument", "comment_body_too_long", {
      field: "body_markdown",
      limit: FORUM_COMMENT_BODY_BYTES_LIMIT,
    });
  }
  if (raw.trim().length === 0) {
    return forumError("invalid_argument", "comment_body_empty", { field: "body_markdown" });
  }
  return null;
}

/** Tags: 0–5, each trimmed 1–24 code points, no whitespace/controls, unique. */
export function validateTags(raw: readonly string[] | undefined): {
  tags: string[];
  error?: ForumError;
} {
  const input = raw ?? [];
  if (input.length > FORUM_TAGS_LIMIT) {
    return {
      tags: [],
      error: forumError("invalid_argument", "too_many_tags", {
        field: "tags",
        limit: FORUM_TAGS_LIMIT,
      }),
    };
  }
  const tags: string[] = [];
  const seen = new Set<string>();
  for (const item of input) {
    if (typeof item !== "string" || hasUnpairedSurrogate(item) || hasInvalidControl(item)) {
      return {
        tags: [],
        error: forumError("invalid_argument", "invalid_tag", { field: "tags" }),
      };
    }
    const tag = item.trim();
    if (
      tag.length === 0 ||
      codePointLength(tag) > FORUM_TAG_CODE_POINTS_LIMIT ||
      /\s/.test(tag) ||
      seen.has(tag)
    ) {
      return {
        tags: [],
        error: forumError("invalid_argument", "invalid_tag", { field: "tags" }),
      };
    }
    seen.add(tag);
    tags.push(tag);
  }
  return { tags };
}

/** Reply depth guard: roots are depth 1, max server depth is 8. */
export function validateDepth(depth: number): ForumError | null {
  if (depth > FORUM_MAX_DEPTH) {
    return forumError("failed_precondition", "max_depth_exceeded", {
      field: "parent_comment_id",
      limit: FORUM_MAX_DEPTH,
    });
  }
  return null;
}

/** Canonical UUIDv7 shape used for client-generated idempotency keys. */
const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function isValidClientId(value: string): boolean {
  return UUID_V7.test(value);
}
