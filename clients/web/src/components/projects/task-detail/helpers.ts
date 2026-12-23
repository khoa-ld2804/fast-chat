/* Shared link metadata and author/member display-name helpers for the task detail panel. */
import type {
  ProjectMember,
  TaskComment,
  TaskLinkKind,
} from "~/core/projects/types.ts";

export const LINK_KIND_META: Record<
  Exclude<TaskLinkKind, "unspecified">,
  { label: string; icon: "message-square" | "hash" | "file-text" | "link" }
> = {
  message: { label: "Message", icon: "message-square" },
  room: { label: "Room", icon: "hash" },
  document_room: { label: "Document", icon: "file-text" },
  forum_post: { label: "Forum post", icon: "message-square" },
  external_url: { label: "Link", icon: "link" },
};

export function authorName(
  comment: TaskComment,
  members: ProjectMember[],
): string {
  if (comment.authorName) return comment.authorName;
  if (comment.authorHandle) return `@${comment.authorHandle}`;
  const member = members.find((m) => m.userId === comment.authorId);
  return member?.displayName || member?.handle || comment.authorId;
}

export function memberName(
  members: ProjectMember[],
  userId: string | null | undefined,
): string {
  if (!userId) return "";
  const member = members.find((m) => m.userId === userId);
  return member?.displayName || member?.handle || userId;
}
