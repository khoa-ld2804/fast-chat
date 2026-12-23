/* Public Qwik forum controller input and action contracts.
 * Owned by data/forum; type-only module with no runtime side effects. */

import type { QRL } from "@qwik.dev/core";
import type {
  ForumPostSort,
  ForumRoomView,
  ForumTargetType,
  ForumVoteValue,
} from "~/core/forum";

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
    (
      targetType: ForumTargetType,
      postId: string,
      targetId: string,
      emoji: string,
    ) => void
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
