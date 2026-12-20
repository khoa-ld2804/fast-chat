/* Focused remote forum comment loader: lazily paginates a post's comment
 * tree on demand, coalescing concurrent loads per post. Lives in the data
 * layer so Qwik components never own RPC loops or cursor state. */
import type {
  ForumApi,
  ForumComment as ApiForumComment,
} from "../../core/api/types";
import { FORUM_COMMENT_PAGE_LIMIT, FORUM_MAX_DEPTH } from "../../core/forum/types.ts";

export type ForumCommentSource = Pick<ForumApi, "listForumComments">;

export interface ForumCommentLoader {
  /** Loads (or returns cached) complete comment tree for one post. */
  load(postId: string): Promise<readonly ApiForumComment[]>;
  /** Drops cached comments (and prevents stale in-flight results committing). */
  invalidate(postId?: string): void;
}

interface PostCommentState {
  cache?: readonly ApiForumComment[];
  inFlight?: Promise<readonly ApiForumComment[]>;
  generation: number;
}

const loaders = new WeakMap<object, ForumCommentLoader>();

class RemoteForumCommentLoader implements ForumCommentLoader {
  private readonly posts = new Map<string, PostCommentState>();
  private readonly api: ForumCommentSource;

  constructor(api: ForumCommentSource) {
    this.api = api;
  }

  private state(postId: string): PostCommentState {
    let entry = this.posts.get(postId);
    if (!entry) {
      entry = { generation: 0 };
      this.posts.set(postId, entry);
    }
    return entry;
  }

  async load(postId: string): Promise<readonly ApiForumComment[]> {
    const entry = this.state(postId);
    if (entry.cache) return entry.cache;
    if (entry.inFlight) return entry.inFlight;
    const generation = entry.generation;
    const run = this.fetchTree(postId)
      .then((comments) => {
        if (entry.generation === generation) {
          entry.cache = comments;
          entry.inFlight = undefined;
        }
        return comments;
      })
      .catch((error: unknown) => {
        if (entry.generation === generation) entry.inFlight = undefined;
        throw error;
      });
    entry.inFlight = run;
    return run;
  }

  invalidate(postId?: string): void {
    if (postId === undefined) {
      for (const entry of this.posts.values()) {
        entry.generation += 1;
        entry.cache = undefined;
        entry.inFlight = undefined;
      }
      return;
    }
    const entry = this.posts.get(postId);
    if (!entry) return;
    entry.generation += 1;
    entry.cache = undefined;
    entry.inFlight = undefined;
  }

  private async fetchTree(postId: string): Promise<readonly ApiForumComment[]> {
    const ordered: ApiForumComment[] = [];
    const seen = new Set<string>();
    await this.fetchChildren(postId, "", 1, ordered, seen);
    return ordered;
  }

  private async fetchChildren(
    postId: string,
    parentCommentId: string,
    depth: number,
    ordered: ApiForumComment[],
    seen: Set<string>,
  ): Promise<void> {
    if (depth > FORUM_MAX_DEPTH) return;
    let cursor = "";
    for (let page = 0; page < 100; page += 1) {
      const res = await this.api.listForumComments({
        postId,
        parentCommentId,
        cursor,
        limit: FORUM_COMMENT_PAGE_LIMIT,
      });
      for (const comment of res.comments) {
        if (seen.has(comment.id)) continue;
        seen.add(comment.id);
        ordered.push(comment);
        if (comment.replyCount > 0 && depth < FORUM_MAX_DEPTH) {
          await this.fetchChildren(postId, comment.id, depth + 1, ordered, seen);
        }
      }
      if (!res.nextCursor || res.nextCursor === cursor) break;
      cursor = res.nextCursor;
    }
  }
}

export function createForumCommentLoader(
  api: ForumCommentSource,
): ForumCommentLoader {
  return new RemoteForumCommentLoader(api);
}

/** One loader per shared API client (survives Qwik re-renders). */
export function getForumCommentLoader(api: { forum: ForumCommentSource }): ForumCommentLoader {
  const key = api.forum;
  let loader = loaders.get(key);
  if (!loader) {
    loader = createForumCommentLoader(key);
    loaders.set(key, loader);
  }
  return loader;
}
