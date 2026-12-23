/* Pure view-model derivations used by the workspace composition. */
import type { SearchResult } from "~/core/search";
import type {
  ChatCategory,
  ChatRoom,
  ChatSearchResultView,
  ChatSeed,
  ChatUser,
} from "../primitives";

export function buildSidebarCategories(
  seed: ChatSeed,
  currentUser: ChatUser,
  unreadByRoom: Record<string, number>,
): ChatCategory[] {
  return seed.categories
    .map((category) => ({
      ...category,
      rooms: category.rooms
        .filter(
          (candidate) =>
            !candidate.memberIds || candidate.memberIds.includes(currentUser.id),
        )
        .map((candidate) => {
          const unread = unreadByRoom[candidate.id] ?? 0;
          return {
            ...candidate,
            unread,
            mentions: unread > 0 ? candidate.mentions : 0,
          };
        }),
    }))
    .filter((category) => category.rooms.length > 0);
}

export function formatPendingRoomLabel(pendingRoom: ChatRoom | null): string {
  return pendingRoom
    ? pendingRoom.kind === "dm"
      ? `@${pendingRoom.name}`
      : `#${pendingRoom.name}`
    : "";
}

export function findExistingDmRoom(
  seed: ChatSeed,
  userId: string,
  user: ChatUser,
): ChatRoom | undefined {
  return seed.categories
    .flatMap((category) => category.rooms)
    .find(
      (candidate) =>
        candidate.kind === "dm" &&
        (candidate.userId === userId ||
          (candidate.memberIds?.includes(userId) && candidate.name === user.name)),
    );
}

export function listSeedRooms(seed: ChatSeed): ChatRoom[] {
  return seed.categories.flatMap((category) => category.rooms);
}

export function listExistingChannelNames(seed: ChatSeed): string[] {
  return seed.categories
    .flatMap((category) => category.rooms)
    .filter((candidate) => candidate.kind !== "dm")
    .map((candidate) => candidate.name);
}

export function toSearchResultView(result: SearchResult): ChatSearchResultView | undefined {
  if (!result.roomId) return undefined;
  return {
    id: result.id,
    roomId: result.roomId,
    roomLabel: result.roomLabel ?? result.meta ?? "",
    authorId: result.authorId ?? "",
    text: result.text ?? result.snippet ?? result.title,
    time: result.time ?? "",
  };
}
