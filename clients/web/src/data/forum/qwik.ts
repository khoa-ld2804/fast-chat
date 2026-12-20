/* Qwik mock controller for live forum rooms.
 * Deterministic SSR seed + localStorage persistence + optimistic transitions
 * with simulated RPC acknowledgement. No network, no server dependency. */

import {
  $,
  isBrowser,
  useConstant,
  useStore,
  useVisibleTask$,
  type QRL,
} from "@qwik.dev/core";
import { getMockApi } from "~/data/api/qwik";
import { isRemoteMode } from "~/data/api/remote-config";
import { ChatApiError } from "~/core/api/errors";
import type {
  ForumComment as ApiComment,
  ForumPost as ApiPost,
} from "~/core/api/types";
import { getUser } from "~/lib/mock/users";
import { getForumCommentLoader } from "./comment-loader";
import {
  ackCreateComment,
  ackCreatePost,
  ackVote,
  applyDeleteComment,
  applyDeletePost,
  applyReactionToggle,
  applyVote,
  beginCreateComment,
  beginCreatePost,
  clearForumError,
  emptyCommentThread,
  failCreateComment,
  failCreatePost,
  rollbackVote,
  selectForumRoom,
  setForumSort,
  toggleForumCollapse,
  type ForumComment,
  type ForumCommentThread,
  type ForumError,
  type ForumPost,
  type ForumPostSort,
  type ForumRoomView,
  type ForumState,
  type ForumTargetType,
  type ForumVoteValue,
} from "~/core/forum";
import { createUuidV7 } from "./id";
import type { ForumRoomOptions } from "./options";
import { buildForumSeed } from "./seed";
import {
  clearForumState,
  forumStorageKey,
  loadForumState,
  restoreForumState,
  saveForumState,
} from "./storage";

export interface ForumPostInput {
  title: string;
  bodyMarkdown?: string;
  tags?: string[];
}

export interface ForumCommentInput {
  postId: string;
  parentId?: string | null;
  bodyMarkdown: string;
}

export interface ForumRoomActions {
  onSetSort$: QRL<(sort: ForumPostSort) => void>;
  onCreatePost$: QRL<(input: ForumPostInput) => void>;
  onDeletePost$: QRL<(postId: string) => void>;
  onSetVote$: QRL<
    (
      targetType: ForumTargetType,
      postId: string,
      targetId: string,
      value: ForumVoteValue,
    ) => void
  >;
  onToggleReaction$: QRL<
    (targetType: ForumTargetType, postId: string, targetId: string, emoji: string) => void
  >;
  onCreateComment$: QRL<(input: ForumCommentInput) => void>;
  onDeleteComment$: QRL<(postId: string, commentId: string) => void>;
  onLoadComments$: QRL<(postId: string) => void>;
  onToggleCollapse$: QRL<(commentId: string) => void>;
  onClearError$: QRL<() => void>;
  onReset$: QRL<() => void>;
}

export interface ForumRoomController {
  view: ForumRoomView;
  actions: ForumRoomActions;
}


/* ------------------------- remote backend bridge ------------------------ */
function authorName(authorId: string): string {
  try {
    return getUser(authorId).name;
  } catch {
    return authorId;
  }
}

