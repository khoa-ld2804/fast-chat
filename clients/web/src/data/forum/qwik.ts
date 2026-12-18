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
  selectForumRoom,
  setForumSort,
  toggleForumCollapse,
  type ForumComment,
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
  onToggleCollapse$: QRL<(commentId: string) => void>;
  onClearError$: QRL<() => void>;
  onReset$: QRL<() => void>;
}

export interface ForumRoomController {
  view: ForumRoomView;
  actions: ForumRoomActions;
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
    cleanup(() => window.removeEventListener("storage", onStorage));
  });

  const onSetSort$ = $((sort: ForumPostSort) => {
    const next = setForumSort(cloneState(state), sort);
    syncForum(state, viewStore, next);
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
      onToggleCollapse$,
      onClearError$,
      onReset$,
    },
  };
}

export { buildForumSeed } from "./seed";
export type { ForumRoomOptions } from "./options";
