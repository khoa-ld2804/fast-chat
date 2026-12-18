/* SSR-safe localStorage persistence for the forum mock controller. */

import type { ForumState } from "~/core/forum";

export const FORUM_STORAGE_VERSION = 1;

export function forumStorageKey(roomId: string): string {
  return `chat.forum.v1.${roomId}`;
}

interface ForumEnvelope {
  version: number;
  state: ForumState;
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

/**
 * Structural validation for cached forum state. Any corrupt or older shape
 * falls back to the deterministic seed instead of rendering broken markup.
 */
export function restoreForumState(
  raw: string | null,
  fallback: ForumState,
): ForumState | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || parsed.version !== FORUM_STORAGE_VERSION) return null;
  const state = parsed.state;
  if (!isRecord(state)) return null;
  if (state.roomId !== fallback.roomId) return null;
  if (state.sort !== "top" && state.sort !== "new") return null;
  if (!isRecord(state.postsById) || !isRecord(state.commentsByPost)) return null;
  if (!Array.isArray(state.collapsedIds) || !Array.isArray(state.pendingPosts)) {
    return null;
  }
  if (!Array.isArray(state.pendingComments) || !isRecord(state.myVotes)) return null;
  if (!isRecord(state.pendingVotes)) return null;
  for (const post of Object.values(state.postsById)) {
    if (
      !isRecord(post) ||
      typeof post.id !== "string" ||
      typeof post.title !== "string" ||
      typeof post.bodyMarkdown !== "string" ||
      typeof post.score !== "number" ||
      !Array.isArray(post.tags) ||
      !Array.isArray(post.reactions)
    ) {
      return null;
    }
    if (post.roomId !== fallback.roomId) return null;
  }
  for (const thread of Object.values(state.commentsByPost)) {
    if (
      !isRecord(thread) ||
      !isRecord(thread.byId) ||
      !Array.isArray(thread.rootIds) ||
      !isRecord(thread.childrenByParentId)
    ) {
      return null;
    }
    for (const comment of Object.values(thread.byId)) {
      if (
        !isRecord(comment) ||
        typeof comment.id !== "string" ||
        typeof comment.bodyMarkdown !== "string" ||
        typeof comment.score !== "number" ||
        !Array.isArray(comment.reactions)
      ) {
        return null;
      }
    }
  }
  const restored = state as unknown as ForumState;
  return {
    ...restored,
    viewerId:
      typeof restored.viewerId === "string" ? restored.viewerId : fallback.viewerId,
    viewerName:
      typeof restored.viewerName === "string" ? restored.viewerName : fallback.viewerName,
    canModerate:
      typeof restored.canModerate === "boolean"
        ? restored.canModerate
        : fallback.canModerate,
    error:
      isRecord(restored.error) &&
      typeof restored.error.code === "string" &&
      typeof restored.error.reason === "string"
        ? restored.error
        : null,
  };
}

export function loadForumState(
  roomId: string,
  fallback: ForumState,
  storage: Storage | null = defaultStorage(),
): ForumState | null {
  if (!storage) return null;
  try {
    return restoreForumState(storage.getItem(forumStorageKey(roomId)), fallback);
  } catch {
    return null;
  }
}

export function saveForumState(
  roomId: string,
  state: ForumState,
  storage: Storage | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    const envelope: ForumEnvelope = { version: FORUM_STORAGE_VERSION, state };
    storage.setItem(forumStorageKey(roomId), JSON.stringify(envelope));
  } catch {
    // Quota/private-mode failures leave the in-memory state intact.
  }
}

export function clearForumState(
  roomId: string,
  storage: Storage | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(forumStorageKey(roomId));
  } catch {
    // ignore
  }
}