function timeLabel(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const d = new Date(t);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function mapApiPost(p: ApiPost): ForumPost {
  return {
    id: p.id,
    roomId: p.roomId,
    authorId: p.authorId,
    authorName: authorName(p.authorId),
    title: p.title,
    bodyMarkdown: p.body,
    tags: p.tags,
    createdAt: p.createdAt,
    createdAtLabel: timeLabel(p.createdAt),
    score: p.score,
    pinned: p.pinned,
    deletedAt: p.deletedAt ?? null,
    reactions: [],
    commentCount: p.commentCount,
  };
}

function mapApiComment(c: ApiComment): ForumComment {
  return {
    id: c.id,
    postId: c.postId,
    parentId: c.parentCommentId || null,
    authorId: c.authorId,
    authorName: authorName(c.authorId),
    bodyMarkdown: c.body,
    createdAt: c.createdAt,
    createdAtLabel: timeLabel(c.createdAt),
    score: c.score,
    depth: c.depth,
    deletedAt: c.deletedAt ?? null,
    reactions: [],
  };
}

function forumErrorFrom(error: unknown): ForumError {
  if (error instanceof ChatApiError) {
    const code: ForumError["code"] =
      error.code === "permission_denied"
        ? "permission_denied"
        : error.code === "not_found"
          ? "not_found"
          : error.code === "failed_precondition"
            ? "failed_precondition"
            : error.code === "resource_exhausted"
              ? "resource_exhausted"
              : "invalid_argument";
    return {
      code,
      reason: error.reason,
      ...(error.field ? { field: error.field } : {}),
      ...(error.limit !== undefined ? { limit: error.limit } : {}),
      ...(error.retryable ? { retryable: true } : {}),
    };
  }
  return { code: "failed_precondition", reason: "unavailable", retryable: true };
}

function buildRemoteForumState(current: ForumState, posts: ForumPost[]): ForumState {
  const postsById: Record<string, ForumPost> = {};
  for (const post of posts) postsById[post.id] = post;
  const commentsByPost: Record<string, ForumCommentThread> = {};
  for (const post of posts) {
    const thread = current.commentsByPost[post.id];
    if (thread) commentsByPost[post.id] = thread;
  }
  return {
    ...current,
    postsById,
    commentsByPost,
    error: null,
    pendingPosts: [],
    pendingComments: [],
    pendingVotes: {},
  };
}

function mergeRemoteComments(
  current: ForumState,
  postId: string,
  list: readonly ApiComment[],
): ForumState {
  const thread = emptyCommentThread();
  const existing = current.commentsByPost[postId];
  const pendingIds = new Set(current.pendingComments.map((entry) => entry.entityId));
  for (const raw of list) {
    const comment = mapApiComment(raw);
    thread.byId[comment.id] = comment;
  }
  if (existing) {
    for (const [id, comment] of Object.entries(existing.byId)) {
      if (pendingIds.has(id) && !thread.byId[id]) thread.byId[id] = comment;
    }
  }
  for (const comment of Object.values(thread.byId)) {
    if (comment.parentId && thread.byId[comment.parentId]) {
      const siblings = (thread.childrenByParentId[comment.parentId] ??= []);
      if (!siblings.includes(comment.id)) siblings.push(comment.id);
    } else if (!comment.parentId && !thread.rootIds.includes(comment.id)) {
      thread.rootIds.push(comment.id);
    }
  }
  const myVotes: Record<string, ForumVoteValue> = { ...current.myVotes };
  for (const raw of list) {
    const key = `comment:${raw.id}`;
    if (raw.deletedAt || raw.myVote === "none" || !raw.myVote) delete myVotes[key];
    else myVotes[key] = raw.myVote === "down" ? "down" : "up";
  }
  return {
    ...current,
    commentsByPost: { ...current.commentsByPost, [postId]: thread },
    myVotes,
    error: null,
  };
}

async function fetchRemoteForum(
  api: ReturnType<typeof getMockApi>,
  roomId: string,
  sort: ForumPostSort,
): Promise<ForumPost[]> {
  const listed = await api.forum.listForumPosts({ roomId, sort, limit: 50 });
  return listed.posts.map(mapApiPost);
}

function cloneState(state: ForumState): ForumState {
  return JSON.parse(JSON.stringify(state)) as ForumState;
}

function syncForum(
  state: ForumState,
  view: ForumRoomView,
  next: ForumState,
  persist = true,
): void {
  Object.assign(state, next);
  Object.assign(view, selectForumRoom(next));
  if (persist) saveForumState(next.roomId, next);
}

function later(callback: () => void, delay: number): void {
  if (typeof window === "undefined") return;
  window.setTimeout(callback, delay);
}

function loadRemotePostComments(
  state: ForumState,
  viewStore: ForumRoomView,
  postId: string,
): Promise<void> {
  if (!isRemoteMode() || !postId) return Promise.resolve();
  const api = getMockApi();
  return getForumCommentLoader(api)
    .load(postId)
    .then((comments) => {
      const current = cloneState(state);
      syncForum(state, viewStore, mergeRemoteComments(current, postId, comments));
    })
    .catch(() => {
      /* comments stay lazy-loadable on retry */
    });
}

/** Per-forum-room Qwik controller (state + actions). */
export function useForumRoom(
  roomId: string,
  options: ForumRoomOptions = {},
): ForumRoomController {
  const initial = useConstant(() => buildForumSeed(roomId, options));
  const state = useStore<ForumState>(initial);
  const viewStore = useStore<ForumRoomView>(selectForumRoom(initial));

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    if (!isBrowser) return;
    const seed = buildForumSeed(roomId, options);
    const restored = loadForumState(roomId, seed);
    if (restored) syncForum(state, viewStore, restored, false);

    const onStorage = (event: StorageEvent) => {
      if (event.key !== forumStorageKey(roomId)) return;
      const next = restoreForumState(event.newValue, seed);
      if (next) syncForum(state, viewStore, next, false);
    };
    window.addEventListener("storage", onStorage);

    let cancelled = false;
    let feedInFlight: Promise<void> | null = null;
    const refetchRemote = () => {
      if (!isRemoteMode() || feedInFlight) return;
      const api = getMockApi();
      const sort = state.sort;
      const task = fetchRemoteForum(api, roomId, sort)
        .then((posts) => {
          if (cancelled) return;
          const current = cloneState(state);
          const merged = buildRemoteForumState(current, posts);
          merged.sort = current.sort;
          syncForum(state, viewStore, merged);
        })
        .catch(() => {
          /* keep seed/localStorage snapshot when unavailable */
        })
        .finally(() => {
          if (feedInFlight === task) feedInFlight = null;
        });
      feedInFlight = task;
    };
    const onRemoteInvalidate = (event: Event) => {
      const detail = (event as CustomEvent<{ roomId?: string; postId?: string }>).detail;
      if (detail?.roomId && detail.roomId !== roomId) return;
      const postId = detail?.postId;
      if (postId) getForumCommentLoader(getMockApi()).invalidate(postId);
      refetchRemote();
      if (postId && cloneState(state).commentsByPost[postId]) {
        void loadRemotePostComments(state, viewStore, postId);
      }
    };
    const onFocus = () => {
      if (isRemoteMode()) refetchRemote();
    };
    window.addEventListener("chat:forum-invalidate", onRemoteInvalidate);
    window.addEventListener("focus", onFocus);
    refetchRemote();

    cleanup(() => {
      cancelled = true;
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("chat:forum-invalidate", onRemoteInvalidate);
      window.removeEventListener("focus", onFocus);
    });
  });

  const onLoadComments$ = $((postId: string) => {
    void loadRemotePostComments(state, viewStore, postId);
  });

  const onSetSort$ = $((sort: ForumPostSort) => {
    const next = setForumSort(cloneState(state), sort);
    syncForum(state, viewStore, next);
    if (isRemoteMode()) {
      void fetchRemoteForum(getMockApi(), roomId, sort)
        .then((posts) => {
          const current = cloneState(state);
          const merged = buildRemoteForumState(current, posts);
          merged.sort = sort;
          syncForum(state, viewStore, merged);
        })
        .catch(() => {});
    }
  });

  const onCreatePost$ = $((input: ForumPostInput) => {
    const clientPostId = createUuidV7();
    const begun = beginCreatePost(
      cloneState(state),
      {
        clientPostId,
        title: input.title,
        bodyMarkdown: input.bodyMarkdown ?? "",
        tags: input.tags ?? [],
      },
      { label: "now" },
    );
    syncForum(state, viewStore, begun.state);
    if (!begun.id) return;

    if (isRemoteMode()) {
      void getMockApi()
        .forum.createForumPost({
          roomId,
          clientPostId,
          title: input.title,
          body: input.bodyMarkdown ?? "",
          tags: input.tags ?? [],
        })
        .then(({ post }) => {
          const current = cloneState(state);
          if (!current.pendingPosts.some((entry) => entry.clientId === clientPostId)) return;
          const serverPost = mapApiPost(post);
          syncForum(state, viewStore, ackCreatePost(current, clientPostId, serverPost));
        })
        .catch((error: unknown) => {
          const current = cloneState(state);
          if (!current.pendingPosts.some((entry) => entry.clientId === clientPostId)) return;
          syncForum(state, viewStore, failCreatePost(current, clientPostId, forumErrorFrom(error)));
        });
      return;
    }

    later(() => {
      const current = cloneState(state);
      if (!current.pendingPosts.some((entry) => entry.clientId === clientPostId)) return;
      const pending = current.postsById[begun.id!];
      if (!pending) return;
      const serverPost: ForumPost = {
        ...pending,
        id: `p-${clientPostId}`,
      };
      syncForum(state, viewStore, ackCreatePost(current, clientPostId, serverPost));
    }, 220);
  });

  const onDeletePost$ = $((postId: string) => {
    const next = applyDeletePost(cloneState(state), postId);
    syncForum(state, viewStore, next);
    if (isRemoteMode()) {
      void getMockApi()
        .forum.deleteForumPost({ postId, clientRequestId: createUuidV7() })
        .catch(() => {});
    }
  });

  const onSetVote$ = $(
    (
      targetType: ForumTargetType,
      postId: string,
      targetId: string,
      value: ForumVoteValue,
    ) => {
      const next = applyVote(cloneState(state), targetType, postId, targetId, value);
      syncForum(state, viewStore, next);
      const key =
        targetType === "post" ? `post:${postId}` : `comment:${targetId}`;
      if (!next.pendingVotes[key]) return;
      if (isRemoteMode()) {
        void getMockApi()
          .forum.setForumVote({
            targetType,
            targetId,
            value,
          })
          .then((result) => {
            const current = cloneState(state);
            const settled = ackVote(current, key);
            // Reflect authoritative score/votes from the server.
            if (targetType === "post" && settled.postsById[postId]) {
              settled.postsById[postId] = {
                ...settled.postsById[postId],
                score: result.score,
              };
            } else if (targetType === "comment" && settled.commentsByPost[postId]?.byId[targetId]) {
              settled.commentsByPost[postId].byId[targetId] = {
                ...settled.commentsByPost[postId].byId[targetId],
                score: result.score,
              };
              getForumCommentLoader(getMockApi()).invalidate(postId);
            }
            syncForum(state, viewStore, settled);
          })
          .catch((error: unknown) => {
            const current = cloneState(state);
            const settled = rollbackVote(current, key, forumErrorFrom(error));
            if (settled !== current) syncForum(state, viewStore, settled);
          });
        return;
      }
      later(() => {
        const current = cloneState(state);
        const settled = ackVote(current, key);
        if (settled !== current) syncForum(state, viewStore, settled);
      }, 180);
    },
  );

  const onToggleReaction$ = $(
    (targetType: ForumTargetType, postId: string, targetId: string, emoji: string) => {
      const next = applyReactionToggle(
        cloneState(state),
        targetType,
        postId,
        targetId,
        emoji,
      );
      syncForum(state, viewStore, next);
    },
  );

  const onCreateComment$ = $((input: ForumCommentInput) => {
    const clientCommentId = createUuidV7();
    const begun = beginCreateComment(
      cloneState(state),
      {
        clientCommentId,
        postId: input.postId,
        parentId: input.parentId ?? null,
        bodyMarkdown: input.bodyMarkdown,
      },
      { label: "now" },
    );
    syncForum(state, viewStore, begun.state);
    if (!begun.id) return;

    if (isRemoteMode()) {
      void getMockApi()
        .forum.createForumComment({
          postId: input.postId,
          parentCommentId: input.parentId ?? "",
          clientCommentId,
          body: input.bodyMarkdown,
        })
        .then(({ comment }) => {
          const current = cloneState(state);
          if (!current.pendingComments.some((entry) => entry.clientId === clientCommentId)) return;
          getForumCommentLoader(getMockApi()).invalidate(input.postId);
          syncForum(
            state,
            viewStore,
            ackCreateComment(current, clientCommentId, mapApiComment(comment)),
          );
        })
        .catch((error: unknown) => {
          const current = cloneState(state);
          if (!current.pendingComments.some((entry) => entry.clientId === clientCommentId)) return;
          syncForum(state, viewStore, failCreateComment(current, clientCommentId, forumErrorFrom(error)));
        });
      return;
    }

    later(() => {
      const current = cloneState(state);
      if (
        !current.pendingComments.some((entry) => entry.clientId === clientCommentId)
      ) {
        return;
      }
      const pending = current.commentsByPost[input.postId]?.byId[begun.id!];
      if (!pending) return;
      const serverComment: ForumComment = {
        ...pending,
        id: `c-${clientCommentId}`,
      };
      syncForum(
        state,
        viewStore,
        ackCreateComment(current, clientCommentId, serverComment),
      );
    }, 220);
  });

  const onDeleteComment$ = $((postId: string, commentId: string) => {
    const next = applyDeleteComment(cloneState(state), postId, commentId);
    syncForum(state, viewStore, next);
    if (isRemoteMode()) {
      void getMockApi()
        .forum.deleteForumComment({ commentId, clientRequestId: createUuidV7() })
        .then(() => {
          getForumCommentLoader(getMockApi()).invalidate(postId);
        })
        .catch(() => {});
    }
  });

  const onToggleCollapse$ = $((commentId: string) => {
    const next = toggleForumCollapse(cloneState(state), commentId);
    syncForum(state, viewStore, next);
  });

  const onClearError$ = $(() => {
    const next = clearForumError(cloneState(state));
    if (next.error === null && state.error === null) return;
    syncForum(state, viewStore, next, false);
  });

  const onReset$ = $(() => {
    clearForumState(roomId);
    if (isRemoteMode()) getForumCommentLoader(getMockApi()).invalidate();
    const seed = buildForumSeed(roomId, options);
    syncForum(state, viewStore, seed);
  });

  return {
    view: viewStore,
    actions: {
      onSetSort$,
      onCreatePost$,
      onDeletePost$,
      onSetVote$,
      onToggleReaction$,
      onCreateComment$,
      onDeleteComment$,
      onLoadComments$,
      onToggleCollapse$,
      onClearError$,
      onReset$,
    },
  };
}

export { buildForumSeed } from "./seed";
export type { ForumRoomOptions } from "./options";
