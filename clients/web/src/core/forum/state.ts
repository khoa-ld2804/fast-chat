/* Public entry point for pure optimistic forum state transitions.
 * Re-exports cohesive post, comment, and vote modules to preserve the
 * existing core/forum state API. */

export { createForumState, emptyCommentThread } from "./state-core.ts";
export type { ForumInitOptions } from "./state-core.ts";

export {
  ackCreatePost,
  applyDeletePost,
  beginCreatePost,
  failCreatePost,
} from "./state-posts.ts";
export type {
  BeginCreatePostOptions,
  DeletePostOptions,
} from "./state-posts.ts";

export {
  ackCreateComment,
  applyDeleteComment,
  beginCreateComment,
  failCreateComment,
} from "./state-comments.ts";
export type {
  BeginCreateCommentOptions,
  DeleteCommentOptions,
} from "./state-comments.ts";

export {
  ackVote,
  applyReactionToggle,
  applyVote,
  clearForumError,
  rollbackVote,
  setForumSort,
  toggleForumCollapse,
} from "./state-votes.ts";
