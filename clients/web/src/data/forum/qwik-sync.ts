/* Optimistic-to-Qwik-store synchronization utilities for the forum room
 * controller. Owned by data/forum; browser timers are guarded for SSR. */

import { getMockApi } from "~/data/api/qwik";
import { isRemoteMode } from "~/data/api/remote-config";
import { selectForumRoom } from "~/core/forum";
import type { ForumRoomView, ForumState } from "~/core/forum";
import { getForumCommentLoader } from "./comment-loader";
import { mergeRemoteComments } from "./qwik-remote";
import { saveForumState } from "./storage";

export function cloneState(state: ForumState): ForumState {
  return JSON.parse(JSON.stringify(state)) as ForumState;
}

export function syncForum(
  state: ForumState,
  view: ForumRoomView,
  next: ForumState,
  persist = true,
): void {
  Object.assign(state, next);
  Object.assign(view, selectForumRoom(next));
  if (persist) saveForumState(next.roomId, next);
}

export function later(callback: () => void, delay: number): void {
  if (typeof window === "undefined") return;
  window.setTimeout(callback, delay);
}

export function loadRemotePostComments(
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
      syncForum(
        state,
        viewStore,
        mergeRemoteComments(current, postId, comments),
      );
    })
    .catch(() => {
      /* comments stay lazy-loadable on retry */
    });
}
