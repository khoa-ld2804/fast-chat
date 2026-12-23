/* Qwik mock controller for live forum rooms.
 * Deterministic SSR seed + localStorage persistence + optimistic transitions
 * with simulated RPC acknowledgement. No network, no server dependency. */

import {
  $,
  isBrowser,
  useConstant,
  useStore,
  useVisibleTask$,
} from "@qwik.dev/core";
import { getMockApi } from "~/data/api/qwik";
import { isRemoteMode } from "~/data/api/remote-config";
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
  failCreateComment,
  failCreatePost,
  rollbackVote,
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
} from "./storage";
import type {
  ForumCommentInput,
  ForumPostInput,
  ForumRoomController,
} from "./qwik-types";
import {
  buildRemoteForumState,
  fetchRemoteForum,
  forumErrorFrom,
  mapApiComment,
  mapApiPost,
} from "./qwik-remote";
import {
  cloneState,
  later,
  loadRemotePostComments,
  syncForum,
} from "./qwik-sync";

export type {
  ForumCommentInput,
  ForumPostInput,
  ForumRoomActions,
  ForumRoomController,
} from "./qwik-types";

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
      const detail = (
        event as CustomEvent<{ roomId?: string; postId?: string }>
      ).detail;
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
          if (
            !current.pendingPosts.some(
              (entry) => entry.clientId === clientPostId,
            )
          )
            return;
          const serverPost = mapApiPost(post);
          syncForum(
            state,
            viewStore,
            ackCreatePost(current, clientPostId, serverPost),
          );
        })
        .catch((error: unknown) => {
          const current = cloneState(state);
          if (
            !current.pendingPosts.some(
              (entry) => entry.clientId === clientPostId,
            )
          )
            return;
          syncForum(
            state,
            viewStore,
            failCreatePost(current, clientPostId, forumErrorFrom(error)),
          );
        });
      return;
    }

    later(() => {
      const current = cloneState(state);
      if (
        !current.pendingPosts.some((entry) => entry.clientId === clientPostId)
      )
        return;
      const pending = current.postsById[begun.id!];
      if (!pending) return;
      const serverPost: ForumPost = {
        ...pending,
        id: `p-${clientPostId}`,
      };
      syncForum(
        state,
        viewStore,
        ackCreatePost(current, clientPostId, serverPost),
      );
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
      const next = applyVote(
        cloneState(state),
        targetType,
        postId,
        targetId,
        value,
      );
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
            } else if (
              targetType === "comment" &&
              settled.commentsByPost[postId]?.byId[targetId]
            ) {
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
    (
      targetType: ForumTargetType,
      postId: string,
      targetId: string,
      emoji: string,
    ) => {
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
          if (
            !current.pendingComments.some(
              (entry) => entry.clientId === clientCommentId,
            )
          )
            return;
          getForumCommentLoader(getMockApi()).invalidate(input.postId);
          syncForum(
            state,
            viewStore,
            ackCreateComment(current, clientCommentId, mapApiComment(comment)),
          );
        })
        .catch((error: unknown) => {
          const current = cloneState(state);
          if (
            !current.pendingComments.some(
              (entry) => entry.clientId === clientCommentId,
            )
          )
            return;
          syncForum(
            state,
            viewStore,
            failCreateComment(current, clientCommentId, forumErrorFrom(error)),
          );
        });
      return;
    }

    later(() => {
      const current = cloneState(state);
      if (
        !current.pendingComments.some(
          (entry) => entry.clientId === clientCommentId,
        )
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
        .forum.deleteForumComment({
          commentId,
          clientRequestId: createUuidV7(),
        })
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
