/* Search corpus content adders: messages, attachments, forum posts, and forum comments. */
import { plainTextFromMarkdown } from "../../core/search/index.ts";
import type { SearchDocument } from "../../core/search/types.ts";
import type { ChatSeed, ChatUser } from "../../core/chat/types.ts";
import type { ForumState } from "../../core/forum/types.ts";
import { SEARCH_FORUM_ROOM_ID, type MockSnapshot } from "./corpus-contract.ts";
import {
  attachmentKind,
  fileKindLabel,
  isRecord,
  relativeLabel,
  str,
} from "./corpus-helpers.ts";

export interface CorpusAdderContext {
  users: Record<string, ChatUser>;
  nowMs: number;
  labelForRoom(roomId: string): string;
  authorNameFor(authorId: string, fallback?: string): string;
  add(doc: SearchDocument): void;
}

export function addSeedMessages(
  chatSeed: ChatSeed,
  ctx: CorpusAdderContext,
): void {
  const { users, labelForRoom, authorNameFor, add } = ctx;
  for (const [roomId, list] of Object.entries(chatSeed.messages)) {
    const roomLabel = labelForRoom(roomId);
    for (const message of list) {
      if (message.deleted) continue;
      const authorName = authorNameFor(message.authorId);
      const body = plainTextFromMarkdown(message.text);
      const time = message.day
        ? `${message.day} · ${message.time}`
        : message.time;
      if (body) {
        add({
          id: `message:${message.id}`,
          kind: "message",
          title: authorName,
          body,
          meta: roomLabel,
          keywords: [users[message.authorId]?.handle ?? "", message.authorId],
          roomId,
          roomLabel,
          authorId: message.authorId,
          authorName,
          time,
          text: body,
        });
      }
      for (const attachment of message.attachments ?? []) {
        add({
          id: `file:${message.id}:${attachment.id}`,
          kind: "file",
          title: attachment.name,
          body: `Shared in ${roomLabel} by ${authorName}`,
          meta: `${roomLabel} · ${fileKindLabel(attachment.kind)}`,
          tags: [attachment.kind, fileKindLabel(attachment.kind)],
          keywords: [
            attachment.kind,
            attachment.meta ?? "",
            attachment.name.split(".").pop() ?? "",
          ],
          roomId,
          roomLabel,
          authorId: message.authorId,
          authorName,
          time,
          fileKind: attachment.kind,
        });
      }
    }
  }
}

export function addMockMessages(
  snapshot: MockSnapshot,
  ctx: CorpusAdderContext,
): void {
  const { users, nowMs, labelForRoom, authorNameFor, add } = ctx;
  for (const raw of snapshot.messageList) {
    const id = (str(raw, "id") ?? "").trim();
    const roomId = (str(raw, "roomId") ?? "").trim();
    if (!id || !roomId) continue;
    const deletedAt = str(raw, "deletedAt");
    if (deletedAt) continue;
    const authorId = (
      str(raw, "senderId") ??
      str(raw, "authorId") ??
      ""
    ).trim();
    const authorName = authorNameFor(authorId);
    const createdAt = str(raw, "createdAt") ?? "";
    const time = relativeLabel(createdAt, nowMs);
    const roomLabel = labelForRoom(roomId);
    const plain = plainTextFromMarkdown(str(raw, "text") ?? "");
    if (plain) {
      add({
        id: `message:${id}`,
        kind: "message",
        title: authorName,
        body: plain,
        meta: roomLabel,
        keywords: [users[authorId]?.handle ?? "", authorId],
        roomId,
        roomLabel,
        authorId,
        authorName,
        time,
        text: plain,
      });
    }
    const attachments = Array.isArray(raw.attachments) ? raw.attachments : [];
    for (const entry of attachments) {
      if (!isRecord(entry)) continue;
      const attachmentId = (str(entry, "id") ?? "").trim();
      const filename = (
        str(entry, "filename") ??
        str(entry, "name") ??
        ""
      ).trim();
      if (!attachmentId || !filename) continue;
      const kind = attachmentKind(entry.kind, entry.contentType);
      add({
        id: `file:${id}:${attachmentId}`,
        kind: "file",
        title: filename,
        body: `Shared in ${roomLabel} by ${authorName}`,
        meta: `${roomLabel} · ${fileKindLabel(kind)}`,
        tags: [kind, fileKindLabel(kind)],
        keywords: [
          kind,
          str(entry, "contentType") ?? "",
          filename.split(".").pop() ?? "",
        ],
        roomId,
        roomLabel,
        authorId,
        authorName,
        time,
        fileKind: kind,
      });
    }
  }
}

