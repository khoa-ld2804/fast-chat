/* Pure structural-identity selectors over proto-shaped API data. */
import type {
  ForumComment,
  ForumPost,
  ForumPostSort,
  Message,
  ReadState,
  Room,
  RoomMember,
  User,
} from "./types";

export function findRoom(rooms: readonly Room[], roomId: string | null | undefined): Room | null {
  if (!roomId) return null;
  return rooms.find((room) => room.id === roomId) ?? null;
}

export function readStateFor(
  readStates: readonly ReadState[],
  roomId: string,
  userId?: string,
): ReadState | null {
  return (
    readStates.find(
      (state) => state.roomId === roomId && (userId === undefined || state.userId === userId),
    ) ?? null
  );
}

/** Unread is clamped to >= 0; readState lastReadSeq never exceeds room.lastSeq. */
export function roomUnreadCount(room: Room, readState: ReadState | null): number {
  const lastRead = readState ? Math.min(readState.lastReadSeq, room.lastSeq) : 0;
  return Math.max(0, room.lastSeq - lastRead);
}

export function selectUnreadRooms(
  rooms: readonly Room[],
  readStates: readonly ReadState[],
): Room[] {
  return rooms.filter((room) => roomUnreadCount(room, readStateFor(readStates, room.id)) > 0);
}

export function selectRoomMembers(
  members: readonly RoomMember[],
  roomId: string,
): RoomMember[] {
  return members.filter((member) => member.roomId === roomId);
}

export function isRoomMember(
  members: readonly RoomMember[],
  roomId: string,
  userId: string,
): boolean {
  return members.some((member) => member.roomId === roomId && member.userId === userId);
}

export function canModerate(role: RoomMember["role"] | undefined): boolean {
  return role === "admin" || role === "owner";
}

export function canEditMessage(message: Message, userId: string | null | undefined): boolean {
  return !!userId && message.senderId === userId && !message.deletedAt && message.kind !== "system";
}

export function canDeleteMessage(
  message: Message,
  userId: string | null | undefined,
  role?: RoomMember["role"],
): boolean {
  if (!userId || message.deletedAt || message.kind === "system") return false;
  return message.senderId === userId || canModerate(role);
}

export function selectPinnedMessages(messages: readonly Message[]): Message[] {
  return messages.filter((message) => message.pinned && !message.deletedAt);
}

export function findMessage(
  messages: readonly Message[],
  messageId: string | null | undefined,
): Message | null {
  if (!messageId) return null;
  return messages.find((message) => message.id === messageId) ?? null;
}

export function commentsForPost(
  comments: readonly ForumComment[],
  postId: string,
): ForumComment[] {
  return comments.filter((comment) => comment.postId === postId);
}

export function sortForumPosts(
  posts: readonly ForumPost[],
  sort: ForumPostSort = "top",
): ForumPost[] {
  const visible = posts.filter((post) => !post.deletedAt);
  const copy = visible.slice();
  if (sort === "new") {
    copy.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      const diff = b.roomSeq - a.roomSeq;
      return diff !== 0 ? diff : b.createdAt.localeCompare(a.createdAt);
    });
  } else {
    copy.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      const diff = b.score - a.score;
      if (diff !== 0) return diff;
      const upDiff = b.upvotes - a.upvotes;
      return upDiff !== 0 ? upDiff : b.roomSeq - a.roomSeq;
    });
  }
  return copy;
}

/** Children are returned ascending by roomSeq; deleted roots stay for tombstone UI. */
export function buildCommentChildrenIndex(
  comments: readonly ForumComment[],
): Map<string, ForumComment[]> {
  const index = new Map<string, ForumComment[]>();
  for (const comment of comments) {
    const key = comment.parentCommentId || "root";
    const list = index.get(key);
    if (list) list.push(comment);
    else index.set(key, [comment]);
  }
  return index;
}

export function displayNameOf(
  users: Record<string, User>,
  userId: string,
  fallback = "Unknown member",
): string {
  return users[userId]?.displayName ?? fallback;
}