export function addForumState(
  state: ForumState,
  ctx: CorpusAdderContext,
): void {
  const { users, nowMs, labelForRoom, authorNameFor, add } = ctx;
  const postTitles: Record<string, string> = {};
  for (const post of Object.values(state.postsById)) {
    if (post.deletedAt) continue;
    const roomLabel = labelForRoom(post.roomId);
    const body = plainTextFromMarkdown(post.bodyMarkdown ?? "");
    const authorName = post.authorName || authorNameFor(post.authorId);
    postTitles[post.id] = post.title;
    add({
      id: `forum-post:${post.id}`,
      kind: "forum-post",
      title: post.title,
      body,
      snippet: body,
      meta: `${roomLabel} · Post`,
      tags: [...(post.tags ?? [])],
      keywords: [post.authorName ?? "", users[post.authorId]?.handle ?? ""],
      roomId: post.roomId,
      roomLabel,
      authorId: post.authorId,
      authorName,
      time: post.createdAtLabel || relativeLabel(post.createdAt, nowMs),
    });
  }
  for (const thread of Object.values(state.commentsByPost)) {
    for (const comment of Object.values(thread.byId)) {
      if (comment.deletedAt) continue;
      const body = plainTextFromMarkdown(comment.bodyMarkdown ?? "");
      if (!body) continue;
      const post = state.postsById[comment.postId];
      const roomId = post?.roomId ?? state.roomId;
      const roomLabel = labelForRoom(roomId);
      const authorName = comment.authorName || authorNameFor(comment.authorId);
      add({
        id: `forum-comment:${comment.id}`,
        kind: "forum-comment",
        title: authorName,
        body,
        snippet: body,
        meta: `${roomLabel} · Comment`,
        tags: ["comment"],
        keywords: [
          postTitles[comment.postId] ?? post?.title ?? "",
          users[comment.authorId]?.handle ?? "",
        ],
        roomId,
        roomLabel,
        authorId: comment.authorId,
        authorName,
        time: comment.createdAtLabel || relativeLabel(comment.createdAt, nowMs),
      });
    }
  }
}

export function addMockForum(
  snapshot: MockSnapshot,
  ctx: CorpusAdderContext,
): void {
  const { users, nowMs, labelForRoom, authorNameFor, add } = ctx;
  const postTitles: Record<string, string> = {};
  const postRooms: Record<string, string> = {};
  for (const raw of snapshot.forumPosts) {
    const id = (str(raw, "id") ?? "").trim();
    if (!id) continue;
    if (str(raw, "deletedAt")) continue;
    const title = (str(raw, "title") ?? "").trim();
    const roomId = (str(raw, "roomId") ?? SEARCH_FORUM_ROOM_ID).trim();
    const rawBody = str(raw, "body") ?? str(raw, "bodyMarkdown") ?? "";
    const body = plainTextFromMarkdown(rawBody);
    if (!title && !body) continue;
    postTitles[id] = title;
    postRooms[id] = roomId;
    const authorId = str(raw, "authorId") ?? "";
    const authorName = authorNameFor(authorId, str(raw, "authorName"));
    const tags = Array.isArray(raw.tags)
      ? raw.tags.filter((tag): tag is string => typeof tag === "string")
      : [];
    const roomLabel = labelForRoom(roomId);
    const createdAt = str(raw, "createdAt") ?? "";
    add({
      id: `forum-post:${id}`,
      kind: "forum-post",
      title: title || "Untitled post",
      body,
      snippet: body,
      meta: `${roomLabel} · Post`,
      tags,
      keywords: [authorName, users[authorId]?.handle ?? ""],
      roomId,
      roomLabel,
      authorId,
      authorName,
      time: str(raw, "createdAtLabel") || relativeLabel(createdAt, nowMs),
    });
  }
  for (const raw of snapshot.forumComments) {
    const id = (str(raw, "id") ?? "").trim();
    if (!id) continue;
    if (str(raw, "deletedAt")) continue;
    const postId = (str(raw, "postId") ?? "").trim();
    const body = plainTextFromMarkdown(
      str(raw, "body") ?? str(raw, "bodyMarkdown") ?? "",
    );
    if (!body) continue;
    const roomId = (
      str(raw, "roomId") ??
      postRooms[postId] ??
      SEARCH_FORUM_ROOM_ID
    ).trim();
    const roomLabel = labelForRoom(roomId);
    const authorId = (str(raw, "authorId") ?? "").trim();
    const authorName = authorNameFor(authorId, str(raw, "authorName"));
    const createdAt = str(raw, "createdAt") ?? "";
    add({
      id: `forum-comment:${id}`,
      kind: "forum-comment",
      title: authorName,
      body,
      snippet: body,
      meta: `${roomLabel} · Comment`,
      tags: ["comment"],
      keywords: [postTitles[postId] ?? "", users[authorId]?.handle ?? ""],
      roomId,
      roomLabel,
      authorId,
      authorName,
      time: str(raw, "createdAtLabel") || relativeLabel(createdAt, nowMs),
    });
  }
}
